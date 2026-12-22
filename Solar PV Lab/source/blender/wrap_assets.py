"""Write assets/models/<name>.glb.json = {"format":"glb-base64","b64":...} for every .glb (host serves no .glb),
and update assets/asset-sizes.json entries for A3-owned files only (models, lightmaps, video). Any python3."""
import base64, json, os, glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = os.path.join(ROOT, 'assets')
for g in sorted(glob.glob(os.path.join(A, 'models', '*.glb'))):
    with open(g, 'rb') as f:
        b = f.read()
    with open(g + '.json', 'w') as f:
        json.dump({'format': 'glb-base64', 'b64': base64.b64encode(b).decode('ascii')}, f)
    print('wrapped', os.path.relpath(g + '.json', ROOT), len(b))

sizes_p = os.path.join(A, 'asset-sizes.json')
sizes = json.load(open(sizes_p)) if os.path.exists(sizes_p) else {}
mine = ('assets/models/', 'assets/lightmaps/', 'assets/video/')
sizes = {k: v for k, v in sizes.items() if not k.startswith(mine)}
for sub in ('models', 'lightmaps', 'video'):
    for p in sorted(glob.glob(os.path.join(A, sub, '**', '*'), recursive=True)):
        if os.path.isfile(p) and not p.endswith('.glb'):
            sizes[os.path.relpath(p, ROOT)] = os.path.getsize(p)
with open(sizes_p, 'w') as f:
    json.dump(sizes, f)
print('asset-sizes.json updated:', sum(1 for k in sizes if k.startswith(mine)), 'A3 entries')
