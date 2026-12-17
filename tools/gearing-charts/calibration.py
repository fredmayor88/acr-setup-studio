"""Measured in-game facts the game files do not give us, and what is derived from them.

calibration.json (next to this file) holds two kinds of measurement, with provenance:

- rev limiters, per car, read from telemetry. The end of a car's torque curve is not its
  limiter: on several cars it is hundreds of rpm past it.
- speed runs: per-gear top speeds on a known gearing, from the in-game speedometer. They fit
  the rolling radius factor (`fit_factor`) once the limiter they were driven against is known.

Next to each limiter it stores the game's "v4" value for that car (`rev_stages`), read when the
limiter was measured. v4 is not the limiter — it reads ~450 rpm low on the Stratos and 037 —
but a change in it means the car's engine data changed, so the measurement may be stale.
"""
import json
import math
import os
import re
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CALIBRATION = os.path.join(HERE, 'calibration.json')
sys.path.insert(0, HERE)

from gearing import averaged_final_drive, with_settings, ratio as _ratio  # noqa: E402

# An estimated rev limit is v4 plus this. On the 16 cars where v4 tracks the limiter it sits
# within ~200 rpm of it, mostly just under.
ESTIMATE_OVER_V4 = 100

_MARKER = struct.pack('<f', 3000.0)
# how far past the 3000.0 marker the group may start: an int and a short property header
# sit between them in every car read so far (10 bytes)
_SEARCH = 24


def load_calibration(path=CALIBRATION):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def rev_stages(blob):
    """The shift-light rev stages in a car's DA_<car> asset, as a list of rpm floats.

    Located by shape, not offset: a `3000.0` float, then within a few bytes a run of at least
    three strictly rising floats above 3000 and below 20000. Most cars store four; a stage left
    at its default is omitted from the unversioned data (the Alpine stores three). Returns
    None when no such group exists. The last value is "v4".

    The Delta S4 Evo2 Italtecnica stores 6500.0 in the marker's place. Only when no 3000.0
    marker leads to a group is any whole rpm float (1000 to 20000) tried as the marker, so
    every car that has the 3000.0 marker reads exactly as before.
    """
    found = _stage_group(blob)
    return found[0] if found else None


def _stage_group(blob):
    """(stage values, offset of the first) or None: rev_stages' search, and where it found them."""
    found = _group_after(blob, _marker_offsets(blob))
    if found is None:
        found = _group_after(blob, _rpm_float_offsets(blob))
    return found


def rev_limiter(blob):
    """The car's rev limiter in rpm, from its DA_<car> asset, or None.

    An int stored just before the shift-light rev stages, behind a two-byte header; on half the
    cars one more small int (20 to 35) sits between the two. So the first of the three fields
    before the header that reads as an rpm (3000 to 20000) is the limiter. Checked against the
    rev limits measured in game with telemetry on all 20 cars of ACR 0.7: equal on three, the
    telemetry max-hold 10 to 60 rpm above it on the other 17, never below.
    """
    found = _stage_group(blob)
    if found is None:
        return None
    for k in (1, 2, 3):
        at = found[1] - 2 - 4 * k
        if at < 0:
            break
        value = struct.unpack_from('<i', blob, at)[0]
        if 3000 <= value < 20000:
            return value
    return None


def _marker_offsets(blob):
    at = blob.find(_MARKER)
    while at >= 0:
        yield at
        at = blob.find(_MARKER, at + 1)


def _rpm_float_offsets(blob):
    for at in range(len(blob) - 3):
        v = struct.unpack_from('<f', blob, at)[0]
        if 1000.0 <= v < 20000.0 and v == int(v):
            yield at


def _group_after(blob, markers):
    """The first run of at least three rising stage floats within _SEARCH bytes past a marker."""
    for at in markers:
        for start in range(at + 4, min(at + 4 + _SEARCH, len(blob) - 4)):
            group, o = [], start
            while o + 4 <= len(blob):
                v = struct.unpack_from('<f', blob, o)[0]
                if not (3000.0 < v < 20000.0) or (group and v <= group[-1]):
                    break
                group.append(v)
                o += 4
            if len(group) >= 3:
                return group, start
    return None


_STEERING_MARKER = struct.pack('<f', 0.04)


