// PV module master (PV-01 … PV-14): one reusable factory, instanced 4× on the roof, 2× on the bench
// and 1× on the inspection pedestal. Layers are separate meshes so they can be exploded, selected
// and made transparent (X-ray). Cells are an InstancedMesh with stable logical IDs (cell_000…059).
import * as THREE from 'three';
import { MODULE, CELL, cellLocal } from './layout.js';
import { substringOfCell } from '../sim/engine.js';

let cellTexture = null;
function getCellTexture() {
  if (cellTexture) return cellTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#dfe5ee';
  g.fillRect(0, 0, 128, 128);
  // fine fingers
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 1;
  for (let y = 4; y < 128; y += 6) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke(); }
  // busbars
  g.fillStyle = '#ffffff';
  for (const x of [30, 62, 94]) g.fillRect(x, 0, 4, 128);
  // chamfered corners (mono-Si look)
  g.fillStyle = '#9aa4b0';
  for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) {
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (x ? -10 : 10), y); g.lineTo(x, y + (y ? -10 : 10)); g.fill();
  }
  cellTexture = new THREE.CanvasTexture(c);
  cellTexture.colorSpace = THREE.SRGBColorSpace;
  cellTexture.anisotropy = 4;
  return cellTexture;
}

let dustTexture = null;
function getDustTexture() {
  if (dustTexture) return dustTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const a = 0.15 + rnd() * 0.45;
    g.fillStyle = `rgba(${150 + rnd() * 40},${125 + rnd() * 30},${90 + rnd() * 30},${a})`;
    const r = 1 + rnd() * 3.5;
    g.beginPath(); g.arc(rnd() * 256, rnd() * 256, r, 0, Math.PI * 2); g.fill();
  }
  // heavier accumulation along the lower edge
  const grd = g.createLinearGradient(0, 180, 0, 256);
  grd.addColorStop(0, 'rgba(160,135,95,0)');
  grd.addColorStop(1, 'rgba(160,135,95,0.75)');
  g.fillStyle = grd;
  g.fillRect(0, 180, 256, 76);
  dustTexture = new THREE.CanvasTexture(c);
  dustTexture.colorSpace = THREE.SRGBColorSpace;
  return dustTexture;
}

export const CELL_BASE = new THREE.Color(0.07, 0.1, 0.19);
const SUBSTRING_TINTS = [new THREE.Color('#5b8fd6'), new THREE.Color('#4fb3a3'), new THREE.Color('#c9a54a')];

// Explode offsets along local +y (metres) — reversible interpolation (brief: exploded view).
const EXPLODE = { glass: 0.62, encapF: 0.42, cells: 0.22, encapR: -0.02, backsheet: -0.22, frame: 0, jbox: -0.45 };

const sharedMats = {};
function mats() {
  if (sharedMats.frame) return sharedMats;
  sharedMats.frame = new THREE.MeshStandardMaterial({ color: '#b9c0c6', metalness: 0.8, roughness: 0.35 });
  sharedMats.backsheet = new THREE.MeshStandardMaterial({ color: '#2a2f36', roughness: 0.85 });
  sharedMats.jbox = new THREE.MeshStandardMaterial({ color: '#25282b', roughness: 0.6 });
  sharedMats.cableNeg = new THREE.MeshStandardMaterial({ color: '#1c1d1f', roughness: 0.7 });
  sharedMats.cablePos = new THREE.MeshStandardMaterial({ color: '#1c1d1f', roughness: 0.7 });
  return sharedMats;
}

/**
 * @param {string} id  logical module id (M1…M4, B1, B2, INSPECT)
 * @returns module handle
 */
