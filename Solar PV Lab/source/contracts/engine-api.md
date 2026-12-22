# Engine API (contract between A2 Physics and A4 App)

Pure ES modules, no dependencies, no DOM. Files in `site/engine/physics/`. Entry: `engine/physics/index.js` re-exports all.
Performance: `moduleIV` for 144 cells with arbitrary shading must return in < 5 ms on a laptop (so the I-V curve
can redraw while a shadow is dragged; measured: 1.6 ms worst case, 0.16 ms typical). Validate against real pvlib (Python) golden
cases: `source/tests/golden/*.json`, runner `npm run test:physics` (exit 0 = pass, 1304 cases).

This file describes the engine as it is in the code (revised 2026-12-22; the frozen V1 text is kept in
`versions/2026-12-22_before-physics-consistency/engine-api.md`). Where the code and an older plan differ, the code is right and the
reason is given below. There is no separate engine README: the parameter derivations live in comments at the top of `pv.js`.

```js
// Angles in degrees. Azimuth measured from north, clockwise (pvlib convention): 90=E, 180=S.
solarPosition(date /* JS Date */, lat, lon, altitude_m = 50, opts = {})
  -> { zenith, apparentZenith, elevation, apparentElevation, azimuth, declination, earthSunDistance }
  // NREL SPA (pvlib 'nrel_numpy'); worst error vs pvlib 2e-13°. Use apparentElevation (refraction) for "is the sun up".

clearSky(sunPos, date, { linkeTurbidity = 4.5, altitude_m = 50, dayOfYear = null } = {})
  -> { ghi, dni, dhi, dniExtra, airmassAbsolute }               // Ineichen-Perez (pvlib 'ineichen')

poaIrradiance({ sunPos, ghi, dni, dhi, tilt, surfaceAzimuth, albedo = 0.2, model = 'isotropic', dniExtra = null, date = null })
  -> { poaGlobal, poaDirect, poaDiffuse, poaGround, aoi, iam, poaGlobalNoIam, poaDirectNoIam }
  // pvlib get_total_irradiance ('isotropic' or 'haydavies') + aoi; physical IAM (pvlib iam.physical) applied to direct only

cellTemperature({ poaGlobal, tAir, windSpeed = 1.0, u0 = 25.0, u1 = 6.84 })  -> tCell      // pvlib Faiman

MODULE                                                          // generic 540 Wp mono PERC, 144 half-cut (no brand)
  = { cellsInSeries:144, substrings:3, cellsPerSubstring:48, cols:6, rows:24,
      Pmp:540, Vmp:41.6, Imp:12.99, Voc:49.6, Isc:13.86, alphaIsc:0.048 /*%/°C*/, betaVoc:-0.27, gammaPmp:-0.35,
      moduleParams: {...CEC / De Soto, fitted with pvlib.ivtools.sdm.fit_cec_sam},
      cellParams:   {...per half-cell, derived from moduleParams — derivation in the comment above MODULE in pv.js},
      bypassVoltage: -0.5 }
  // Electrical topology (real half-cut wiring): module = 3 sections in series, one bypass diode per section;
  // section = 2 half-strings of 24 half-cells in parallel (bottom 12 rows, top 12 rows). Section k = cell columns 2k, 2k+1.
  // substringOf(cell) -> section 0..2, halfOf(cell) -> half-string 0..5. Cell index = row*6 + col (scene-manifest UV contract).

moduleIV({ cellIrr /* Float32Array(144) effective W/m² per cell (already includes shade/soiling) */,
           tCell /* number or Float32Array(144) */,
           bypassFault = [false,false,false] /* true = diode OPEN (failed, no bypass) */,
           cellDamage = null /* Float32Array(144) 0..1, 1 = cracked: reduce Iph of that cell by damage*60% */,
           points = 120, iMax = null /* top of the current grid; default from Isc */ })
  -> { v, i, p /* Float arrays, v ascending */, voc, isc, vmp, imp, pmp, full, nTypes,
       // operating-point fields at the module's own MPP:
       cellPower: Float32Array(144) /* W dissipated (+) or produced (−) per cell — drives the thermal camera */,
       cellCurrent, diodeOn: [bool,bool,bool], substringV, diodeCurrent, diodePower, hotspotCell, hotspotW,
       at(I) /* -> the same operating-point fields at any module current I: use the STRING current inside a string */ }
  // Method: cell single-diode (De Soto) with reverse bias (Bishop '88, breakdown -15 V, exp 3) per cell type,
  // half-strings summed in series, 2 halves in parallel per section, bypass diode clamps a section at -0.5 V unless failed,
  // sections summed in series. V(I) tabulated on a shared current grid for speed.

seriesIV(curves[], points = 120)   -> curve     // modules in a string (common current; add voltages; bypass already inside)
parallelIV(curves[], points = 120) -> curve     // strings in parallel (common voltage; add currents)
mpp(curve) -> { vmp, imp, pmp }
currentAtVoltage(curve, V) -> I

inverter({ dcCurve, vWindow = [90, 520], vMaxDC = 600, pRated = 4000, efficiency = 0.97, gridOk = true })
  -> { status: 'ok'|'low_voltage'|'over_voltage'|'grid_fault'|'night', vOp, iOp, pDC, pAC, code, message,
       clipped /* AC limited to pRated */, windowLimited /* true MPP was outside vWindow */ }
  // Codes (INVERTER_CODES): ok 0, night 10, low_voltage 21, over_voltage 22, grid_fault 31.
  // Why vWindow is [90, 520] and not the V1 plan's [160, 500]: our strings are only 4 modules. A hot summer string has
  // Vmp ≈ 142 V (May, cell 64 °C), so a 160 V floor would hold the tracker off the true MPP all summer and lose about 10 %.
  // 520 V stays below vMaxDC 600 V; the highest 4-module string Voc is ≈ 190–200 V (cold January morning), far inside both.

dailyEnergy({ date, lat, lon, tilt, surfaceAzimuth, modulesPerString = 4, strings = 2, stepMin = 15, shadeFn = null,
              linkeTurbidity = null /* null = AHMEDABAD_LINKE[month] */, albedo = 0.2, windSpeed = 2,
              tAirFn = null /* (localHour) -> °C; null = airTemperature(month, hour) */, altitude_m = 50,
              tzOffsetHours = 5.5, inverterOpts = {}, bypassFault = null /* [nModules][3] */ })
  -> { kWh, kWhDC, curve: [{ t /* ms epoch */, hour /* local */, pAC, pDC, poa, elevation }], nModules, linkeTurbidity }
  // Clear-sky energy for the local calendar day. shadeFn(sunPos, poa) -> Float32Array(144*nModules) beam shade 0..1 per cell,
  // module index = s*modulesPerString + m.  NOTE: there is no `tAir` option — pass tAirFn.

// Site data (Ahmedabad, 23.03 N 72.58 E)
AHMEDABAD_LINKE[12]          // monthly Linke turbidity, Jan..Dec, from pvlib's SoDa LinkeTurbidities.h5
AHMEDABAD_TAIR[12]           // monthly normal [max, min] air temperature, °C
airTemperature(month0, hour) // diurnal cosine between the monthly min (~05:30) and max (~15:00)
```

All functions accept zero/negative sun (night) gracefully and return zeros.

## How the app uses it (`site/engine/sim/system.js`)

The app's live model (`PVSystem.update`, what the trainee sees moment to moment) and its energy totals (`energyToday`, `yearKWh`,
through `dailyEnergy`) must use the **same** assumptions, or the live watts do not add up to "today's kWh". They share one set in
`system.js`:

| Assumption | Value | Source |
|---|---|---|
| Linke turbidity | `AHMEDABAD_LINKE[month]` | engine table (pvlib SoDa) |
| Air temperature | `airTemperature(month, hour)` | engine table (monthly normals) |
| Albedo | 0.2 | `WEATHER.albedo` |
| Wind | 2 m/s | `WEATHER.wind` |
| Inverter | vWindow [90, 520], vMaxDC 600, pRated 4000, η 0.97 | `INV` |

Checked 2026-12-22: the live AC power integrated over 21 Mar, 21 Jun and 21 Dec equals `dailyEnergy` to 0.0 %.
The scene's sun light (`lab.js`) uses the same monthly turbidity.
