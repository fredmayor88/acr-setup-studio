import os
import struct
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', 'gearing-charts'))

import calibration as C  # noqa: E402


def f32(*values):
    return b''.join(struct.pack('<f', v) for v in values)


def stages_blob(values, lead=b'\x00' * 40, int_before=8500, header=b'\x00\x09'):
    """A DA_<car> export shaped like the game's: the 3000.0 marker, an int, a short property
    header, then the rising stage floats, then a 1.0 that ends the group."""
    return (lead + f32(3000.0) + struct.pack('<i', int_before) + header + f32(*values)
            + f32(1.0) + b'\x00' * 16)


class RevStages(unittest.TestCase):
    def test_four_stages_after_the_marker(self):
        blob = stages_blob([7400.0, 7700.0, 7900.0, 8000.0])
        self.assertEqual(C.rev_stages(blob), [7400.0, 7700.0, 7900.0, 8000.0])

    def test_three_stages_like_the_alpine(self):
        blob = stages_blob([6400.0, 6700.0, 6900.0], int_before=7000, header=b'\x00\x07')
        self.assertEqual(C.rev_stages(blob)[-1], 6900.0)

    def test_the_header_length_does_not_matter(self):
        blob = (b'\x00' * 7 + f32(3000.0) + b'\x11\x22\x33\x44\x00\x00\x09\x00\x00'
                + f32(6700.0, 7000.0, 7250.0, 7300.0) + f32(1.0))
        self.assertEqual(C.rev_stages(blob)[-1], 7300.0)

    def test_a_marker_without_a_rising_group_is_skipped(self):
        # the Alfa carries a second 3000.0 followed by a single 5500.0
        blob = (b'\x00' * 8 + f32(3000.0, 5500.0, 0.0, 0.0, 0.0)
                + stages_blob([8000.0, 8400.0, 8450.0, 8500.0], lead=b''))
        self.assertEqual(C.rev_stages(blob), [8000.0, 8400.0, 8450.0, 8500.0])

    def test_no_marker_is_none(self):
        self.assertIsNone(C.rev_stages(b'\x00' * 64 + f32(7000.0, 7100.0, 7200.0)))

    def test_a_falling_group_is_not_a_group(self):
        self.assertIsNone(C.rev_stages(stages_blob([8000.0, 7900.0, 7800.0, 7700.0])))

    def test_another_value_in_the_markers_place(self):
        # the Delta S4 Evo2 Italtecnica stores 4000.0, 6500.0 where every other car stores
        # 3000.0, with the same int and header between it and the stages
        blob = (b'\x00' * 40 + f32(4000.0, 6500.0) + struct.pack('<i', 9000) + b'\x00\x09'
                + f32(8000.0, 8500.0, 8750.0, 9000.0) + f32(1.0) + b'\x00' * 16)
        self.assertEqual(C.rev_stages(blob), [8000.0, 8500.0, 8750.0, 9000.0])

    def test_the_rev_limiter_is_the_int_before_the_stages(self):
        # the Stratos: 3000.0, the limiter 8500, a two-byte header, the stages
        self.assertEqual(C.rev_limiter(stages_blob([7400.0, 7700.0, 7900.0, 8000.0])), 8500)
        # the 306 and nine others: one more small int (30) between the limiter and the header
        blob = (b'\x00' * 40 + f32(3000.0) + struct.pack('<ii', 9600, 30) + b'\x00\x09'
                + f32(9000.0, 9200.0, 9400.0, 9500.0) + f32(1.0) + b'\x00' * 16)
        self.assertEqual(C.rev_limiter(blob), 9600)
        # the S4 Evo2: no 3000.0 marker, the limiter still right before the header
        blob = (b'\x00' * 40 + f32(4000.0, 6500.0, 0.5) + struct.pack('<i', 9500) + b'\x00\x09'
                + f32(8000.0, 8500.0, 8750.0, 9000.0) + f32(1.0) + b'\x00' * 16)
        self.assertEqual(C.rev_limiter(blob), 9500)
        # no stages, or nothing in rpm range before them: not read
        self.assertIsNone(C.rev_limiter(b'\x00' * 64))
        self.assertIsNone(C.rev_limiter(stages_blob([7400.0, 7700.0, 7900.0], int_before=35)))

    def test_the_game_limiter_wins_and_a_far_measurement_warns(self):
        cal = {'rev_limiters': {'x': {'rpm': 8520, 'game_v4': 8000}}}
        self.assertEqual(C.resolve_rev_limit('x', 8000.0, cal, 8500), (8500, 'game', None))
        rpm, source, warning = C.resolve_rev_limit('x', 8000.0, cal, 8400)
        self.assertEqual((rpm, source), (8400, 'game'))
        self.assertIn('8520', warning)
        # unreadable: the measured value, as before
        self.assertEqual(C.resolve_rev_limit('x', 8000.0, cal, None), (8520, 'measured', None))

    def test_steering_lock_is_twice_the_angle_after_the_one_0_04(self):
        lead = b'\x00' * 9 + struct.pack('<d', 257.0) + b'\x00\x0a\x01\x07'
        self.assertEqual(C.steering_lock(lead + f32(0.04, 450.0, 0.046, 7.5)), 900)
        self.assertEqual(C.steering_lock(lead + f32(0.04, 598.0)), 1196)
        # none, two, or an implausible angle: not read
        self.assertIsNone(C.steering_lock(lead + f32(450.0)))
        self.assertIsNone(C.steering_lock(lead + f32(0.04, 450.0, 0.04, 270.0)))
        self.assertIsNone(C.steering_lock(lead + f32(0.04, 7.5)))

    def test_the_3000_marker_wins_over_an_earlier_group(self):
        blob = (f32(5000.0) + b'\x00' * 10 + f32(6000.0, 6100.0, 6200.0) + f32(1.0)
                + stages_blob([7400.0, 7700.0, 7900.0, 8000.0]))
        self.assertEqual(C.rev_stages(blob), [7400.0, 7700.0, 7900.0, 8000.0])