export function createModule(id) {
  const M = mats();
  const group = new THREE.Group();
  group.name = `module.${id}`;
  const W = MODULE.width, L = MODULE.length;
  const layers = {};

  const mkLayer = (name, geom, mat, y) => {
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.y = y;
    mesh.name = `${id}.${name}`;
    mesh.userData.baseY = y;
    mesh.userData.pick = `layer:${name}:${id}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    layers[name] = mesh;
    return mesh;
  };

  // PV-02 front glass
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#a9bccb', metalness: 0.1, roughness: 0.06, transparent: true, opacity: 0.1, depthWrite: false,
  });
  glassMat.envMapIntensity = 0.35;
  mkLayer('glass', new THREE.BoxGeometry(W - 0.03, 0.0032, L - 0.03), glassMat, 0.016).castShadow = false;
  // PV-03 front encapsulant
  const encMat = new THREE.MeshStandardMaterial({ color: '#f6f3e6', transparent: true, opacity: 0, roughness: 0.4, depthWrite: false });
  mkLayer('encapF', new THREE.BoxGeometry(W - 0.035, 0.002, L - 0.035), encMat, 0.012).castShadow = false;

  // PV-04 cells (InstancedMesh, 60)
  const cellMat = new THREE.MeshStandardMaterial({ map: getCellTexture(), roughness: 0.32, metalness: 0.25 });
  cellMat.envMapIntensity = 0.3; // close up, studio reflections would wash the cells out to white
  const cellBasicMat = new THREE.MeshBasicMaterial({ map: getCellTexture() });
  const cellGeom = new THREE.BoxGeometry(CELL.size, 0.0025, CELL.size);
  const cells = new THREE.InstancedMesh(cellGeom, cellMat, 60);
  cells.name = `${id}.cells`;
  cells.userData.pick = `cells:${id}`;
  cells.userData.baseY = 0.007;
  cells.position.y = 0.007;
  cells.castShadow = true;
  cells.receiveShadow = true;
  const m4 = new THREE.Matrix4();
  for (let c = 0; c < 60; c++) {
    const p = cellLocal(c);
    m4.makeTranslation(p.x, 0, p.z);
    cells.setMatrixAt(c, m4);
    cells.setColorAt(c, CELL_BASE);
  }
  group.add(cells);
  layers.cells = cells;

  // PV-06 interconnect ribbons (visible in X-ray) — thin strips along each column + end buses
  const ribbonMat = new THREE.MeshStandardMaterial({ color: '#d9dde2', metalness: 0.9, roughness: 0.3, transparent: true, opacity: 0.0, depthWrite: false });
  const ribbons = new THREE.Group();
  for (let col = 0; col < 6; col++) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.003, CELL.pitch * 10), ribbonMat);
    r.position.set((col - 2.5) * CELL.pitch, 0, 0);
    ribbons.add(r);
  }
  for (const z of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(CELL.pitch * 6, 0.003, 0.008), ribbonMat);
    b.position.set(0, 0, z * CELL.pitch * 5.15);
    ribbons.add(b);
  }
  ribbons.position.y = 0.0085;
  ribbons.userData.baseY = 0.0085;
  ribbons.name = `${id}.ribbons`;
  group.add(ribbons);
  layers.ribbons = ribbons;

  // PV-07 rear encapsulant, PV-08 backsheet
  mkLayer('encapR', new THREE.BoxGeometry(W - 0.035, 0.002, L - 0.035), encMat.clone(), 0.003).castShadow = false;
  mkLayer('backsheet', new THREE.BoxGeometry(W - 0.03, 0.002, L - 0.03), M.backsheet, 0.0005);

  // PV-01 aluminium frame (4 bars)
  const frame = new THREE.Group();
  frame.name = `${id}.frame`;
  const fh = MODULE.thickness;
  const bars = [
    [W, fh, 0.03, 0, -L / 2 + 0.015], [W, fh, 0.03, 0, L / 2 - 0.015],
    [0.03, fh, L - 0.06, -W / 2 + 0.015, 0], [0.03, fh, L - 0.06, W / 2 - 0.015, 0], // no overlap at the corners (no z-fighting)
  ];
  for (const [w, h, d, x, z] of bars) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M.frame);
    b.position.set(x, -0.002, z); // frame lips just over the glass
    b.castShadow = true;
    b.receiveShadow = true;
    b.userData.pick = `layer:frame:${id}`;
    frame.add(b);
  }
  frame.userData.baseY = 0;
  group.add(frame);
  layers.frame = frame;

  // PV-09 junction box + PV-10 bypass diodes (3) on the back, near the top edge
  const jbox = new THREE.Group();
  jbox.name = `${id}.junctionBox`;
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.1), M.jbox);
  box.userData.pick = `layer:jbox:${id}`;
  box.castShadow = true;
  jbox.add(box);
  const diodes = [];
  for (let s = 0; s < 3; s++) {
    const dm = new THREE.MeshStandardMaterial({ color: '#3a3f44', emissive: '#ff9a2e', emissiveIntensity: 0 });
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.03, 10), dm);
    d.rotation.z = Math.PI / 2;
    d.position.set((s - 1) * 0.045, 0.017, 0);
    d.name = `${id}.bypassDiode_${s + 1}`;
    jbox.add(d);
    diodes.push(d);
  }
  jbox.position.set(0, -0.03, -L / 2 + 0.2);
  jbox.userData.baseY = -0.03;
  group.add(jbox);
  layers.jbox = jbox;

  // PV-11/12 cable tails with PV-13 connectors (anchors: module.posAnchor / module.negAnchor)
  const posAnchor = new THREE.Object3D();
  posAnchor.name = `${id}.posAnchor`;
  posAnchor.position.set(0.22, -0.07, -L / 2 + 0.05);
  const negAnchor = new THREE.Object3D();
  negAnchor.name = `${id}.negAnchor`;
  negAnchor.position.set(-0.22, -0.07, -L / 2 + 0.05);
  group.add(posAnchor, negAnchor);
  for (const [anchor, sx] of [[posAnchor, 1], [negAnchor, -1]]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.05, -0.04, -L / 2 + 0.2),
      new THREE.Vector3(sx * 0.15, -0.07, -L / 2 + 0.14),
      anchor.position.clone(),
    ]);
    const tail = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.005, 6), M.cableNeg);
    group.add(tail);
    const conn = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 10),
      new THREE.MeshStandardMaterial({ color: sx > 0 ? '#8a2b25' : '#202326', roughness: 0.5 }));
    conn.rotation.x = Math.PI / 2;
    conn.position.copy(anchor.position);
    conn.name = `${id}.${sx > 0 ? 'pos' : 'neg'}Connector`;
    // MC4 detail: coupling nut, cable boot, locking latch (body colour still shows polarity / the open fault)
    const mcDark = M.mc4 || (M.mc4 = new THREE.MeshStandardMaterial({ color: '#1a1c1f', roughness: 0.4 }));
    const nutM = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.012, 6), mcDark);
    nutM.position.y = 0.012;
    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.011, 0.018, 12), mcDark);
    boot.position.y = 0.034;
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.016, 0.004), mcDark);
    latch.position.set(0, -0.018, 0.012);
    conn.add(nutM, boot, latch);
    group.add(conn);
    anchor.userData.connector = conn;
  }

  // Soiling overlay (variable dust) just above the glass
  const dustMat = new THREE.MeshBasicMaterial({ map: getDustTexture(), transparent: true, opacity: 0, depthWrite: false });
  const dust = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.04, L - 0.04), dustMat);
  dust.rotation.x = -Math.PI / 2;
  dust.position.y = 0.0195;
  dust.renderOrder = 3;
  group.add(dust);

  // Bypass path indicators (X-ray only): one arc per substring along the module edge
  const bypassLines = [];
  for (let s = 0; s < 3; s++) {
    const x = (s * 2 - 2.5 + 0.5) * CELL.pitch;
    const pts = [
      new THREE.Vector3(x, 0.03, -L / 2 + 0.08),
      new THREE.Vector3(x, 0.09, 0),
      new THREE.Vector3(x, 0.03, L / 2 - 0.08),
    ];
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(...pts), 24, 0.012, 8),
      new THREE.MeshBasicMaterial({ color: '#ff9a2e', transparent: true, opacity: 0.9 }),
    );
    tube.visible = false;
    tube.name = `${id}.bypassPath_${s + 1}`;
    group.add(tube);
    bypassLines.push(tube);
  }

  // Hit box for module-level selection (separate from detailed meshes — brief asset convention)
  const hit = new THREE.Mesh(new THREE.BoxGeometry(W, 0.08, L), new THREE.MeshBasicMaterial({ visible: false }));
  hit.userData.pick = `module:${id}`;
  hit.name = `${id}.hitBox`;
  group.add(hit);

  const handle = {
    id, group, layers, cells, diodes, bypassLines, dust, hit, posAnchor, negAnchor,
    cellMat, cellBasicMat, glassMat, explode: 0,
    setExplode(t) {
      handle.explode = t;
      for (const [k, off] of Object.entries(EXPLODE)) {
        const obj = layers[k];
        if (!obj) continue;
        obj.position.y = obj.userData.baseY + off * t;
        if (k === 'cells') layers.ribbons.position.y = layers.ribbons.userData.baseY + off * t;
        if (k === 'jbox') obj.position.y = obj.userData.baseY + off * t;
      }
      dust.visible = t < 0.02;
      // Encapsulant layers are only distinguishable once separated (assembled module stays dark).
      const encOp = Math.min(0.35, t * 0.6);
      layers.encapF.material.opacity = encOp;
      layers.encapR.material.opacity = encOp;
      hit.userData.disabled = t > 0.02;
    },
    /** Colour cells via callback (cellIndex) → THREE.Color */
    paintCells(fn) {
      for (let c = 0; c < 60; c++) cells.setColorAt(c, fn(c));
      cells.instanceColor.needsUpdate = true;
    },
    resetCells() { handle.paintCells(() => CELL_BASE); },
    setXray(on) {
      glassMat.opacity = on ? 0.04 : 0.1;
      layers.backsheet.material.transparent = on;
      layers.backsheet.material.opacity = on ? 0.15 : 1;
      ribbons.children[0].material.opacity = on ? 0.95 : 0.0;
      frame.children.forEach((b) => { b.material.transparent = on; b.material.opacity = on ? 0.35 : 1; });
    },
    setThermal(on) { cells.material = on ? cellBasicMat : cellMat; },
    setSoiling(v) { dustMat.opacity = Math.min(0.95, v * 1.9); },
    setBypass(indexes) {
      for (let s = 0; s < 3; s++) {
        const on = indexes.includes(s);
        diodes[s].material.emissiveIntensity = on ? 2.5 : 0;
        bypassLines[s].visible = on;
      }
    },
    showBypassLines(show) { bypassLines.forEach((l) => { if (!show) l.visible = false; }); },
  };
  // Backsheet & frame materials are shared: clone so X-ray on one module does not affect others.
  layers.backsheet.material = M.backsheet.clone();
  frame.children.forEach((b) => { b.material = M.frame.clone(); });
  return handle;
}

export function substringTint(c) {
  return SUBSTRING_TINTS[substringOfCell(c)];
}

/** False-colour palette (ironbow-like) for thermal imaging, t in 0..1 */
export function thermalColor(t) {
  const stops = [
    [0, [0.05, 0.02, 0.25]], [0.25, [0.45, 0.05, 0.55]], [0.5, [0.85, 0.2, 0.25]],
    [0.75, [0.98, 0.6, 0.1]], [1, [1, 0.97, 0.75]],
  ];
  t = Math.min(1, Math.max(0, t));
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, a] = stops[i - 1];
      const [t1, b] = stops[i];
      const k = (t - t0) / (t1 - t0);
      return new THREE.Color(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
    }
  }
  return new THREE.Color(...stops[stops.length - 1][1]);
}
