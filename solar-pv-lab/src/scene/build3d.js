// 3D side of the guided installation (scene s00 / demo d0).
// - Every installable part is a set of existing scene roots (procedural + GLB dressing), found by name/role.
// - While a build is active, parts that are not installed yet are hidden; the next target shows as a glowing
//   "ghost" (a translucent clone of the real part, same place) that the learner taps.
// - Installing a part drops it into place with a short ease-out; the lightning arrester and the AC earth strap
//   are added here (the rest of the lesson shows them too).
// Outside the installation scene everything is visible, so the other 14 scenes are unchanged.
import * as THREE from 'three';
import { EQUIP_BOARD, STAIRWELL } from './layout.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { craftMats, Batch, run, stations, nut, wallSaddle, fillet, sweepTube } from './craft.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Lightning arrester (LA) north of the array with its own down conductor and earth pit; the AC earth at the board. */
function addEarthingExtras(world) {
  const CM = craftMats();
  const la = new THREE.Group();
  la.name = 'SAFE.lightningArrester';
  la.position.set(2.7, 0, -1.2);
  const b = new Batch();
  b.add(new RoundedBoxGeometry(0.45, 0.22, 0.45, 3, 0.02), CM.concrete, V(0, 0.11, 0)); // pedestal
  b.add(new THREE.BoxGeometry(0.3, 0.015, 0.3), CM.galv, V(0, 0.2275, 0)); // base plate
  for (const [x, z] of [[-0.11, -0.11], [0.11, -0.11], [-0.11, 0.11], [0.11, 0.11]]) {
    nut(b, V(x, 0.241, z), V(0, 1, 0), 0.013);
    b.add(new THREE.CylinderGeometry(0.006, 0.006, 0.03, 8), CM.steelDark, V(x, 0.255, z));
  }
  const MT = 0.235, MH = 2.68; // mast: 50 mm GI pipe
  b.add(new THREE.CylinderGeometry(0.024, 0.024, MH, 20), CM.galv, V(0, MT + MH / 2, 0));
  for (let i = 0; i < 4; i++) { // gussets
    const gs = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.1, 0), new THREE.Vector2(0, 0.16)]);
    const gg = new THREE.ExtrudeGeometry(gs, { depth: 0.008, bevelEnabled: false }).translate(0.022, 0, -0.004);
    b.add(gg, CM.galv, V(0, MT, 0), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), i * Math.PI / 2 + Math.PI / 4));
  }
  b.add(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 20), CM.galv, V(0, 1.6, 0)); // pipe coupler
  const top = MT + MH;
  b.add(new THREE.CylinderGeometry(0.012, 0.026, 0.06, 16), CM.galv, V(0, top + 0.03, 0)); // reducer
  b.add(new THREE.CylinderGeometry(0.009, 0.009, 0.42, 12), CM.copper, V(0, top + 0.27, 0)); // air terminal rod
  b.add(new THREE.ConeGeometry(0.009, 0.05, 12), CM.copper, V(0, top + 0.505, 0));
  for (let i = 0; i < 4; i++) { // Franklin crown spikes
    const a = i * Math.PI / 2;
    const d = V(Math.cos(a) * 0.42, 1, Math.sin(a) * 0.42).normalize();
    const base = V(0, top + 0.36, 0);
    b.addAlong(new THREE.CylinderGeometry(0.0035, 0.0035, 0.13, 8), CM.copper, base.clone().addScaledVector(d, 0.065), d);
    b.addAlong(new THREE.ConeGeometry(0.0035, 0.025, 8), CM.copper, base.clone().addScaledVector(d, 0.142), d);
  }
  // down conductor on stand-off holders, over the base plate, down the pedestal
  const cx = 0.065;
  for (let y = 0.6; y < top - 0.1; y += 0.55) {
    b.addAlong(new THREE.CylinderGeometry(0.004, 0.004, cx - 0.024, 8), CM.steelDark, V(0.024 + (cx - 0.024) / 2, y, 0), V(1, 0, 0));
    b.add(new THREE.TorusGeometry(0.0075, 0.0025, 6, 12).rotateX(Math.PI / 2), CM.steelDark, V(cx, y, 0));
  }
  b.add(new THREE.BoxGeometry(0.05, 0.03, 0.012), CM.copper, V(0.03, top + 0.06, 0)); // rod clamp
  const down = run([V(cx, top + 0.06, 0), V(cx, 0.27, 0), V(0.24, 0.27, 0), V(0.24, 0.2, 0)], 0.005, CM.copper, 0.04, 10);
  la.add(down, b.build('SAFE.laParts'));
  // own conductor to its own earth pit (separate from the DC and AC earths)
  for (const m of world.earthRoute(V(2.7 + 0.24, 0.2, -1.2), 2.94, CM.copper, 0.005)) { m.position.sub(la.position); la.add(m); }
  la.traverse((o) => { if (o.isMesh) { o.userData.pick = 'component:la'; world.pickables.push(o); } });
  world.scene.add(la);
  world._addLabel(la, 'tag.la', V(0, 3.55, 0), 'lbl lbl-small', null, 14);
  world.lightningArrester = la;

  // AC earth: from the ACDB earth bar, down the board, along its base, round the stairwell, to its own pit
  const acEarth = new THREE.Group();
  acEarth.name = 'ELE-12.acEarth';
  world.scene.add(acEarth);
  world.acEarth = acEarth;
  world.rebuildAcEarth = function rebuildAcEarth() {
    for (const c of [...acEarth.children]) { acEarth.remove(c); c.traverse((o) => o.geometry?.dispose()); }
    world.pickables = world.pickables.filter((p) => !p.userData.acEarth);
    const P = world._ports || {};
    const ex = EQUIP_BOARD.x + ((P.acOut?.x ?? 0.8) + 0.16), ey = (P.acIn?.y ?? 0.95) + 0.06;
    const ez = EQUIP_BOARD.z + 0.025 + 0.008;
    world.acLug = V(ex, ey + 0.02, ez);
    const lb = new Batch();
    lb.add(new THREE.BoxGeometry(0.03, 0.05, 0.004), CM.copper, V(ex, ey + 0.02, ez - 0.004));
    nut(lb, V(ex, ey + 0.03, ez), V(0, 0, 1), 0.008);
    const drop = run([V(ex, ey + 0.01, ez), V(ex, 0.05, ez)], 0.006, CM.earth, 0.03);
    for (const st of stations(drop.userData.path, 0.3, 0.1)) wallSaddle(lb, st.p, st.t, V(0, 0, 1), 0.006);
    acEarth.add(drop, lb.build('ELE-12.acLug'));
    for (const m of world.earthRoute(V(ex, 0.05, ez), STAIRWELL.maxX + 0.07, CM.earth, 0.006, 0)) acEarth.add(m);
    acEarth.traverse((o) => { if (o.isMesh) { o.userData.pick = 'component:earthing'; o.userData.acEarth = true; world.pickables.push(o); } });
  };
  world.rebuildAcEarth();
}