class ResolveRevLimit(unittest.TestCase):
    cal = {'rev_limiters': {'lancia-stratos': {'rpm': 8450, 'game_v4': 8000}}}

    def test_measured_when_v4_is_unchanged(self):
        self.assertEqual(C.resolve_rev_limit('lancia-stratos', 8000.0, self.cal),
                         (8450, 'measured', None))

    def test_measured_stale_keeps_the_value_and_warns(self):
        rpm, source, warning = C.resolve_rev_limit('lancia-stratos', 8200.0, self.cal)
        self.assertEqual((rpm, source), (8450, 'measured-stale'))
        for part in ('lancia-stratos', '8000', '8200', 're-measure'):
            self.assertIn(part, warning)

    def test_an_unreadable_v4_on_a_measured_car_is_stale_and_warns(self):
        rpm, source, warning = C.resolve_rev_limit('lancia-stratos', None, self.cal)
        self.assertEqual((rpm, source), (8450, 'measured-stale'))
        for part in ('lancia-stratos', 'rev-stage block', 'could not be read', 're-measure'):
            self.assertIn(part, warning)

    def test_estimated_is_v4_plus_100(self):
        self.assertEqual(C.resolve_rev_limit('new-car', 7300.0, self.cal),
                         (7400, 'estimated', None))

    def test_nothing_to_go_on_fails_that_car(self):
        with self.assertRaises(SystemExit):
            C.resolve_rev_limit('new-car', None, self.cal)


