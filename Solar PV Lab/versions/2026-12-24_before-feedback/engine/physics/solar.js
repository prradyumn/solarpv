// Sun, sky and plane-of-array models. Pure functions, no DOM, no deps.
// Ports of pvlib-python 0.16 (BSD-3): spa.solar_position (NREL SPA), clearsky.ineichen,
// atmosphere.get_relative_airmass('kastenyoung1989'), irradiance.get_extra_radiation('spencer'),
// irradiance.get_total_irradiance('isotropic'|'haydavies'), iam.physical, temperature.faiman.
import { L0, L1, L2, L3, L4, L5, B0, B1, R0, R1, R2, R3, R4, NUT_ABCD, NUT_Y } from './spaTables.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const cosd = (x) => Math.cos(x * D2R), sind = (x) => Math.sin(x * D2R);
const mod360 = (x) => ((x % 360) + 360) % 360;

function sumTerms(t, x) { // sum A*cos(B + C*x) over rows of 3
  let s = 0;
  for (let r = 0; r < t.length; r += 3) s += t[r] * Math.cos(t[r + 1] + t[r + 2] * x);
  return s;
}

/** pvlib atmosphere.alt2pres -> Pa */
export function alt2pres(alt) { return 100 * Math.pow((44331.514 - alt) / 11880.516, 1 / 0.1902632); }

/**
 * NREL SPA (Reda & Andreas 2004), same as pvlib get_solarposition(method='nrel_numpy').
 * date: JS Date (absolute instant). Angles in degrees, azimuth from north clockwise.
 * opts: { deltaT = 67 s (pvlib default), pressure = alt2pres(altitude) Pa, temperature = 12 °C, atmosRefract = 0.5667 }
 */
export function solarPosition(date, lat, lon, altitude_m = 50, opts = {}) {
  const deltaT = opts.deltaT ?? 67.0;
  const pressure = (opts.pressure ?? alt2pres(altitude_m)) / 100; // mbar
  const temp = opts.temperature ?? 12;
  const atmosRefract = opts.atmosRefract ?? 0.5667;
  const unix = (date instanceof Date ? date.getTime() : +date) / 1000;

  const jd = unix / 86400 + 2440587.5;
  const jde = jd + deltaT / 86400;
  const jc = (jd - 2451545) / 36525;
  const jce = (jde - 2451545) / 36525;
  const jme = jce / 10;

  // heliocentric longitude / latitude / radius
  const lrad = (sumTerms(L0, jme) + sumTerms(L1, jme) * jme + sumTerms(L2, jme) * jme ** 2 +
    sumTerms(L3, jme) * jme ** 3 + sumTerms(L4, jme) * jme ** 4 + sumTerms(L5, jme) * jme ** 5) / 1e8;
  const L = mod360(lrad * R2D);
  const B = ((sumTerms(B0, jme) + sumTerms(B1, jme) * jme) / 1e8) * R2D;
  const R = (sumTerms(R0, jme) + sumTerms(R1, jme) * jme + sumTerms(R2, jme) * jme ** 2 +
    sumTerms(R3, jme) * jme ** 3 + sumTerms(R4, jme) * jme ** 4) / 1e8;
  const theta = mod360(L + 180);
  const beta = -B;

  // nutation
  const x0 = 297.85036 + 445267.111480 * jce - 0.0019142 * jce ** 2 + jce ** 3 / 189474;
  const x1 = 357.52772 + 35999.050340 * jce - 0.0001603 * jce ** 2 - jce ** 3 / 300000;
  const x2 = 134.96298 + 477198.867398 * jce + 0.0086972 * jce ** 2 + jce ** 3 / 56250;
  const x3 = 93.27191 + 483202.017538 * jce - 0.0036825 * jce ** 2 + jce ** 3 / 327270;
  const x4 = 125.04452 - 1934.136261 * jce + 0.0020708 * jce ** 2 + jce ** 3 / 450000;
  let dpsi = 0, deps = 0;
  for (let r = 0, n = NUT_Y.length / 5; r < n; r++) {
    const arg = (NUT_Y[r * 5] * x0 + NUT_Y[r * 5 + 1] * x1 + NUT_Y[r * 5 + 2] * x2 + NUT_Y[r * 5 + 3] * x3 + NUT_Y[r * 5 + 4] * x4) * D2R;
    dpsi += (NUT_ABCD[r * 4] + NUT_ABCD[r * 4 + 1] * jce) * Math.sin(arg);
    deps += (NUT_ABCD[r * 4 + 2] + NUT_ABCD[r * 4 + 3] * jce) * Math.cos(arg);
  }
  dpsi /= 36000000; deps /= 36000000;

  const U = jme / 10;
  const e0 = 84381.448 - 4680.93 * U - 1.55 * U ** 2 + 1999.25 * U ** 3 - 51.38 * U ** 4 - 249.67 * U ** 5
    - 39.05 * U ** 6 + 7.12 * U ** 7 + 27.87 * U ** 8 + 5.79 * U ** 9 + 2.45 * U ** 10;
  const eps = e0 / 3600 + deps;
  const dtau = -20.4898 / (3600 * R);
  const lamd = theta + dpsi + dtau;
  const v0 = mod360(280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * jc ** 2 - jc ** 3 / 38710000);
  const v = v0 + dpsi * cosd(eps);
  const alpha = mod360(Math.atan2(sind(lamd) * cosd(eps) - Math.tan(beta * D2R) * sind(eps), cosd(lamd)) * R2D);
  const delta = Math.asin(sind(beta) * cosd(eps) + cosd(beta) * sind(eps) * sind(lamd)) * R2D;
  const H = mod360(v + lon - alpha);

  // topocentric
  const xi = 8.794 / (3600 * R);
  const u = Math.atan(0.99664719 * Math.tan(lat * D2R));
  const x = Math.cos(u) + altitude_m / 6378140 * cosd(lat);
  const y = 0.99664719 * Math.sin(u) + altitude_m / 6378140 * sind(lat);
  const dalpha = Math.atan2(-x * sind(xi) * sind(H), cosd(delta) - x * sind(xi) * cosd(H)) * R2D;
  const deltaP = Math.atan2((sind(delta) - y * sind(xi)) * cosd(dalpha), cosd(delta) - x * sind(xi) * cosd(H)) * R2D;
  const Hp = H - dalpha;
  const e0p = Math.asin(sind(lat) * sind(deltaP) + cosd(lat) * cosd(deltaP) * cosd(Hp)) * R2D;
  const de = e0p >= -1 * (0.26667 + atmosRefract)
    ? (pressure / 1010) * (283 / (273 + temp)) * 1.02 / (60 * Math.tan((e0p + 10.3 / (e0p + 5.11)) * D2R)) : 0;
  const e = e0p + de;
  const gamma = mod360(Math.atan2(sind(Hp), cosd(Hp) * sind(lat) - Math.tan(deltaP * D2R) * cosd(lat)) * R2D);
  const azimuth = mod360(gamma + 180);
  return { zenith: 90 - e0p, apparentZenith: 90 - e, elevation: e0p, apparentElevation: e, azimuth,
    declination: deltaP, earthSunDistance: R };
}

