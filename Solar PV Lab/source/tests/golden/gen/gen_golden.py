"""Generate golden reference cases with real pvlib for tests/physics.test.mjs.
Run:  python3 -I tests/golden/gen/gen_golden.py   (from repo root; needs pvlib>=0.11, pandas, numpy, scipy)
"""
import json, os, sys
import numpy as np, pandas as pd, pvlib
from pvlib import solarposition, irradiance, iam, temperature, pvsystem, atmosphere
from pvlib.singlediode import bishop88
from pvlib.location import Location

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
LAT, LON, ALT, TZ = 23.03, 72.58, 50, 'Asia/Kolkata'
rng = np.random.default_rng(42)

# ---- module parameters (fit_cec_sam result; see engine/physics/README.md) ----
Vmp, Imp, Voc, Isc = 41.6, 12.99, 49.6, 13.86
A_SC = 0.048 / 100 * Isc
IL_REF, I0_REF, RS, RSH_REF, A_REF, ADJ = pvlib.ivtools.sdm.fit_cec_sam(
    'monoSi', Vmp, Imp, Voc, Isc, A_SC, -0.27 / 100 * Voc, -0.35, 72)
# half-cell params (144 half-cells: 3 sections x (2 parallel half-strings x 24 series))
HC = dict(IL=IL_REF / 2, I0=I0_REF / 2, Rs=RS / 36, Rsh=RSH_REF / 36, a=A_REF / 72, asc=A_SC / 2)
VBR, BF, BEXP, RSH_FLOOR, VBYP = -15.0, 2e-3, 3.0, 1.0, -0.5