class StoredMeasurements(unittest.TestCase):
    def setUp(self):
        self.cal = C.load_calibration()

    def test_every_exported_car_has_a_measured_limiter(self):
        import make_gearing_chart as M
        self.assertEqual(sorted(self.cal['rev_limiters']), sorted(M.CARS))
        self.assertEqual(len(self.cal['rev_limiters']), 20)

    def test_the_doc_states_provenance(self):
        for part in ('Fred Mayor', 'SimHub', 'ACR 0.6', '2026-09-14', '2026-09-13', '2026-09-11',
                     'max-hold over a few seconds of SimHub telemetry at the limiter'):
            self.assertIn(part, self.cal['_doc'])

    def test_the_limiters_of_2026_09_14_and_2026_11_27(self):
        # max-hold over a few seconds of SimHub telemetry at the limiter, rounded to the nearest
        # 10; the two Delta S4s on 2026-11-27 (ACR 0.7), every other car on 2026-09-14 (ACR 0.6)
        self.assertEqual({s: e['rpm'] for s, e in self.cal['rev_limiters'].items()}, {
            'peugeot-206-wrc-1999': 7550, 'citroen-xsara-wrc-2003': 7560,
            'audi-quattro-gr4-1981': 7020, 'alfa-romeo-gta-1300-junior-1972': 8510,
            'alpine-a110-1-8-1973': 7030, 'fiat-124-abarth-rally-16v-1974': 8040,
            'fiat-131-abarth-1976': 8020, 'hyundai-i20-rally2-2021': 7540,
            'lancia-037-evoluzione-2-1984': 8510, 'lancia-delta-integrale-evoluzione-1992': 7260,
            'lancia-fulvia-coupe-hf-1970': 7270, 'mini-cooper-s-1964': 7520,
            'peugeot-208-rally4': 6780, 'peugeot-306-ii-maxi-1997': 9600,
            'skoda-fabia-rs-rally2-2022': 7550, 'subaru-impreza-555-s3-1993': 6760,
            'volkswagen-polo-gti-r5-2018': 7550, 'lancia-stratos': 8520,
            'lancia-delta-s4-1986': 9500, 'lancia-delta-s4-evo2-italtecnica-2021': 9500})
        s4 = {'lancia-delta-s4-1986', 'lancia-delta-s4-evo2-italtecnica-2021'}
        for slug, entry in self.cal['rev_limiters'].items():
            with self.subTest(car=slug):
                self.assertEqual((entry['measured'], entry['game_version']),
                                 ('2026-11-27', '0.7') if slug in s4 else ('2026-09-14', '0.6'))

    def test_every_limiter_is_a_multiple_of_10(self):
        for slug, entry in self.cal['rev_limiters'].items():
            with self.subTest(car=slug):
                self.assertIsInstance(entry['rpm'], int)
                self.assertEqual(entry['rpm'] % 10, 0)


class Fit(unittest.TestCase):
    def setUp(self):
        self.cal = C.load_calibration()

    def test_the_constant_is_the_fit(self):
        import gearing
        fitted = C.fit_factor(self.cal)
        self.assertEqual(gearing.LOADED_RADIUS_FACTOR, fitted)

    def test_the_stored_fit_block_is_current(self):
        self.assertEqual(self.cal['fit'], C.fit_report(self.cal))

    def test_every_fitted_gear_is_within_3_percent(self):
        factor = C.fit_factor(self.cal)
        for run in self.cal['speed_runs']:
            rpm = self.cal['rev_limiters'][run['car']]['rpm']
            pred = C.run_predictions(run, rpm, factor)
            for gear, (m, p) in enumerate(zip(run['kmh'], pred), start=1):
                if not C.fitted(run, gear):
                    continue
                with self.subTest(car=run['car'], set=run['gear_set'], gear=gear):
                    self.assertLess(abs(p - m) / m, 0.03)

    def test_gear_1_is_not_fitted(self):
        gears = {g for _i, g, _f in C.implied_factors(self.cal)}
        self.assertNotIn(1, gears)

    def test_an_excluded_gear_is_neither_fitted_nor_checked(self):
        runs = self.cal['speed_runs']
        i = next(n for n, r in enumerate(runs) if r.get('exclude_gears'))
        self.assertEqual((runs[i]['car'], runs[i]['exclude_gears']),
                         ('peugeot-206-wrc-1999', [4]))
        self.assertNotIn((i, 4), {(n, g) for n, g, _f in C.implied_factors(self.cal)})
        gear4 = C.fit_report(self.cal)['runs'][i]['gears'][3]
        self.assertEqual((gear4['fitted'], gear4['excluded']), (False, True))
        # it did not reach the limiter (the car ran out of straight), so it reads slow
        self.assertGreater(gear4['error_pct'], 3)

    def test_the_gta_junior_run_leaves_out_its_approximate_4th(self):
        runs = self.cal['speed_runs']
        i = next(n for n, r in enumerate(runs) if r['car'] == 'alfa-romeo-gta-1300-junior-1972')
        run = runs[i]
        self.assertEqual((run['gear_set'], run['primary'], run['option'], run['kmh'],
                          run['exclude_gears'], run['exclude_why']),
                         ('Gear set 1', '30//23', '43//9', [54, 88, 128, 174], [4], 'approximate'))
        self.assertNotIn((i, 4), {(n, g) for n, g, _f in C.implied_factors(self.cal)})
        gear4 = C.fit_report(self.cal)['runs'][i]['gears'][3]
        self.assertEqual((gear4['fitted'], gear4['excluded']), (False, True))

    def test_the_gta_junior_run_is_driven_on_its_stored_primary(self):
        # it tested whether a stored primary other than 1 applies without a Primary Gear setting:
        # with it the fitted gears are within 3%, without it (a primary of 1) they are ~30% fast
        run = next(r for r in self.cal['speed_runs']
                   if r['car'] == 'alfa-romeo-gta-1300-junior-1972')
        rpm, factor = self.cal['rev_limiters'][run['car']]['rpm'], C.fit_factor(self.cal)
        stored = C.run_predictions(run, rpm, factor)
        ignored = C.run_predictions(dict(run, primary='25//25'), rpm, factor)
        for g in (2, 3):
            m = run['kmh'][g - 1]
            self.assertLess(abs(stored[g - 1] - m) / m, 0.03)
            self.assertGreater((ignored[g - 1] - m) / m, 0.25)

    def test_every_run_of_ruling_r51_is_stored(self):
        stored = [(r['car'], r['gear_set'], r['kmh']) for r in self.cal['speed_runs']
                  if r.get('ruling') == 'R51']
        self.assertEqual(stored, [
            ('peugeot-206-wrc-1999', 'Gear set 1', [64, 93, 127, 164]),
            ('peugeot-206-wrc-1999', 'Gear set 3', [57, 75, 96, 119, 143]),
            ('peugeot-206-wrc-1999', 'Gear set 3', [38, 52, 65, 80, 98, 119]),
            ('peugeot-206-wrc-1999', 'Gear set 3', [68, 89, 114, 142]),
            ('lancia-delta-integrale-evoluzione-1992', 'Gear set 1', [60, 77, 100, 128, 152, 180]),
            ('lancia-delta-integrale-evoluzione-1992', 'Gear set 1', [53, 69, 90, 113, 135, 160]),
            ('subaru-impreza-555-s3-1993', 'Gear set 1', [65, 89, 109, 131, 155]),
            ('subaru-impreza-555-s3-1993', 'Gear set 1', [81, 110, 136, 164]),
        ])

    def test_every_run_is_dated(self):
        for run in self.cal['speed_runs']:
            with self.subTest(car=run['car'], set=run['gear_set']):
                want = {'lancia-stratos': '2026-09-11',
                        'alfa-romeo-gta-1300-junior-1972': '2026-09-14'}.get(run['car'],
                                                                             '2026-09-13')
                self.assertEqual(run['measured'], want)

    def test_a_run_carrying_a_primary_gear_setting_is_driven_on_it(self):
        for run in self.cal['speed_runs']:
            if 'Primary Gear' in run.get('settings', {}):
                self.assertEqual(run['primary'], run['settings']['Primary Gear'])


