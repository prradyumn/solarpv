// World layout shared by rendering and shading (pure numbers — usable in Node tests).
// Axes: x = east, y = up, z = south (so north = −z). Units: metres. Roof surface at y = 0.

export const ROOF_Y = 0;
export const GROUND_Y = -7;

export const BUILDING = { minX: -10, maxX: 10, minZ: -7, maxZ: 7, height: 7 };
export const PARAPET = { height: 1.0, thickness: 0.2, edgeGap: { side: 'east', from: -2, to: 2 } };

export const STAIRWELL = { minX: -9, maxX: -5, minZ: -6.5, maxZ: -3, height: 2.8 };
// Equipment board on the south face of the stairwell.
export const EQUIP_BOARD = { x: -7, z: -2.92, y: 1.3 };

export const TANK = { x: -3.6, z: 1.9, radius: 0.8, height: 1.5, supportHeight: 1.2 };

export const ADJ_BUILDING = { minX: 13, maxX: 21, minZ: -20, maxZ: -9, height: 16 };

// Array rack. Two candidate sites for the shading experiment (site B avoids the tank shadow).
export const RACK_SITES = {
  A: { x: 0, z: 0.5 },
  B: { x: 4, z: -0.5 },
};
export const RACK_PIVOT_HEIGHT = 0.95;
// The module plane sits this far above the tilt hinge (rails + purlins between them), so the hinge is
// under the purlins instead of passing through the glass. Pivot axis height = RACK_PIVOT_HEIGHT − RACK_DECK.
export const RACK_DECK = 0.1;

export const MODULE = { width: 1.0, length: 1.65, thickness: 0.04, gap: 0.05 };
export const CELL = { size: 0.156, pitch: 0.158 };
export const ROOF_MODULE_IDS = ['M1', 'M2', 'M3', 'M4'];
export const BENCH_MODULE_IDS = ['B1', 'B2'];

/** Local x offset of module k (0..3) on the rack, west → east. */
export function moduleOffsetX(k, count = 4) {
  const span = MODULE.width + MODULE.gap;
  return (k - (count - 1) / 2) * span;
}

/** Local (module-space) centre of cell c: module lies in local XZ plane, normal +y, row 0 at top (−z). */
export function cellLocal(c) {
  const row = Math.floor(c / 6);
  const col = c % 6;
  return { x: (col - 2.5) * CELL.pitch, z: (row - 4.5) * CELL.pitch };
}

// Training bench in the courtyard (isolated, reference-lit) and the inspection pedestal.
export const BENCH = { x: 15, y: GROUND_Y, z: 12 };
export const INSPECT = { x: -16, y: GROUND_Y, z: 12 };
