import sys, json, os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'acr-setup-engineer', 'tools', 'car-catalog')))
from acrpkg import Package
from udecode import Dec
f, cls = sys.argv[1], sys.argv[2]
d = open(f, 'rb').read(); p = Package(d)
a, blob = p.export_bytes(int(sys.argv[3]) if len(sys.argv) > 3 else 0)
v, o = Dec(d, p.names).struct(cls, a)
print(json.dumps(v, indent=1, default=str)); print('consumed', o - a, 'of', len(blob), file=sys.stderr)