/** part key → scene roots (computed lazily: GLB dressing adds objects after start-up). */
function registry(world) {
  const mount = world.rackAz.children.find((c) => c.name === 'MNT.mountingStructure');
  const rails = world.rackTilt.children.find((c) => c.name === 'MNT-02.rails');
  const ballast = [], legs = [];
  for (const c of mount?.children || []) (c.userData.role === 'ballast' ? ballast : legs).push(c);
  const eq = world.equip;
  const ppe = world.scene.getObjectByName('SAFE-01..03.ppe');
  const routeParts = (k) => world.routeGroup.children.filter((c) => c.userData.buildPart === k);
  const reg = {
    ppe: ppe ? ppe.children.slice(1) : [], // everything on the shelf except the shelf board
    ballast,
    structure: [...legs, rails].filter(Boolean),
    ajb: [world.combiner, world.rackAz.getObjectByName('ELE-07.post')].filter(Boolean),
    dcdb: [world.dcDoor?.parent, eq?.getObjectByName('SAFE-04.warningSign'), ...routeParts('dcdb')].filter(Boolean),
    inverter: [world.resolve('component:inverter'), ...routeParts('inverter')].filter(Boolean),
    acdb: [world.resolve('component:acdist'), world.scene.getObjectByName('ELE.acIsolator'), ...routeParts('acdb')].filter(Boolean),
    meter: [world.resolve('component:meter')].filter(Boolean),
    earth: [world.earthing, world.earthRun].filter(Boolean),
    acEarth: [world.acEarth].filter(Boolean), // fitted together with the ACDB
    la: [world.lightningArrester].filter(Boolean),
    // safety-scene props (damaged cable, hose/toolbox): not part of a fresh installation
    clutter: ['cable', 'obstruction'].map((h) => world.hazards?.[h]?.root).filter(Boolean),
  };
  for (const [id, m] of Object.entries(world.roofModules)) reg[`mod:${id}`] = [m.group];
  return reg;
}

