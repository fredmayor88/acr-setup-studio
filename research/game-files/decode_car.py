import sys, json, os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'acr-setup-engineer', 'tools', 'car-catalog')))
from acrpkg import Package
import udecode
from udecode import Dec, R
R['car'] = dict(kind='class', name='CarData', props=R['0x149e4c150']['props'] + R['0x1497b1340']['props'])
f = sys.argv[1]
d = open(f, 'rb').read(); p = Package(d)
a, blob = p.export_bytes(0)
dec = Dec(d, p.names)
try:
    v, o = dec.struct('car', a)
    print('consumed', o - a, 'of', len(blob), file=sys.stderr)
except Exception as e:
    import traceback; traceback.print_exc()
    v = None
print(json.dumps(v, indent=1, default=str))
