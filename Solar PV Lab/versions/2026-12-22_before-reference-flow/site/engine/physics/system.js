// Inverter (MPPT within a voltage window) and daily energy of the rooftop array.
import { solarPosition, clearSky, poaIrradiance, cellTemperature, dayOfYearUTC } from './solar.js';
import { moduleIV, seriesIV, parallelIV, mpp, currentAtVoltage, MODULE } from './pv.js';

export const INVERTER_CODES = Object.freeze({
  ok: { code: 0, msg: 'Running — MPPT' },
  night: { code: 10, msg: 'Standby — no PV power' },
  low_voltage: { code: 21, msg: 'PV voltage too low to start' },
  over_voltage: { code: 22, msg: 'PV voltage above maximum DC input' },
  grid_fault: { code: 31, msg: 'Grid lost — anti-islanding trip' },
});

/**
 * String inverter with MPPT inside vWindow. Default window 90–520 V (contract said 160–500 V: with 4-module strings the hot
 * string Vmp is ~140 V, so 160 V would pin MPPT off-MPP all summer and lose ~10 % — see README). Contract fields + extras:
 *   clipped (AC limited to pRated), windowLimited (true MPP outside window), message.
 */
export function inverter({ dcCurve, vWindow = [90, 520], vMaxDC = 600, pRated = 4000, efficiency = 0.97, gridOk = true }) {
  const out = (status, vOp = 0, iOp = 0, pDC = 0, pAC = 0, extra = {}) =>
    ({ status, vOp, iOp, pDC, pAC, code: INVERTER_CODES[status].code, message: INVERTER_CODES[status].msg, clipped: false, windowLimited: false, ...extra });
  if (!dcCurve) return out('night');
  const voc = dcCurve.voc || 0, isc = dcCurve.isc || 0;
  if (voc < 1 || isc < 0.02) return out('night', voc, 0);
  if (voc > vMaxDC) return out('over_voltage', voc, 0);
  if (!gridOk) return out('grid_fault', voc, 0);
  if (voc < vWindow[0]) return out('low_voltage', voc, 0);
  const m = mpp(dcCurve);
  let vOp = m.vmp, windowLimited = false;
  if (vOp < vWindow[0]) { vOp = vWindow[0]; windowLimited = true; }
  if (vOp > vWindow[1]) { vOp = vWindow[1]; windowLimited = true; }
  let iOp = currentAtVoltage(dcCurve, vOp);
  let pDC = vOp * iOp;
  let clipped = false;
  const pDcMax = pRated / efficiency;
  if (pDC > pDcMax) { // power-limit: move toward Voc until P_dc = pRated/eff
    clipped = true;
    let lo = vOp, hi = Math.min(voc, vWindow[1]);
    for (let it = 0; it < 60; it++) { const mid = 0.5 * (lo + hi); if (mid * currentAtVoltage(dcCurve, mid) > pDcMax) lo = mid; else hi = mid; }
    vOp = 0.5 * (lo + hi); iOp = currentAtVoltage(dcCurve, vOp); pDC = vOp * iOp;
  }
  const pAC = Math.min(pDC * efficiency, pRated);
  if (pAC < 1) return out('night', vOp, iOp, pDC, 0);
  return out('ok', vOp, iOp, pDC, pAC, { clipped, windowLimited });
}

/** Approximate Ahmedabad monthly normals (°C, mean daily max / min) — used only as a default air-temperature profile. */
export const AHMEDABAD_TAIR = Object.freeze([
  [28.9, 12.3], [31.6, 14.8], [36.4, 19.6], [40.0, 23.9], [41.6, 26.7], [38.4, 27.4],
  [33.6, 25.9], [32.0, 25.0], [33.5, 24.4], [35.6, 21.4], [33.0, 16.9], [29.9, 13.5]]);
/** Monthly Linke turbidity at 23.03N 72.58E from pvlib's SoDa LinkeTurbidities.h5 (Jan..Dec). */
export const AHMEDABAD_LINKE = Object.freeze([3.3, 3.35, 3.75, 4.1, 4.4, 4.7, 5.2, 5.25, 4.45, 3.9, 3.35, 3.4]);

/** Diurnal air temperature: cosine between monthly min (~05:30) and max (~15:00). hour = local solar-ish clock hour. */
export function airTemperature(month0, hour, table = AHMEDABAD_TAIR) {
  const [tx, tn] = table[month0];
  const tMin = 5.5, tMax = 15;
  let f;
  if (hour >= tMin && hour <= tMax) f = 0.5 - 0.5 * Math.cos(Math.PI * (hour - tMin) / (tMax - tMin));
  else { const h = hour < tMin ? hour + 24 : hour; f = 0.5 + 0.5 * Math.cos(Math.PI * (h - tMax) / (24 - tMax + tMin)); }
  return tn + (tx - tn) * f;
}

