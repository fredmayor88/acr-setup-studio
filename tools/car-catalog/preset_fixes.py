"""The three tables that fix what the game's default setups ship: the part-list tables a disc or
caliper is resolved from, the corners the game file has a typo on, and the values the file
stores differently from what the setup screen shows. Read by tools/build_setups_data.py."""

# The catalog extractor reads ranges, so it never needs the part lists; resolving a *value*
# does - a disc and a caliper are written as their position in the car's own option list.
SETUP_TABLES = ['DT_DiscsLists', 'DT_CalipersLists']

# One corner of a preset that disagrees with the other side because the game file has a typo, and
# the value to use instead: (slug, surface, preset, setting id) -> (value in the file, value to use).
# The skill merges left and right into one setting, so a typo on one side would otherwise stop the
# whole run (decode_setups.collapse). Exact match only: an entry whose value is no longer in the
# file - the game fixed it - fails the run, so the list can't outlive the patch that fixes it.
KNOWN_SIDE_TYPOS = {
    # ACR 0.7: the Alpine's tarmac default stores 31750 on the right rear fast bump and 3750 on
    # the left - an extra "1", six times the rear range's 5500 maximum. Every other corner and
    # setting of the preset is symmetric, and the gravel and snow presets read 3250 both sides.
    ('alpine-a110-1-8-1973', 'Tarmac', 'Balanced', 'Dampers.RearRight.FastBump'): (31750, 3750),
}


# A default the file stores differently from what the setup screen shows, and the screen's value:
# (slug, surface, preset, adjustment) -> (value in the file, value on the screen). The skill gives
# the driver what they will see. Exact match only, and an entry whose file value is gone fails
# the run, as KNOWN_SIDE_TYPOS.
KNOWN_SCREEN_VALUES = {
    # Both Delta S4s (ACR 0.7): the file stores 0 front diff plates in every preset; the screen
    # shows 2, the bottom of its 2..6 grid. Seen on both cars' gravel Balanced default
    # (2026-11-27, every other differential value on those screens matched the file); their
    # tarmac defaults store the same 0 and are taken to show the same 2.
    ('lancia-delta-s4-1986', 'Tarmac', 'Balanced', 'Plates Number Front'): (0, 2),
    ('lancia-delta-s4-1986', 'Gravel', 'Balanced', 'Plates Number Front'): (0, 2),
    ('lancia-delta-s4-evo2-italtecnica-2021', 'Tarmac', 'Balanced', 'Plates Number Front'): (0, 2),
    ('lancia-delta-s4-evo2-italtecnica-2021', 'Gravel', 'Balanced', 'Plates Number Front'): (0, 2),
}