class RunBelow(unittest.TestCase):
    def test_a_rest_and_option_run_multiplies_them(self):
        self.assertAlmostEqual(C.run_below({'rest': 2.0, 'option': '39//24'}), 3.25)

    def test_a_settings_run_averages_the_front_and_rear_chains(self):
        # the Delta: centre diff 55//12, centre->rear 13//34, rear diff 34//14, front path 1:1
        run = {'chain': ['51//13', '25//25', '13//34', '25//25', '30//12'],
               'settings': {'Center Differential Ratio': '55//12',
                            'Center Ratio to Rear': '13//34',
                            'Differential Ratio Rear': '34//14'}}
        self.assertAlmostEqual(C.run_below(run), 55 / 12 * (1 + 13 / 34 * 34 / 14) / 2)

    def test_primary_gear_is_not_a_chain_setting(self):
        run = {'chain': ['24//24', '25//25', '25//25', '46//14*26//16', '46//14*26//16'],
               'settings': {'Primary Gear': '21//24',
                            'Differential Ratio Front': '43//13*21//13',
                            'Differential Ratio Rear': '40//18*26//16'}}
        self.assertAlmostEqual(C.run_below(run), (43 / 13 * 21 / 13 + 40 / 18 * 26 / 16) / 2)

    def test_a_run_may_stop_before_top_gear(self):
        run = {'primary': '25//25', 'rest': 1.0, 'option': '4//1', 'free_radius': 0.3,
               'gears': ['3//1', '2//1', '1//1'], 'kmh': [10, 20]}
        self.assertEqual(len(C.run_predictions(run, 7000)), 2)


PAKS = None
try:
    import make_gearing_chart as _M
    PAKS = _M.DEFAULT_PAKS if os.path.isdir(_M.DEFAULT_PAKS) else None
except Exception:                                  # pragma: no cover
    PAKS = None