/** Day of year (1..366) in UTC, as pandas .dayofyear on a UTC index (pvlib default). */
export function dayOfYearUTC(date) {
  const d = date instanceof Date ? date : new Date(date);
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.floor((d.getTime() - start) / 86400000) + 1;
}

/** pvlib get_extra_radiation(method='spencer'), W/m². doy = day of year (pvlib uses the timestamp's own calendar day). */
export function extraRadiation(doy, solarConstant = 1366.1) {
  const b = 2 * Math.PI / 365 * (doy - 1);
  return solarConstant * (1.00011 + 0.034221 * Math.cos(b) + 0.00128 * Math.sin(b) + 0.000719 * Math.cos(2 * b) + 7.7e-5 * Math.sin(2 * b));
}

/** Kasten & Young 1989 relative airmass (apparent zenith). NaN above 90°. */
export function relativeAirmass(apparentZenith) {
  if (!(apparentZenith <= 90)) return NaN;
  return 1 / (cosd(apparentZenith) + 0.50572 * Math.pow(6.07995 + (90 - apparentZenith), -1.6364));
}

/**
 * Ineichen-Perez clear sky (pvlib location.get_clearsky 'ineichen', perez_enhancement=False).
 * opts.dayOfYear: calendar day used for extraterrestrial DNI (pvlib uses the local-time index day). Default: UTC day of `date`.
 */
export function clearSky(sunPos, date, { linkeTurbidity = 4.5, altitude_m = 50, dayOfYear = null } = {}) {
  const z = sunPos.apparentZenith;
  if (!(z < 90)) return { ghi: 0, dni: 0, dhi: 0 };
  const doy = dayOfYear ?? dayOfYearUTC(date);
  const dniExtra = extraRadiation(doy);
  const am = relativeAirmass(z) * alt2pres(altitude_m) / 101325;
  const cz = Math.max(cosd(z), 0);
  const tl = linkeTurbidity;
  const fh1 = Math.exp(-altitude_m / 8000), fh2 = Math.exp(-altitude_m / 1250);
  const cg1 = 5.09e-5 * altitude_m + 0.868, cg2 = 3.92e-5 * altitude_m + 0.0387;
  let ghi = Math.exp(-cg2 * am * (fh1 + fh2 * (tl - 1)));
  ghi = cg1 * dniExtra * cz * Math.max(ghi, 0);
  const b = 0.664 + 0.163 / fh1;
  const bnci = dniExtra * Math.max(b * Math.exp(-0.09 * am * (tl - 1)), 0);
  let bnci2 = (1 - (0.1 - 0.2 * Math.exp(-tl)) / (0.1 + 0.882 / fh1)) / cz;
  bnci2 = ghi * Math.min(Math.max(bnci2, 0), 1e20);
  const dni = Math.min(bnci, bnci2);
  const dhi = ghi - dni * cz;
  return { ghi, dni, dhi, dniExtra, airmassAbsolute: am };
}