def steering_lock(blob):
    """Lock-to-lock steering wheel rotation in whole degrees, from a car's DA_<car> asset.

    The asset stores the per-side angle as the float straight after a 0.04 float, the only one
    in each of the 20 cars read so far (ACR 0.7). Twice it matches the car-info screen exactly
    on 12 of the 18 cars whose screen value was noted; the other six differ, and the game file
    is taken as the source. None unless there is exactly one marker and a per-side angle
    between 90 and 1080 degrees.
    """
    if blob.count(_STEERING_MARKER) != 1:
        return None
    at = blob.find(_STEERING_MARKER) + 4
    if at + 4 > len(blob):
        return None
    side = struct.unpack_from('<f', blob, at)[0]
    return int(round(side * 2)) if 90.0 <= side <= 1080.0 else None


_TORQUE_REF = re.compile(rb'/Game/Data/Vehicles/(\w+)/(FC_\w+?_Torque)(?![A-Za-z0-9_])')


def torque_curve_ref(blob):
    """(vehicle folder, asset name) of the FC_*_Torque curve a DA_<car> asset points at, or
    None. The 206 WRC has no curve of its own and points at the Xsara WRC's."""
    m = _TORQUE_REF.search(blob)
    return (m.group(1).decode(), m.group(2).decode()) if m else None


def car_asset(paks, car_asset_name, tmp):
    """Unpack DA_<car_asset_name>.uasset into tmp and return its path (the exact file, not
    the longer DA_<car>_... siblings that share the prefix)."""
    import make_gearing_chart as M
    want = f'DA_{car_asset_name}.uasset'
    hits = [h for h in M.extract(paks, want, tmp) if os.path.basename(h) == want]
    if not hits:
        raise SystemExit(f'car asset {want} not found')
    return hits[0]


# A telemetry measurement this far from the game's own limiter is worth a look.
MEASURED_DISAGREES = 100


def resolve_rev_limit(slug, v4, calibration, game_rpm=None):
    """(rev limit rpm, source, warning or None) for one car.

    game           — the limiter read from the car's DA_<car> asset (rev_limiter), the source
                     for every car since 2026-11-27. A telemetry measurement, where one is
                     stored, is only a cross-check: a warning when it is MEASURED_DISAGREES or
                     more away. Only when the game value cannot be read do the rest apply:
    measured       — a telemetry limiter is stored and the game's v4 still matches the one it
                     was measured against.
    measured-stale — the limiter is stored but v4 has changed since, or the rev-stage block
                     can no longer be read (v4 None, so the change detector is blind): the
                     value is still the best there is, and the warning says to re-measure.
    estimated      — nothing measured: v4 + ESTIMATE_OVER_V4.
    """
    entry = calibration.get('rev_limiters', {}).get(slug)
    if game_rpm is not None:
        off = entry is not None and abs(entry['rpm'] - game_rpm) >= MEASURED_DISAGREES
        return game_rpm, 'game', (f'{slug}: telemetry measured {entry["rpm"]} rpm, the game '
                                  f'files say {game_rpm} - check' if off else None)
    if entry is None:
        if v4 is None:
            raise SystemExit(f'{slug}: no measured rev limit and no rev stages in the game files')
        return int(round(v4)) + ESTIMATE_OVER_V4, 'estimated', None
    if v4 is None:
        return (entry['rpm'], 'measured-stale',
                f'{slug}: the rev-stage block in the car asset could not be read, so a change '
                f'since the rev limit was measured cannot be ruled out - re-measure')
    if int(round(v4)) != entry['game_v4']:
        return (entry['rpm'], 'measured-stale',
                f'{slug}: game v4 changed from {entry["game_v4"]} to {int(round(v4))} since '
                f'the rev limit was measured - re-measure')
    return entry['rpm'], 'measured', None


def predicted_kmh(rpm, gear, primary, below, free_radius, factor=1.0):
    """Top speed of one gear: the same arithmetic as the site, rpm * circ * 0.06 / ratio."""
    return rpm * 2 * math.pi * free_radius * factor * 0.06 / (gear * primary * below)