@unittest.skipUnless(PAKS, 'Assetto Corsa Rally is not installed')
class InstalledGame(unittest.TestCase):
    def test_every_car_has_a_game_limiter_and_the_fit_uses_the_one_installed(self):
        # the site's rev limits come from here; the fit reads game_rpm from calibration.json,
        # so a patch that moves a limiter fails this until game_rpm (and the fit) follow
        import make_gearing_chart as M
        cal = C.load_calibration()
        with tempfile.TemporaryDirectory() as tmp:
            for slug, (_a, _w, car_asset) in sorted(M.CARS.items()):
                with self.subTest(car=slug):
                    game = C.rev_limiter(open(C.car_asset(PAKS, car_asset, tmp), 'rb').read())
                    self.assertIsNotNone(game)
                    self.assertEqual(game, cal['rev_limiters'][slug]['game_rpm'])
                    # the telemetry max-hold reads at or a little above the limiter, never below
                    self.assertTrue(0 <= cal['rev_limiters'][slug]['rpm'] - game < C.MEASURED_DISAGREES)

    def test_v4_matches_the_value_each_limiter_was_measured_against(self):
        import make_gearing_chart as M
        cal = C.load_calibration()
        with tempfile.TemporaryDirectory() as tmp:
            for slug, (_a, _w, car_asset) in sorted(M.CARS.items()):
                if slug not in cal['rev_limiters']:
                    continue               # not measured yet: its rev limit is an estimate
                path = C.car_asset(PAKS, car_asset, tmp)
                with self.subTest(car=slug):
                    stages = C.rev_stages(open(path, 'rb').read())
                    self.assertEqual(int(stages[-1]), cal['rev_limiters'][slug]['game_v4'])

    def test_every_settings_run_stores_the_chain_in_the_game_files(self):
        """The chain slots a run did not set are the game's: those, and only those, enter its
        prediction. A slot the run set (its own ratio setting) may have a different stock in a
        later game version without touching the run - the Impreza's two differentials, whose
        stock moved from 35//9 to 31//8 in ACR 0.7 while both runs set them explicitly."""
        import make_gearing_chart as M
        from gearing import CHAIN_SLOTS, drivetrain_chain
        from acrpkg import Package
        runs = [r for r in C.load_calibration()['speed_runs'] if 'chain' in r]
        self.assertEqual(len(runs), 8)
        with tempfile.TemporaryDirectory() as tmp:
            for slug in sorted({r['car'] for r in runs}):
                path = C.car_asset(PAKS, M.CARS[slug][2], tmp)
                chain = drivetrain_chain(Package(open(path, 'rb').read()))
                for run in (r for r in runs if r['car'] == slug):
                    taken = {CHAIN_SLOTS[n] for n in run['settings'] if n != 'Primary Gear'}
                    with self.subTest(car=slug):
                        self.assertEqual([s for i, s in enumerate(run['chain']) if i not in taken],
                                         [s for i, s in enumerate(chain) if i not in taken])

    def test_the_206_borrows_the_xsara_torque_curve(self):
        import make_gearing_chart as M
        with tempfile.TemporaryDirectory() as tmp:
            path = C.car_asset(PAKS, M.CARS['peugeot-206-wrc-1999'][2], tmp)
            self.assertEqual(C.torque_curve_ref(open(path, 'rb').read()),
                             ('CitroenXsaraWRC', 'FC_CitroenXsaraWRC_Torque'))


class TorqueCurveRef(unittest.TestCase):
    def test_reads_the_folder_and_asset_of_the_torque_curve(self):
        blob = (b'\x00/Game/Data/Vehicles/Peugeot206WRC/DA_Peugeot206WRC\x00'
                b'/Game/Data/Vehicles/CitroenXsaraWRC/FC_CitroenXsaraWRC_Torque'
                b'/Game/Data/Vehicles/Common/FC_AutoBlip'
                b'/Game/Data/Vehicles/CitroenXsaraWRC/FC_CitroenXsaraWRC_Density')
        self.assertEqual(C.torque_curve_ref(blob),
                         ('CitroenXsaraWRC', 'FC_CitroenXsaraWRC_Torque'))

    def test_none_without_a_reference(self):
        self.assertIsNone(C.torque_curve_ref(b'/Game/Data/Vehicles/Common/FC_AutoBlip'))


if __name__ == '__main__':
    unittest.main()
