// Shadow detection: maps geometric occlusion onto cell IDs (brief: "Shadow detection" engine module).
// Uses analytic ray tests against simple occluder primitives so it is fast, deterministic and
// runs identically in the browser and in Node tests. Each cell is sampled at 4 points → fraction.
import { TANK as DEFAULT_TANK, STAIRWELL, ADJ_BUILDING, BUILDING, PARAPET, RACK_SITES, RACK_PIVOT_HEIGHT, RACK_DECK, cellLocal, moduleOffsetX, CELL, ROOF_Y } from './layout.js';
import { sunVector } from '../sim/engine.js';

const deg = Math.PI / 180;

function rayBox(o, d, b) {
  let tmin = 1e-4, tmax = 1e9;
  for (const [ax, lo, hi] of [['x', b.minX, b.maxX], ['y', b.minY, b.maxY], ['z', b.minZ, b.maxZ]]) {
    if (Math.abs(d[ax]) < 1e-12) {
      if (o[ax] < lo || o[ax] > hi) return false;
    } else {
      let t1 = (lo - o[ax]) / d[ax];
      let t2 = (hi - o[ax]) / d[ax];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
  }
  return true;
}

function rayCylinder(o, d, c) {
  // vertical cylinder centre (cx,cz), radius r, y in [y0,y1]
  const ox = o.x - c.cx, oz = o.z - c.cz;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-12) return false;
  const b = 2 * (ox * d.x + oz * d.z);
  const cc = ox * ox + oz * oz - c.r * c.r;
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return false;
  const s = Math.sqrt(disc);
  for (const t of [(-b - s) / (2 * a), (-b + s) / (2 * a)]) {
    if (t <= 1e-4) continue;
    const y = o.y + d.y * t;
    if (y >= c.y0 && y <= c.y1) return true;
  }
  // cap
  if (Math.abs(d.y) > 1e-12) {
    const t = (c.y1 - o.y) / d.y;
    if (t > 1e-4) {
      const x = ox + d.x * t, z = oz + d.z * t;
      if (x * x + z * z <= c.r * c.r) return true;
    }
  }
  return false;
}

export function buildOccluders(TANK = DEFAULT_TANK) {
  const P = PARAPET;
  const B = BUILDING;
  const boxes = [
    { name: 'stairwell', minX: STAIRWELL.minX, maxX: STAIRWELL.maxX, minY: ROOF_Y, maxY: ROOF_Y + STAIRWELL.height, minZ: STAIRWELL.minZ, maxZ: STAIRWELL.maxZ },
    { name: 'parapetN', minX: B.minX, maxX: B.maxX, minY: 0, maxY: P.height, minZ: B.minZ, maxZ: B.minZ + P.thickness },
    { name: 'parapetS', minX: B.minX, maxX: B.maxX, minY: 0, maxY: P.height, minZ: B.maxZ - P.thickness, maxZ: B.maxZ },
    { name: 'parapetW', minX: B.minX, maxX: B.minX + P.thickness, minY: 0, maxY: P.height, minZ: B.minZ, maxZ: B.maxZ },
    // tank support legs (thin)
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => ({
      name: 'tankLeg', minX: TANK.x + sx * 0.55 - 0.04, maxX: TANK.x + sx * 0.55 + 0.04, minY: 0, maxY: TANK.supportHeight,
      minZ: TANK.z + sz * 0.55 - 0.04, maxZ: TANK.z + sz * 0.55 + 0.04,
    })),
  ];
  const cylinders = [{ name: 'tank', cx: TANK.x, cz: TANK.z, r: TANK.radius, y0: TANK.supportHeight, y1: TANK.supportHeight + TANK.height }];
  return { boxes, cylinders };
}

const OCCLUDERS = buildOccluders();

/** World position of a local point on module k given rack state. */
export function rackLocalToWorld(p, k, rack) {
  const site = RACK_SITES[rack.site || 'A'];
  const tilt = rack.tilt * deg;
  const yaw = (180 - rack.azimuth) * deg;
  // module plane local: (x + offset, 0 + p.y, z)
  let x = p.x + moduleOffsetX(k), y = (p.y || 0) + RACK_DECK, z = p.z;
  // tilt about X
  const y1 = y * Math.cos(tilt) - z * Math.sin(tilt);
  const z1 = y * Math.sin(tilt) + z * Math.cos(tilt);
  // yaw about Y
  const x2 = x * Math.cos(yaw) + z1 * Math.sin(yaw);
  const z2 = -x * Math.sin(yaw) + z1 * Math.cos(yaw);
  return { x: x2 + site.x, y: y1 + RACK_PIVOT_HEIGHT - RACK_DECK, z: z2 + site.z };
}

function occluded(o, d, occ) {
  for (const b of occ.boxes) if (rayBox(o, d, b)) return true;
  for (const c of occ.cylinders) if (rayCylinder(o, d, c)) return true;
  return false;
}

/**
 * Per-cell beam shade fraction (0..1) for each of the 4 rooftop modules.
 * @returns {Float32Array[]} length 4, each 60 values
 */
export function computeRoofShade(sun, rack, occ = OCCLUDERS) {
  const out = [];
  if (sun.elevation <= 0) {
    for (let k = 0; k < 4; k++) out.push(new Float32Array(60).fill(1));
    return out;
  }
  const s = sunVector(sun.elevation, sun.azimuth);
  const d = { x: s.e, y: s.u, z: -s.n };
  const q = CELL.size * 0.3;
  const offs = [[-q, -q], [q, -q], [-q, q], [q, q]];
  for (let k = 0; k < 4; k++) {
    const arr = new Float32Array(60);
    for (let c = 0; c < 60; c++) {
      const cl = cellLocal(c);
      let hits = 0;
      for (const [dx, dz] of offs) {
        const o = rackLocalToWorld({ x: cl.x + dx, y: 0.03, z: cl.z + dz }, k, rack);
        if (occluded(o, d, occ)) hits++;
      }
      arr[c] = hits / offs.length;
    }
    out.push(arr);
  }
  return out;
}
