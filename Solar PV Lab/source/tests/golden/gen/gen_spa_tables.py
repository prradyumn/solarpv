"""Emit NREL SPA periodic-term tables from pvlib.spa into engine/physics/spaTables.js"""
import numpy as np
from pvlib import spa
names=['L0','L1','L2','L3','L4','L5','B0','B1','R0','R1','R2','R3','R4']
out=['// AUTO-GENERATED from pvlib.spa (NREL SPA, Reda & Andreas 2004) by tests/golden/gen/gen_spa_tables.py. Do not edit.','']
def fmt(a): return '['+','.join(repr(float(x)) if not float(x).is_integer() else str(int(x)) for x in np.ravel(a))+']'
for n in names:
    a=getattr(spa,n); out.append(f'export const {n} = new Float64Array({fmt(a)}); // rows x3 (A,B,C)')
out.append(f'export const NUT_ABCD = new Float64Array({fmt(spa.NUTATION_ABCD_ARRAY)}); // rows x4')
out.append(f'export const NUT_Y = new Float64Array({fmt(spa.NUTATION_YTERM_ARRAY)}); // rows x5')
open('engine/physics/spaTables.js','w').write('\n'.join(out)+'\n')
print(spa.NUTATION_ABCD_ARRAY.shape, spa.NUTATION_YTERM_ARRAY.shape, spa.L0.shape)