/**
 * Clear-sky daily energy of the array (modulesPerString × strings) through the inverter.
 * date: any instant on the wanted local calendar day. Local day defined by tzOffsetHours (default +5.5 IST).
 * shadeFn(sunPos, poa) -> Float32Array(144*nModules) beam-shade fraction 0..1 per cell (module index = s*modulesPerString + m),
 *   cell irradiance = poaDirect·(1−shade) + poaDiffuse + poaGround.
 * Extra options: linkeTurbidity (default monthly table), albedo 0.2, windSpeed 2 m/s, tAirFn(hourLocal)->°C, inverterOpts.
 */
export function dailyEnergy({ date, lat, lon, tilt, surfaceAzimuth, modulesPerString = 4, strings = 2, stepMin = 15, shadeFn = null,
  linkeTurbidity = null, albedo = 0.2, windSpeed = 2, tAirFn = null, altitude_m = 50, tzOffsetHours = 5.5, inverterOpts = {}, bypassFault = null }) {
  const d = date instanceof Date ? date : new Date(date);
  const local = new Date(d.getTime() + tzOffsetHours * 3600e3);
  const y = local.getUTCFullYear(), mo = local.getUTCMonth(), day = local.getUTCDate();
  const midnightUTC = Date.UTC(y, mo, day) - tzOffsetHours * 3600e3;
  const doy = dayOfYearUTC(new Date(Date.UTC(y, mo, day)));
  const tl = linkeTurbidity ?? AHMEDABAD_LINKE[mo];
  const nMod = modulesPerString * strings;
  const curve = []; let kWh = 0, kWhDC = 0;
  const steps = Math.round(24 * 60 / stepMin);
  const irr = new Float32Array(144);
  for (let k = 0; k < steps; k++) {
    const hour = (k + 0.5) * stepMin / 60;
    const t = new Date(midnightUTC + hour * 3600e3);
    const sun = solarPosition(t, lat, lon, altitude_m);
    let pAC = 0, pDC = 0, poaG = 0;
    if (sun.apparentElevation > 0) {
      const cs = clearSky(sun, t, { linkeTurbidity: tl, altitude_m, dayOfYear: doy });
      const poa = poaIrradiance({ sunPos: sun, ghi: cs.ghi, dni: cs.dni, dhi: cs.dhi, tilt, surfaceAzimuth, albedo });
      poaG = poa.poaGlobal;
      if (poaG > 0) {
        const tAir = tAirFn ? tAirFn(hour) : airTemperature(mo, hour);
        const tc = cellTemperature({ poaGlobal: poa.poaGlobal, tAir, windSpeed });
        const shade = shadeFn ? shadeFn(sun, poa) : null;
        const stringCurves = [];
        let uniformModule = null;
        for (let s = 0; s < strings; s++) {
          const mods = [];
          for (let m = 0; m < modulesPerString; m++) {
            const idx = s * modulesPerString + m;
            const bf = bypassFault ? bypassFault[idx] || [false, false, false] : [false, false, false];
            if (!shade && !bypassFault) {
              if (!uniformModule) { irr.fill(poa.poaGlobal); uniformModule = moduleIV({ cellIrr: irr, tCell: tc, points: 60 }); }
              mods.push(uniformModule); continue;
            }
            for (let c = 0; c < 144; c++) {
              const sh = shade ? Math.min(1, Math.max(0, shade[idx * 144 + c])) : 0;
              irr[c] = poa.poaDirect * (1 - sh) + poa.poaDiffuse + poa.poaGround;
            }
            mods.push(moduleIV({ cellIrr: irr, tCell: tc, bypassFault: bf, points: 60, iMax: 1.25 * MODULE.Isc * Math.max(1, poa.poaGlobal / 1000) }));
          }
          stringCurves.push(seriesIV(mods, 60));
        }
        const array = strings > 1 ? parallelIV(stringCurves, 60) : stringCurves[0];
        const inv = inverter({ dcCurve: array, ...inverterOpts });
        pAC = inv.pAC; pDC = inv.pDC;
      }
    }
    curve.push({ t: t.getTime(), hour, pAC, pDC, poa: poaG, elevation: sun.apparentElevation });
    kWh += pAC * stepMin / 60 / 1000; kWhDC += pDC * stepMin / 60 / 1000;
  }
  return { kWh, kWhDC, curve, nModules: nMod, linkeTurbidity: tl };
}
