"""Puts the game-file readers of this repository on the import path.

The site builds its own pages and data, and how a car is read from the game files lives in
tools/: make_gearing_chart, gearing, calibration and game_version (tools/gearing-charts),
acrpkg and extract_car_catalog (tools/car-catalog), extract_torque_curves (tools/torque-curves),
and the car templates (tools/car-templates).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# the site's own checkout: tools/setup-studio -> the repo root
SITE_ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))

for sub in ('torque-curves', 'car-catalog', 'gearing-charts'):
    path = os.path.join(SITE_ROOT, 'tools', sub)
    if path not in sys.path:
        sys.path.insert(0, path)
# the site's own modules first, ahead of anything of the same name in the readers
if HERE in sys.path:
    sys.path.remove(HERE)
sys.path.insert(0, HERE)
