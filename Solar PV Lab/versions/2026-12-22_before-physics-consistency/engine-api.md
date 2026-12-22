# Engine API (contract between A2 Physics and A4 App)

Pure ES modules, no dependencies, no DOM. Files in engine/physics/. Entry: `engine/physics/index.js` re-exports all.
Performance: `moduleIV` for 144 cells with arbitrary shading must return in < 5 ms on a laptop (so the I-V curve
can redraw while a shadow is dragged). Validate against real pvlib (Python) golden cases: tests/golden/*.json, test runner
`node tests/physics.test.mjs` (exit 0 = pass).

```js
// Angles in degrees. Azimuth measured from north, clockwise (pvlib convention): 90=E, 180=S.
solarPosition(date /* JS Date */, lat, lon, altitude_m = 50)
  -> { zenith, apparentZenith, elevation, azimuth }            // NREL SPA or pvlib 'ephemeris'-grade, < 0.1° error

clearSky(sunPos, date, { linkeTurbidity = 4.5, altitude_m = 50 } = {})
  -> { ghi, dni, dhi }                                          // Ineichen-Perez (pvlib 'ineichen')

poaIrradiance({ sunPos, ghi, dni, dhi, tilt, surfaceAzimuth, albedo = 0.2, model = 'isotropic' })
  -> { poaGlobal, poaDirect, poaDiffuse, poaGround, aoi }       // pvlib get_total_irradiance + aoi; apply physical IAM (pvlib iam.physical) to direct

cellTemperature({ poaGlobal, tAir, windSpeed })  -> tCell      // pvlib Faiman, u0=25, u1=6.84

MODULE                                                          // generic 540 Wp mono PERC, 144 half-cut (no brand)
  = { cellsInSeries:144 /*electrical treated as 3 substrings x 48 (see manifest)*/, substrings:3,
      Pmp:540, Vmp:41.6, Imp:12.99, Voc:49.6, Isc:13.86, alphaIsc:0.048 /*%/°C*/, betaVoc:-0.27, gammaPmp:-0.35,
      cellParams: {...derived De Soto cell-level params, documented in engine/physics/README.md...} }

moduleIV({ cellIrr /* Float32Array(144) effective W/m² per cell (already includes shade/soiling) */,
           tCell /* number or Float32Array(144) */,
           bypassFault = [false,false,false] /* true = diode OPEN (failed, no bypass) */,
           cellDamage = null /* Float32Array(144) 0..1, 1 = cracked: reduce Iph of that cell by damage*60% */,
           points = 120 })
  -> { v: Float32Array, i: Float32Array, p: Float32Array, voc, isc, vmp, imp, pmp,
       cellPower: Float32Array(144) /* W dissipated (+) or produced (−) per cell at the MPP operating point — drives the thermal camera */,
       diodeOn: [bool,bool,bool] }
  // Method: pvlib-style — cell single-diode (De Soto) with reverse-bias (Bishop '88, breakdown -15 V, exp 3) solved
  // per cell, cells summed in series per substring at common current, bypass diode clamps substring at -0.5 V
  // unless failed, substrings summed in series. Tabulate V(I) on a shared current grid for speed.

seriesIV(curves[])  -> curve                                    // modules in a string (common current; add voltages; module-level bypass already inside)
parallelIV(curves[]) -> curve                                   // strings in parallel (common voltage; add currents)

mpp(curve) -> { vmp, imp, pmp }
inverter({ dcCurve, vWindow:[160, 500], vMaxDC: 600, pRated: 4000, efficiency: 0.97, gridOk = true })
  -> { status:'ok'|'low_voltage'|'over_voltage'|'grid_fault'|'night', vOp, iOp, pDC, pAC, code }  // MPPT within window
dailyEnergy({ date, lat, lon, tilt, surfaceAzimuth, modulesPerString:4, strings:2, stepMin:15, shadeFn = null })
  -> { kWh, curve: [{t, pAC}] }                                  // shadeFn(sunPos) -> Float32Array(144*8) per-cell shade 0..1, optional
```

All functions must accept zero/negative sun (night) gracefully and return zeros.