def ts_unix_ms(t):
    return int(pd.Timestamp(t).tz_convert('UTC').value // 1_000_000)


def dump(name, obj):
    with open(os.path.join(OUT, name), 'w') as f:
        json.dump(obj, f, separators=(',', ':'))
    print(name, len(obj['cases']) if isinstance(obj, dict) and 'cases' in obj else '')


# ---------------- 1. solar position ----------------
times = pd.date_range('2026-01-01 00:00', '2026-12-31 23:00', freq='37h', tz=TZ)
sp = solarposition.get_solarposition(times, LAT, LON, altitude=ALT, method='nrel_numpy', delta_t=67.0)
cases = [dict(t=ts_unix_ms(t), zenith=float(r.zenith), apparentZenith=float(r.apparent_zenith),
              azimuth=float(r.azimuth), elevation=float(r.elevation)) for t, r in sp.iterrows()]
dump('solar_position.json', dict(lat=LAT, lon=LON, altitude=ALT, deltaT=67.0, cases=cases))

# ---------------- 2. clear sky ----------------
loc = Location(LAT, LON, TZ, ALT)
ct = pd.date_range('2026-01-05 06:00', '2026-12-31 19:00', freq='53h', tz=TZ)
cases = []
for tl in (3.0, 4.5, 6.0):
    cs = loc.get_clearsky(ct, model='ineichen', linke_turbidity=tl)
    spc = loc.get_solarposition(ct)
    for t in ct:
        if spc.loc[t, 'apparent_zenith'] >= 89.5:
            continue
        cases.append(dict(t=ts_unix_ms(t), doy=int(t.dayofyear), tl=tl, ghi=float(cs.loc[t, 'ghi']),
                          dni=float(cs.loc[t, 'dni']), dhi=float(cs.loc[t, 'dhi'])))
dump('clearsky.json', dict(lat=LAT, lon=LON, altitude=ALT, cases=cases))

# ---------------- 3. POA + IAM + Faiman ----------------
pt = pd.DatetimeIndex([pd.Timestamp(f'2026-{m:02d}-{d:02d} {h}', tz=TZ)
                       for m, d in [(3, 21), (6, 21), (9, 23), (12, 21), (2, 10)] for h in ('08:30', '11:00', '13:15', '16:45')])
spp = loc.get_solarposition(pt)
csp = loc.get_clearsky(pt, linke_turbidity=4.5, solar_position=spp)
dni_extra = irradiance.get_extra_radiation(pt)
cases = []
for t in pt:
    for tilt in (0, 15, 23, 35, 60):
        for az in (90, 135, 180, 225, 270):
            for model in ('isotropic', 'haydavies'):
                if model == 'haydavies' and tilt not in (23, 60):
                    continue
                z, saz = spp.loc[t, 'apparent_zenith'], spp.loc[t, 'azimuth']
                g, dn, dh = csp.loc[t, 'ghi'], csp.loc[t, 'dni'], csp.loc[t, 'dhi']
                tot = irradiance.get_total_irradiance(tilt, az, z, saz, dn, g, dh, dni_extra=dni_extra[t],
                                                      albedo=0.2, model=model)
                aoi = float(irradiance.aoi(tilt, az, z, saz))
                im = float(iam.physical(aoi))
                tair, ws = 20 + 15 * rng.random(), 0.5 + 4 * rng.random()
                tc = float(temperature.faiman(tot['poa_global'], tair, ws, u0=25.0, u1=6.84))
                cases.append(dict(t=ts_unix_ms(t), doy=int(t.dayofyear), tilt=tilt, az=az, model=model, ghi=float(g), dni=float(dn),
                                  dhi=float(dh), dniExtra=float(dni_extra[t]), apparentZenith=float(z), azimuth=float(saz),
                                  aoi=aoi, iam=im, poaGlobal=float(tot['poa_global']), poaDirect=float(tot['poa_direct']),
                                  poaSky=float(tot['poa_sky_diffuse']), poaGround=float(tot['poa_ground_diffuse']),
                                  tAir=tair, wind=ws, tCell=tc))
dump('poa.json', dict(cases=cases))

# ---------------- 4. uniform module IV (module-level singlediode) ----------------
cases = []
for G in (100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100):
    for T in (15, 25, 35, 45, 55, 70):
        p = pvsystem.calcparams_cec(G, T, A_SC, A_REF, IL_REF, I0_REF, RSH_REF, RS, ADJ)
        r = pvsystem.singlediode(*p)
        cases.append(dict(G=G, T=T, pmp=float(r['p_mp']), vmp=float(r['v_mp']), imp=float(r['i_mp']),
                          voc=float(r['v_oc']), isc=float(r['i_sc'])))
dump('module_uniform.json', dict(params=dict(IL_ref=IL_REF, I0_ref=I0_REF, Rs=RS, Rsh_ref=RSH_REF, a_ref=A_REF, Adjust=ADJ),
                                 cases=cases))


# ---------------- 5. cell-level (shaded) module IV: pvlib bishop88 + pvlib-example interpolation ----------------
def cell_curve(G, T, dmg, i_max, i_neg):
    IL, I0, Rs, Rsh, nNsVth = pvsystem.calcparams_cec(max(G, 0.0), T, HC['asc'], HC['a'], HC['IL'], HC['I0'],
                                                      HC['Rsh'], HC['Rs'], ADJ)
    IL = float(IL) * (1 - 0.6 * dmg)
    Rsh = HC['Rsh'] * 1000 / max(G, RSH_FLOOR)
    vd_rev = VBR * (1 - np.logspace(0, -8, 4000))
    vd_fwd = np.linspace(0, 1.0, 8000)
    vd = np.unique(np.concatenate([vd_rev, vd_fwd]))
    i, v, _ = bishop88(vd, IL, float(I0), float(Rs), Rsh, float(nNsVth), breakdown_factor=BF,
                       breakdown_voltage=VBR, breakdown_exp=BEXP)
    keep = (i >= -i_neg * 1.02) & (i <= i_max * 1.5)
    i, v = i[keep], v[keep]
    o = np.argsort(i)
    return i[o], v[o]


def half_of(c):
    return ((c % 6) // 2) * 2 + (1 if c // 6 >= 12 else 0)


def module_ref(cell_irr, t_cell, fault=(False, False, False), dmg=None, i_max=None, return_curve=False):
    cell_irr = np.asarray(cell_irr, float)
    t_arr = np.full(144, t_cell) if np.isscalar(t_cell) else np.asarray(t_cell, float)
    dmg = np.zeros(144) if dmg is None else np.asarray(dmg, float)
    il_max = max(cell_irr.max(), 1e-6) / 1000 * HC['IL'] * 1.2
    i_max = i_max or max(1.25 * Isc * max(1, cell_irr.max() / 1000), 2 * il_max)
    i_neg = il_max * 1.05
    cache = {}
    Ih = np.unique(np.concatenate([np.linspace(-i_neg, 0, 3001), np.linspace(0, i_max, 30001)]))  # contains I=0 exactly
    vh = np.zeros((6, Ih.size))
    for c in range(144):
        key = (cell_irr[c], t_arr[c], dmg[c])
        if key not in cache:
            ic, vc = cell_curve(*key, i_max, i_neg)
            cache[key] = np.interp(Ih, ic, vc)
        vh[half_of(c)] += cache[key]
    Im = np.linspace(0, i_max, 30001)
    vmod = np.zeros_like(Im)
    sec_v = []
    for s in range(3):
        a, b = vh[2 * s], vh[2 * s + 1]
        Vg = np.linspace(max(a.min(), b.min()), min(a.max(), b.max()), 40001)[::-1]
        Isec = np.interp(Vg, a[::-1], Ih[::-1]) + np.interp(Vg, b[::-1], Ih[::-1])
        Isec = np.maximum.accumulate(Isec)
        vs = np.interp(Im, Isec, Vg)
        sec_v.append(vs)
        vmod += vs if fault[s] else np.maximum(vs, VBYP)
    p = Im * vmod
    k = int(np.argmax(p))
    imp = Im[k]
    diode = [bool((not fault[s]) and np.interp(imp, Im, sec_v[s]) < VBYP) for s in range(3)]
    isc = float(np.interp(0, vmod[::-1], Im[::-1])) if vmod[-1] < 0 else float(Im[-1])
    # power dissipated (+) by every cell at the MPP (cell current from its half-string at the section voltage)
    cellP = np.zeros(144)
    for c in range(144):
        sct = (c % 6) // 2
        vs = float(np.interp(imp, Im, sec_v[sct]))
        if diode[sct]:
            vs = VBYP
        ih = float(np.interp(vs, vh[half_of(c)][::-1], Ih[::-1]))
        key = (cell_irr[c], t_arr[c], dmg[c])
        cellP[c] = -float(np.interp(ih, Ih, cache[key])) * ih
    hot = int(np.argmax(cellP))
    out = dict(pmp=float(p[k]), vmp=float(vmod[k]), imp=float(imp), voc=float(vmod[0]), isc=isc, diodeOn=diode,
               hotCell=hot, hotCellW=float(cellP[hot]))
    if return_curve:
        out['_I'], out['_V'] = Im, vmod
    return out


def idx(r, c):
    return r * 6 + c


shade_cases = []


def add(name, irr, T=25.0, fault=(False, False, False), dmg=None):
    ref = module_ref(irr, T, fault, dmg)
    shade_cases.append(dict(name=name, cellIrr=[float(x) for x in irr], tCell=T, bypassFault=list(fault),
                            cellDamage=None if dmg is None else [float(x) for x in dmg], **ref))


full = np.full(144, 1000.0)
# sanity: uniform via cell-level reference must equal singlediode
add('uniform STC', full)
add('uniform 600 W 50C', np.full(144, 600.0), 50)
for G_sh in (0, 100, 300, 500, 800):
    a = full.copy(); a[idx(5, 1)] = G_sh; add(f'one cell {G_sh} W', a)
a = full.copy(); a[idx(5, 1)] = 0; add('one cell dark, diode open', a, fault=(True, False, False))
a = full.copy(); a[idx(17, 4)] = 150; add('one top cell 150 W, 45C', a, 45)
a = full.copy(); a[[idx(0, c) for c in range(6)]] = 0; add('bottom row dark', a)
a = full.copy(); a[[idx(r, c) for r in (0, 1) for c in range(6)]] = 120; add('bottom 2 rows 120 W', a, 40)
a = full.copy(); a[[idx(r, 0) for r in range(24)]] = 150; add('column 0 shaded 150 W', a)
a = full.copy(); a[[c for c in range(144) if (c % 6) // 2 == 0]] = 0; add('section 0 dark', a)
a = full.copy(); a[[c for c in range(144) if (c % 6) // 2 == 0]] = 120; add('section 0 at 120 W', a)
a = full.copy(); a[[c for c in range(144) if (c % 6) // 2 == 0]] = 120; add('section 0 at 120 W, diode open', a, fault=(True, False, False))
a = full.copy(); a[[c for c in range(144) if (c % 6) // 2 == 1]] = 200; a[[c for c in range(144) if (c % 6) // 2 == 2]] = 500
add('stepped 1000/200/500', a, 35)
a = full.copy(); a[[idx(r, c) for r in range(12, 24) for c in range(6)]] = 250; add('top half 250 W', a, 50)
a = full.copy(); a[idx(3, 3)] = 0; a[idx(20, 5)] = 0; add('two dark cells in different sections', a)
for k in range(6):  # random soiling / leaf patterns
    a = np.full(144, 900.0)
    n = rng.integers(1, 12)
    cells = rng.choice(144, n, replace=False)
    a[cells] = rng.choice([0, 50, 150, 400, 700], n)
    T = float(rng.choice([25, 40, 55]))
    fault = tuple(bool(x) for x in (rng.random() < 0.25, False, rng.random() < 0.25))
    add(f'random pattern {k}', a, T, fault)
d = np.zeros(144); d[idx(8, 2)] = 1.0; add('cracked cell (damage 1)', full, 25, dmg=d)
d = np.zeros(144); d[[idx(8, 2), idx(9, 2), idx(14, 5)]] = 0.5; add('3 cells damage 0.5', full, 30, dmg=d)
a = np.linspace(200, 1000, 144); add('irradiance gradient', a, 40)
dump('module_shaded.json', dict(halfCell=HC, breakdown=dict(V=VBR, factor=BF, exp=BEXP), cases=shade_cases))

# ---------------- 5b. strings (series) and 2-string arrays (parallel) ----------------
IMAX = 1.25 * Isc
def sec0(G_sh, G=950.0):
    a = np.full(144, G); a[[c for c in range(144) if (c % 6) // 2 == 0]] = G_sh; return a
string_cases = []
def add_string(name, mods_a, mods_b=None, T=45.0):
    def string(mods):
        refs = [module_ref(m['irr'], T, m.get('fault', (False,)*3), i_max=IMAX, return_curve=True) for m in mods]
        I = refs[0]['_I']; V = sum(r['_V'] for r in refs)
        return I, V
    I, V = string(mods_a)
    if mods_b is None:
        P = I * V; k = int(np.argmax(P)); res = dict(pmp=float(P[k]), vmp=float(V[k]), voc=float(V[0]))
    else:
        I2, V2 = string(mods_b)
        Vg = np.linspace(0, max(V[0], V2[0]), 20001)
        Itot = np.where(Vg < V[0], np.interp(Vg, V[::-1], I[::-1]), 0) + np.where(Vg < V2[0], np.interp(Vg, V2[::-1], I2[::-1]), 0)
        P = Vg * Itot; k = int(np.argmax(P)); res = dict(pmp=float(P[k]), vmp=float(Vg[k]), voc=float(max(V[0], V2[0])))
    enc = lambda mods: [dict(cellIrr=[float(x) for x in m['irr']], bypassFault=list(m.get('fault', (False,)*3))) for m in mods]
    string_cases.append(dict(name=name, tCell=T, a=enc(mods_a), b=None if mods_b is None else enc(mods_b), **res))
clean = dict(irr=np.full(144, 950.0))
add_string('string 4 clean', [clean]*4)
add_string('string, 1 module section dark', [clean]*3 + [dict(irr=sec0(0))])
add_string('string, 1 module section 120 W, diode open', [clean]*3 + [dict(irr=sec0(120), fault=(True, False, False))])
add_string('string, 2 modules part shaded', [clean, clean, dict(irr=sec0(200)), dict(irr=np.linspace(150, 950, 144))])
add_string('array 2x4 clean', [clean]*4, [clean]*4)
add_string('array 2x4, string B one module dark section', [clean]*4, [clean]*3 + [dict(irr=sec0(0))])
add_string('array 2x4, string B uniformly 300 W', [clean]*4, [dict(irr=np.full(144, 300.0))]*4)
dump('strings.json', dict(cases=string_cases))

# ---------------- 6. clear-sky daily energy, unshaded, 2 strings x 4 ----------------
def inverter_ref(v, i, vwin=(90, 520), vmax=600, prated=4000, eff=0.97):
    voc = v[0]
    if voc < 1:
        return 0.0, 0.0
    if voc > vmax or voc < vwin[0]:
        return 0.0, 0.0
    p = v * i
    k = int(np.argmax(p)); vop = v[k]
    vop = min(max(vop, vwin[0]), vwin[1])
    iop = np.interp(vop, v[::-1], i[::-1]); pdc = vop * iop
    if pdc > prated / eff:
        pdc = prated / eff
    return pdc, min(pdc * eff, prated)


def tair_ahd(month0, hour):
    T = [[28.9, 12.3], [31.6, 14.8], [36.4, 19.6], [40.0, 23.9], [41.6, 26.7], [38.4, 27.4],
         [33.6, 25.9], [32.0, 25.0], [33.5, 24.4], [35.6, 21.4], [33.0, 16.9], [29.9, 13.5]][month0]
    tx, tn = T; tmin, tmax = 5.5, 15
    if tmin <= hour <= tmax:
        f = 0.5 - 0.5 * np.cos(np.pi * (hour - tmin) / (tmax - tmin))
    else:
        h = hour + 24 if hour < tmin else hour
        f = 0.5 + 0.5 * np.cos(np.pi * (h - tmax) / (24 - tmax + tmin))
    return tn + (tx - tn) * f


LINKE = [3.3, 3.35, 3.75, 4.1, 4.4, 4.7, 5.2, 5.25, 4.45, 3.9, 3.35, 3.4]
de_cases = []
for day in ('2026-03-21', '2026-06-21', '2026-12-21'):
    for tilt, az in ((23, 180), (0, 180), (23, 0), (35, 180), (15, 90)):
        t = pd.date_range(f'{day} 00:00', periods=96, freq='15min', tz=TZ) + pd.Timedelta(minutes=7.5)
        spd = loc.get_solarposition(t)
        tl = LINKE[t[0].month - 1]
        cs = loc.get_clearsky(t, linke_turbidity=tl, solar_position=spd, dni_extra=irradiance.get_extra_radiation(t))
        tot = irradiance.get_total_irradiance(tilt, az, spd.apparent_zenith, spd.azimuth, cs.dni, cs.ghi, cs.dhi, albedo=0.2)
        aoi = irradiance.aoi(tilt, az, spd.apparent_zenith, spd.azimuth)
        poa_eff = tot.poa_direct * iam.physical(aoi) + tot.poa_sky_diffuse + tot.poa_ground_diffuse
        kwh = 0.0
        for k, tt in enumerate(t):
            if spd.apparent_elevation.iloc[k] <= 0 or poa_eff.iloc[k] <= 0:
                continue
            hour = tt.hour + tt.minute / 60 + tt.second / 3600
            tc = float(temperature.faiman(poa_eff.iloc[k], tair_ahd(tt.month - 1, hour), 2.0))
            p = pvsystem.calcparams_cec(float(poa_eff.iloc[k]), tc, A_SC, A_REF, IL_REF, I0_REF, RSH_REF, RS, ADJ)
            cur = pvsystem.i_from_v(np.linspace(0, 1, 2), *p)  # warm
            vv = np.linspace(0, float(pvsystem.singlediode(*p)['v_oc']), 3000)
            ii = pvsystem.i_from_v(vv, *p)
            # 4 in series, 2 strings parallel (identical): V*4, I*2 ; ordered from Voc down
            V = (vv * 4)[::-1]; I = (np.asarray(ii) * 2)[::-1]
            _, pac = inverter_ref(V, I)
            kwh += pac * 0.25 / 1000
        de_cases.append(dict(date=day, tilt=tilt, az=az, kWh=kwh))
dump('daily_energy.json', dict(cases=de_cases))