def run_below(run):
    """The ratio below the gearbox a stored speed run was driven on.

    A run on one of the averaged-axle cars (see AVERAGED_AXLE_CARS in tools/setup-studio/export_car_data.py) stores every
    ratio setting by its game name and the car's stock drivetrain chain: the settings go into
    their chain slots and the front and rear chains are averaged (ruling R51). Every other run
    stores the fixed `rest` and the adjustable `option`.
    """
    if 'settings' in run:
        return averaged_final_drive(with_settings(run['chain'], run['settings']))
    return run['rest'] * _ratio(run['option'])


def run_predictions(run, rpm, factor=1.0):
    """Predicted km/h per gear for one stored speed run at `rpm`. A run lists its measured gears
    from gear 1, and may stop before top gear."""
    primary = _ratio(run['primary'])
    below = run_below(run)
    return [predicted_kmh(rpm, _ratio(g), primary, below, run['free_radius'], factor)
            for g in run['gears'][:len(run['kmh'])]]


def fitted(run, gear):
    """Whether one measured gear of a run counts towards the fit and the tolerance check: gears
    from FIRST_FITTED_GEAR, minus any the run excludes (a gear that never reached the limiter)."""
    return gear >= FIRST_FITTED_GEAR and gear not in run.get('exclude_gears', ())


# Gear 1 is left out of the fit: its top speed is the least precise reading of a run (it is
# over in a moment, so the speedometer is read at its least settled).
FIRST_FITTED_GEAR = 2


def implied_factors(calibration):
    """[(run index, gear number, measured / predicted at factor 1)] for the fitted gears of every
    run: gears 2+, excluded gears skipped."""
    out = []
    limiters = calibration['rev_limiters']
    for i, run in enumerate(calibration['speed_runs']):
        pred = run_predictions(run, limiters[run['car']]['game_rpm'])
        for g, (measured, p) in enumerate(zip(run['kmh'], pred), start=1):
            if fitted(run, g):
                out.append((i, g, measured / p))
    return out


def fit_factor(calibration):
    """The rolling radius factor: the plain mean of every implied factor, the fitted gears of every
    run, each gear weighted equally. Rounded to 4 decimals."""
    values = [f for _i, _g, f in implied_factors(calibration)]
    return round(sum(values) / len(values), 4)


FORMULA = ('implied factor per gear = measured_kmh / (limiter_rpm * 2 * pi * free_radius * 0.06 '
           '/ (gear * primary * below)); limiter_rpm = the rev limiter in the game files; below = rest * option, or on a run that stores its '
           'settings, the stock chain with the settings in their slots, centre diff * '
           '(centre->front * front diff + centre->rear * rear diff) / 2 (ruling R51); '
           'factor = mean over gears 2+ of every run, excluded gears skipped, each gear weighted '
           'equally, rounded to 4 decimals. Gear 1 is excluded: its top speed is the least '
           'precise reading.')


def fit_report(calibration, factor=None):
    """The 'fit' block stored in calibration.json: value, formula and per-gear residuals at
    `factor` (the fitted one when not given)."""
    factor = fit_factor(calibration) if factor is None else factor
    limiters = calibration['rev_limiters']
    runs = []
    for run in calibration['speed_runs']:
        rpm = limiters[run['car']]['game_rpm']
        pred = run_predictions(run, rpm, factor)
        runs.append({
            'car': run['car'], 'gear_set': run['gear_set'], 'limiter_rpm': rpm,
            'gears': [dict({'gear': g, 'measured': m, 'predicted': round(p, 1),
                            'error_pct': round((p - m) / m * 100, 2),
                            'fitted': fitted(run, g)},
                           **({'excluded': True} if g in run.get('exclude_gears', ()) else {}))
                      for g, (m, p) in enumerate(zip(run['kmh'], pred), start=1)],
        })
    return {'loaded_radius_factor': factor, 'formula': FORMULA, 'runs': runs}


def main():
    """Refit and write the 'fit' block back into calibration.json. Prints the factor."""
    cal = load_calibration()
    cal['fit'] = fit_report(cal)
    with open(CALIBRATION, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(cal, fh, indent=1)
        fh.write('\n')
    print(f"loaded_radius_factor = {cal['fit']['loaded_radius_factor']}")
    for run in cal['fit']['runs']:
        print(f"  {run['car']} {run['gear_set']}: "
              + '  '.join(f"{g['measured']}/{g['predicted']} ({g['error_pct']:+.1f}%)"
                          for g in run['gears']))


if __name__ == '__main__':
    main()