export function initBuild(world) {
  addEarthingExtras(world);
  world.build = null; // { parts:Set, target:{id, parts, ghost:'clone'|'string'|null, string?}, highlight:[objects] }
  world._buildAnims = [];
  world._ghost = null;
  world._ghostMat = new THREE.MeshBasicMaterial({ color: '#29d3f0', transparent: true, opacity: 0.35, depthWrite: false });
  world._ghostEdge = new THREE.LineBasicMaterial({ color: '#7fe9ff', transparent: true, opacity: 0.9 });

  const isFlow = (o) => world.flowDC?.includes(o) || world.flowAC?.includes(o);

  /** Show/hide parts for the current installation state. Called from World.sync (after flows) and on change. */
  world.applyBuild = function applyBuild() {
    const b = this.build;
    if (!this._reg || this._regModels !== this.modelsLoaded || this._buildKey === null) {
      this._reg = registry(this);
      this._regModels = this.modelsLoaded;
      this._buildKey = 'reg';
    }
    for (const [key, objs] of Object.entries(this._reg)) {
      let show = !b || b.parts.has(key);
      if (key === 'ppe') show = !b || !b.parts.has('ppe'); // worn → gone from the shelf
      if (key === 'clutter') show = !b && !!this._hazardMode; // staged only for the safety inspection
      for (const o of objs) {
        if (o.userData.replaced) continue; // procedural stand-in swapped for a GLB model (dress.js)
        if (isFlow(o)) { if (!show) o.visible = false; continue; }
        o.visible = show;
      }
    }
  };

  /** Set the installation state. view = null (not installing) or { parts:Set, target, highlight:[ids] }. */
  world.setBuild = function setBuild(view) {
    const prevTarget = this.build?.target?.id;
    this.build = view;
    this._buildKey = this._buildKey ?? 'reg';
    this.applyBuild();
    if ((view?.target?.id) !== prevTarget) this._makeGhost(view?.target || null);
    this.outline.selectedObjects = view?.highlight ? view.highlight.map((id) => (id === 'object:ppe' ? this.scene.getObjectByName('SAFE-01..03.ppe') : this.resolve(id))).filter(Boolean) : this.outline.selectedObjects;
  };

  world._makeGhost = function makeGhost(target) {
    if (this._ghost) {
      for (const g of this._ghost) { g.parent?.remove(g); }
      this.pickables = this.pickables.filter((p) => !p.userData.ghost);
      this._ghost = null;
    }
    if (!target || !target.ghost) return;
    const pick = `build:${target.id}`;
    const ghosts = [];
    const dress = (root) => {
      // drop name tags first (removing while traversing would skip/undefined siblings)
      const css = [];
      root.traverse((o) => { if (o.isCSS2DObject) css.push(o); });
      css.forEach((o) => { o.element?.remove(); o.removeFromParent(); });
      root.traverse((o) => {
        if (o.isMesh || o.isInstancedMesh) {
          o.material = this._ghostMat;
          o.castShadow = o.receiveShadow = false;
          o.userData = { pick, ghost: true };
          o.renderOrder = 6;
          this.pickables.push(o);
        }
      });
    };
    if (target.ghost === 'string') {
      // MC4 link between two modules on the back of the rack (tilt-pivot space)
      const [a, b] = target.string;
      this.rackTilt.updateMatrixWorld(true);
      const inv = this.rackTilt.matrixWorld.clone().invert();
      const pts = this._roofCablePath(`${a}+`, `${b}-`, 0).map((p) => p.applyMatrix4(inv));
      const path = fillet(pts, 0.035);
      const mid = path[Math.floor(path.length / 2)].clone();
      const g = new THREE.Group();
      g.add(new THREE.Mesh(sweepTube(path, 0.02, 10), this._ghostMat));
      const hit = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), this._ghostMat);
      hit.position.copy(mid);
      g.add(hit);
      this.rackTilt.add(g);
      dress(g);
      ghosts.push(g);
    } else {
      for (const key of target.parts) {
        for (const src of this._reg[key] || []) {
          if (isFlow(src)) continue;
          const wasVisible = src.visible;
          src.visible = true;
          const c = src.clone(true);
          src.visible = wasVisible;
          c.visible = true;
          src.parent.add(c);
          dress(c);
          ghosts.push(c);
        }
      }
    }
    // thin conductors make a hard tap target: mark the bonding points with glowing spheres too
    if (target.parts?.includes('earth')) {
      this.scene.updateMatrixWorld(true);
      for (const p of [this.rackAz.localToWorld(V(1.935, 0.42, 0)), target.parts.includes('acEarth') ? this.acLug : null].filter(Boolean)) {
        const hit = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), this._ghostMat);
        hit.position.copy(p);
        this.scene.add(hit);
        dress(hit);
        ghosts.push(hit);
      }
    }
    this._ghost = ghosts;
  };

  /** Installed parts glide down into place. */
  world.dropIn = function dropIn(keys) {
    if (this.reducedMotion) return;
    for (const key of keys) {
      for (const o of this._reg?.[key] || []) {
        if (isFlow(o)) continue;
        this._buildAnims.push({ o, y0: o.position.y, t: 0, dur: 0.6, lift: key.startsWith('mod:') ? 0.45 : 0.35 });
      }
    }
  };

  world.tickBuild = function tickBuild(dt) {
    if (this._ghost) this._ghostMat.opacity = 0.22 + 0.16 * (0.5 + 0.5 * Math.sin(this.time * 4));
    if (!this._buildAnims.length) return;
    for (const a of this._buildAnims) {
      a.t = Math.min(1, a.t + dt / a.dur);
      const k = 1 - (1 - a.t) ** 3;
      a.o.position.y = a.y0 + a.lift * (1 - k);
    }
    this._buildAnims = this._buildAnims.filter((a) => a.t < 1);
  };
}
