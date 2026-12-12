"""tools/build_setups_data.py: the step of a setting whose setup asset stores no bounds (drive round 145).

The build imports the setup engineer's readers from the checkout next to this repository; without it
these tests are skipped. Nothing is written there: no cache files while the build is imported.
"""
import os
import struct
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
TOOLS = os.path.abspath(os.path.join(HERE, '..', '..'))
REPO = os.path.dirname(TOOLS)
ASE = os.path.abspath(os.path.join(REPO, '..', 'acr-setup-engineer', 'tools', 'car-catalog'))

B = None
if os.path.isdir(ASE):
    sys.path.insert(0, TOOLS)
    was = sys.dont_write_bytecode
    sys.dont_write_bytecode = True
    try:
        import build_setups_data as B  # noqa: E402
    finally:
        sys.dont_write_bytecode = was


def f32(x):
    """A value as the game's data holds it: a 32-bit float (0.005 is 0.004999999888...)."""
    return struct.unpack('<f', struct.pack('<f', x))[0]


@unittest.skipUnless(B, 'no acr-setup-engineer checkout next to this repository')
class InheritedRange(unittest.TestCase):
    """The brake bias steps by the car's CockpitBiasAdjustStep, else 0.01; the setup asset's step is not used."""

    def brakes(self, **own):
        return {**B.BRAKES_DEFAULTS, **own}

    def test_the_class_default_of_the_bias_step(self):
        # read out of the car data's constructor in acr.exe, beside the valve's defaults
        self.assertEqual(B.BRAKES_DEFAULTS['CockpitBiasAdjustStep'], 0.01)

    def test_the_bias_step_is_the_cars_field(self):
        # the Stratos: no step in its setup asset, 0.005 in its brakes data
        mn, mx, step = B.inherited_range('Front Bias', 'FrontBias', 0.0, self.brakes(CockpitBiasAdjustStep=f32(0.005)))
        self.assertEqual(B.snap(step), 0.005)
        # the Fiat 131: 0.005 in both
        mn, mx, step = B.inherited_range('Front Bias', 'FrontBias', 0.005, self.brakes(CockpitBiasAdjustStep=f32(0.005)))
        self.assertEqual(B.snap(step), 0.005)

    def test_the_lancia_037_the_setup_assets_step_is_ignored(self):
        # its setup asset stores 0.001 for the bias, its brakes data 0.005; the game's screen moves by 0.005
        mn, mx, step = B.inherited_range('Front Bias', 'FrontBias', 0.001, self.brakes(CockpitBiasAdjustStep=f32(0.005)))
        self.assertEqual(B.snap(step), 0.005)
        self.assertEqual((mn, mx), (0.25, 0.75))

    def test_no_field_the_class_default(self):
        self.assertEqual(B.inherited_range('Front Bias', 'FrontBias', 0.0, self.brakes())[2], 0.01)
        self.assertEqual(B.inherited_range('Front Bias', 'FrontBias', 0.001, self.brakes())[2], 0.01)

    def test_the_range_is_the_setting_definitions_in_every_case(self):
        for stored, own in ((0.0, {}), (0.0, {'CockpitBiasAdjustStep': f32(0.005)}),
                            (0.001, {'CockpitBiasAdjustStep': f32(0.005)}), (0.005, {'MinBias': 0.1, 'MaxBias': 0.8})):
            with self.subTest(stored=stored, own=own):
                mn, mx, _ = B.inherited_range('Front Bias', 'FrontBias', stored, self.brakes(**own))
                self.assertEqual((mn, mx), B.M.DEFINITION_RANGES['Front Bias'])
                self.assertEqual((mn, mx), (0.25, 0.75))

    def test_the_proportioning_ratio_keeps_its_fixed_step(self):
        brakes = self.brakes(CockpitBiasAdjustStep=f32(0.005))
        for stored in (0.01, 0.0, 0.005):
            self.assertEqual(B.inherited_range('Proportioning Ratio', 'ProportioningRatio', stored, brakes), (0.0, 1.0, 0.01))


if __name__ == '__main__':
    unittest.main()