/** cos(AOI) (pvlib aoi_projection, clipped to [-1,1]) */
export function aoiProjection(tilt, surfAz, zenith, sunAz) {
  const p = cosd(tilt) * cosd(zenith) + sind(tilt) * sind(zenith) * cosd(sunAz - surfAz);
  return Math.min(1, Math.max(-1, p));
}

/** pvlib iam.physical (Fresnel + absorption, no AR coat): n=1.526, K=4, L=0.002 */
export function iamPhysical(aoi, n = 1.526, K = 4.0, L = 0.002) {
  if (!(aoi < 90)) return 0;
  const n1 = 1, n2 = n;
  let ct = Math.max(0, cosd(aoi)), st = Math.sqrt(1 - ct * ct);
  const n1c1 = n1 * ct, n2c1 = n2 * ct;
  st = n1 / n2 * st; const ct2 = Math.sqrt(1 - st * st);
  const n1c2 = n1 * ct2, n2c2 = n2 * ct2;
  const rs = ((n1c1 - n2c2) / (n1c1 + n2c2)) ** 2;
  const rp = ((n1c2 - n2c1) / (n1c2 + n2c1)) ** 2;
  const r0 = ((n1 - n2) / (n1 + n2)) ** 2;
  const abs = Math.exp(-K * L / ct2);
  const ts = (1 - rs) * abs, tp = (1 - rp) * abs, t0 = (1 - r0) * Math.exp(-K * L);
  const iam = (ts + tp) / 2 / t0;
  return Number.isFinite(iam) ? iam : 0;
}

/**
 * Plane-of-array irradiance (pvlib get_total_irradiance, model 'isotropic' or 'haydavies').
 * Returns:
 *  poaDirect   = DNI·cos(AOI)·IAM_physical    (effective beam reaching the cells)
 *  poaDiffuse  = sky diffuse on the plane      (no IAM; teaching simplification)
 *  poaGround   = GHI·albedo·(1−cos tilt)/2
 *  poaGlobal   = poaDirect + poaDiffuse + poaGround   (what the cells "see")
 *  poaGlobalNoIam / poaDirectNoIam = exactly pvlib's poa_global / poa_direct
 */
export function poaIrradiance({ sunPos, ghi, dni, dhi, tilt, surfaceAzimuth, albedo = 0.2, model = 'isotropic', dniExtra = null, date = null }) {
  const z = sunPos.apparentZenith;
  const cosAoi = aoiProjection(tilt, surfaceAzimuth, z, sunPos.azimuth);
  const aoi = Math.acos(cosAoi) * R2D;
  if (!(z < 90) || !(ghi > 0)) {
    return { poaGlobal: 0, poaDirect: 0, poaDiffuse: 0, poaGround: 0, aoi, iam: 0, poaGlobalNoIam: 0, poaDirectNoIam: 0 };
  }
  const beam = Math.max(dni * cosAoi, 0);
  let sky;
  if (model === 'haydavies') {
    const ex = dniExtra ?? extraRadiation(date ? dayOfYearUTC(date) : 80);
    const Rb = Math.max(cosAoi, 0) / Math.max(cosd(z), 0.01745);
    const AI = dni / ex;
    sky = Math.max(dhi * (1 - AI) * 0.5 * (1 + cosd(tilt)), 0) + Math.max(dhi * AI * Rb, 0);
  } else {
    sky = dhi * (1 + cosd(tilt)) / 2;
  }
  const ground = ghi * albedo * (1 - cosd(tilt)) / 2;
  const iam = iamPhysical(aoi);
  const direct = beam * iam;
  return { poaGlobal: direct + sky + ground, poaDirect: direct, poaDiffuse: sky, poaGround: ground, aoi, iam,
    poaGlobalNoIam: beam + sky + ground, poaDirectNoIam: beam };
}

/** Faiman module temperature (pvlib temperature.faiman, u0=25, u1=6.84). */
export function cellTemperature({ poaGlobal, tAir, windSpeed = 1.0, u0 = 25.0, u1 = 6.84 }) {
  return tAir + Math.max(poaGlobal, 0) / (u0 + u1 * windSpeed);
}
