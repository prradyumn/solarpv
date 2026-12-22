// Places the GLB models (models-src/*.glb) into the procedural world.
// Procedural geometry stays as the offline-safe fallback and as invisible pick/anchor objects, so
// semantic pick ids (component:*, hazard:*), wiring terminals and shading are unchanged.
//
// Model map (index = top-level group in the file; units: swiftee-solar-pv-* in mm, string-inverter in m):
//   string-inverter #0 ............ ELE-01 inverter on the equipment board (live display on its Screen)
//   electrical-assets #0 junction box → ELE-07 string combiner on the rack · #2 terminal block, #3 panel
//     fuse holder (ELE-06), #6 DIN rail → inside the DC enclosure · #5 diode → inspection (bypass diodes)
//     #1 #4 #7 → bench parts tray
//   export-bench #0 multimeter, #1 clamp meter, #2 temperature probe → bench tools · #3 #4 #5 → parts tray
//   panels-and-mounts #0–#2 mini PV panels → bench · #3 PCB → tray · #4 screw, #5 bracket → inspection
//     hardware + rack feet (MNT)
//   additional-hardware #12 test leads → bench tools · #0 cable glands → DC enclosure
//     #10 washer, #11 wing nut, #5 glass fuse → inspection · rest → parts tray
//   Single-object models (metres, authored origin = bottom-centre-back, front faces +z):
//   junction-box → ELE-07 string combiner (replaces electrical-assets #0 there) · breaker-panel → ELE-04
//     AC distribution · electric-meter → ELE-08 (live display on the dial, Disc turns with AC power)
//   disconnect-switch → AC isolator on the stairwell wall · vented-safety-helmet, steel-toe-work-boots
//     → PPE shelf (SAFE-01..03) · din-rail-breakers, fuse-box, conduit-and-fittings → training room wall
import * as THREE from 'three';

const MM = 0.001;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Clone a top-level group, re-origin it to its bottom centre and scale it to metres. */
function prop(lib, file, idx, { scale = 1, unit = MM } = {}) {
  const src = lib[file]?.[idx];
  if (!src) return null;
  const item = src.clone(true);
  item.position.set(0, 0, 0);
  const wrap = new THREE.Group();
  wrap.add(item);
  wrap.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(item);
  if (bb.isEmpty()) return null;
  const c = bb.getCenter(new THREE.Vector3());
  item.position.set(-c.x, -bb.min.y, -c.z);
  wrap.scale.setScalar(unit * scale);
  wrap.userData.size = bb.getSize(new THREE.Vector3()).multiplyScalar(unit * scale);
  wrap.name = `glb:${file}#${idx}`;
  wrap.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    // GLTFExporter output carries full metalness; without an env map that renders near-black.
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) if (m && m.metalness > 0.6) m.metalness = 0.6;
  });
  return wrap;
}

/** Clone a single-object metre-unit model as authored (origin bottom-centre-back, front +z). */
function model(lib, file, { scale = 1 } = {}) {
  const src = lib[file]?.[0];
  if (!src) return null;
  const item = src.clone(true);
  const wrap = new THREE.Group();
  wrap.add(item);
  wrap.scale.setScalar(scale);
  wrap.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(item);
  wrap.userData.size = bb.getSize(new THREE.Vector3());
  wrap.name = `glb:${file}`;
  wrap.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) if (m && m.metalness > 0.6) m.metalness = 0.6;
  });
  return wrap;
}

/** Meshes of obj whose material has the given name. */
function byMaterial(obj, name) {
  const out = [];
  obj.traverse((o) => { if (o.isMesh && o.material?.name === name) out.push(o); });
  return out;
}

/** Bounding box of obj in the local space of `space`. */
function localBox(obj, space) {
  space.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
  const bb = new THREE.Box3();
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    bb.union(o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
  });
  return bb;
}

/** Hide the procedural children of a group (they stay as anchors), except `keep`. */
function hideProcedural(group, keep = []) {
  for (const c of group.children) if (!keep.includes(c)) c.visible = false;
}

/** Give every mesh of obj the pick/hazard identity of its procedural counterpart. */
function adopt(world, obj, ud) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    Object.assign(o.userData, ud);
    if (ud.pick || ud.hazard) world.pickables.push(o);
  });
}

function place(parent, obj, pos, rot = [0, 0, 0]) {
  if (!obj) return null;
  obj.position.copy(pos);
  obj.rotation.set(...rot);
  parent.add(obj);
  return obj;
}

/** Shelf packer: lay items left→right in rows inside a w × d tray (local x/z, centred). */
function packTray(parent, items, w, d, y, gap = 0.025) {
  let x = -w / 2, z = -d / 2, rowD = 0;
  for (const it of items) {
    if (!it) continue;
    const s = it.userData.size;
    if (x + s.x > w / 2 && x > -w / 2) { x = -w / 2; z += rowD + gap; rowD = 0; }
    if (z + s.z > d / 2) break; // tray full
    it.position.set(x + s.x / 2, y, z + s.z / 2);
    parent.add(it);
    x += s.x + gap;
    rowD = Math.max(rowD, s.z);
  }
}

/** @returns {number} number of model instances placed */
export function dressWorld(world, lib) {
  let n = 0;
  const count = (o) => { if (o) n++; return o; };

  // ------------------------------------------------------------------ ELE-01 inverter
  const inv = world.resolve('component:inverter');
  const invModel = prop(lib, 'string-inverter', 0, { unit: 1 });
  if (inv && invModel) {
    const screenMesh = [];
    const ledMesh = [];
    invModel.traverse((o) => {
      if (!o.isMesh) return;
      if (o.material?.name === 'Screen') screenMesh.push(o);
      if (o.material?.name === 'LED_Green') ledMesh.push(o);
    });
    invModel.updateMatrixWorld(true);
    // procedural body: board front at eq z 0.025 → inv local −0.105; bottom at world y 1.0
    const back = -invModel.userData.size.z / 2;
    const off = V(0, 1.0 - 1.4, -0.105 - back);
    const procedural = inv.children.slice();
    place(inv, invModel, off);
    for (const c of procedural) {
      if (c.material?.map === world.invDisplay.tex) {
        // live display over the model's screen
        if (screenMesh[0]) {
          const bb = new THREE.Box3().setFromObject(screenMesh[0]);
          const sz = bb.getSize(new THREE.Vector3());
          const ct = bb.getCenter(new THREE.Vector3());
          c.geometry.dispose();
          c.geometry = new THREE.PlaneGeometry(sz.x * 0.94, sz.y * 0.9);
          c.position.set(ct.x + off.x, ct.y + off.y, bb.max.z + off.z + 0.002);
        }
      } else if (c === world.invLed) {
        if (ledMesh[0]) { ledMesh[0].material = world.invLed.material; c.visible = false; }
        else {
          const bb = new THREE.Box3().setFromObject(invModel);
          c.position.set(0.2, bb.min.y + 0.12 + off.y, bb.max.z + off.z);
        }
      } else c.visible = false;
    }
    // the model's loose cable stubs are replaced by glands + conduit drops into the trunking (routes)
    for (const m of byMaterial(invModel, 'Cable')) m.visible = false;
    const body = new THREE.Box3();
    invModel.updateMatrixWorld(true);
    invModel.traverse((o) => { if (o.isMesh && o.visible && o.material?.name !== 'Cable') body.union(localBox(o, world.equip)); });
    if (!body.isEmpty()) {
      const w = body.max.x - body.min.x;
      world.setBoardPorts({ invDC: { x: body.min.x + w * 0.22, y: body.min.y }, invAC: { x: body.max.x - w * 0.22, y: body.min.y } });
    }
    adopt(world, invModel, { pick: 'component:inverter' });
    count(invModel);
  }

  // ------------------------------------------------------------------ DC enclosure interior (ELE-02/06)
  const dc = world.dcDoor?.parent;
  if (dc) {
    const ud = { pick: 'component:protection', hazard: 'cabinet' };
    const wall = Math.PI / 2; // lies on the back plate: model "up" → +z
    const items = [];
    items.push(place(dc, prop(lib, 'electrical-assets', 6), V(-0.06, -0.24, 0.1), [wall, 0, 0]));
    for (let i = 0; i < 3; i++) items.push(place(dc, prop(lib, 'electrical-assets', 2), V(-0.12 + i * 0.052, -0.24, 0.109), [wall, 0, 0]));
    const fuse = prop(lib, 'electrical-assets', 3, { scale: 1.5 });
    if (fuse) {
      place(dc, fuse, V(-0.12, 0.12, 0.1), [wall, 0, 0]);
      const old = dc.getObjectByName('ELE-06.fuseHolder');
      if (old) old.visible = false;
      items.push(fuse);
    }
    for (const x of [-0.18, 0, 0.18]) items.push(place(dc, prop(lib, 'additional-hardware', 0, { scale: 1.3 }), V(x, -0.35, 0), [Math.PI, 0, 0]));
    for (const it of items) if (it) { adopt(world, it, ud); count(it); }
  }

  // ------------------------------------------------------------------ ELE-07 combiner (junction box)
  const comb = world.combiner;
  const jbNew = model(lib, 'junction-box');
  if (comb && jbNew) {
    // the model ships with loose cable loops on its sides: real glands + dressed cables replace them
    for (const m of [...byMaterial(jbNew, 'Cable_Grey'), ...byMaterial(jbNew, 'Cable_Black')]) m.visible = false;
    const body = new THREE.Box3();
    jbNew.updateMatrixWorld(true);
    jbNew.traverse((o) => { if (o.isMesh && o.visible) body.union(localBox(o, jbNew)); });
    const bsz = body.getSize(new THREE.Vector3());
    const s = 0.3 / bsz.x;
    jbNew.scale.multiplyScalar(s);
    jbNew.userData.size.copy(bsz).multiplyScalar(s);
    place(comb, jbNew, V(0, -jbNew.userData.size.y / 2, -0.08));
    comb.material.visible = false;
    world.mountCombiner({ h: jbNew.userData.size.y, back: -0.08, depth: jbNew.userData.size.z });
    adopt(world, jbNew, { pick: 'component:combiner' });
    count(jbNew);
  }
  const jb = jbNew ? null : prop(lib, 'electrical-assets', 0);
  if (comb && jb) {
    const s = 0.36 / jb.userData.size.x;
    jb.scale.multiplyScalar(s);
    jb.userData.size.multiplyScalar(s);
    place(comb, jb, V(0, 0, -0.08), [Math.PI / 2, 0, 0]);
    comb.material.visible = false; // stays as the pick box and terminal parent
    world.mountCombiner({ h: jb.userData.size.z, back: -0.08 - jb.userData.size.y / 2, depth: jb.userData.size.y });
    adopt(world, jb, { pick: 'component:combiner' });
    count(jb);
  }

  // ------------------------------------------------------------------ Training bench (table top y 0.96)
  const bench = world.bench;
  if (bench) {
    const top = 0.96;
    const tools = new THREE.Group();
    tools.name = 'TOOL.instruments';
    bench.add(tools);
    count(place(tools, prop(lib, 'export-bench', 0, { scale: 1.4 }), V(1.4, top, 1.05), [0, -0.25, 0]));
    count(place(tools, prop(lib, 'export-bench', 1, { scale: 1.4 }), V(1.75, top, 1.0), [0, 0.15, 0]));
    count(place(tools, prop(lib, 'export-bench', 2, { scale: 1.4 }), V(2.02, top, 1.12), [0, 0.4, 0]));
    count(place(tools, prop(lib, 'additional-hardware', 12, { scale: 1.4 }), V(1.55, top, 0.55), [0, 0.2, 0]));
    world._addLabel(tools, 'prop.tools', V(1.6, top + 0.3, 1.0), 'lbl lbl-small', null, 9);

    // mini PV panels (demonstration kit) leaning on low stands, left-back of the table
    const minis = new THREE.Group();
    minis.name = 'PV.miniPanels';
    bench.add(minis);
    const tilt = 28 * Math.PI / 180;
    [[1, -1.83, 0.3], [0, -1.38, 0.5], [2, 1.85, 0.2]].forEach(([i, x, z]) => {
      const p = prop(lib, 'panels-and-mounts', i);
      if (!p) return;
      const lift = (p.userData.size.z / 2) * Math.sin(tilt);
      count(place(minis, p, V(x, top + lift, z), [tilt, 0, 0]));
    });
    world._addLabel(minis, 'prop.minipanels', V(-1.6, top + 0.45, 0.4), 'lbl lbl-small', null, 9);

    // parts tray, left-front of the table
    const tray = new THREE.Group();
    tray.name = 'TOOL.partsTray';
    tray.position.set(-1.62, top, 1.02);
    bench.add(tray);
    const trayBox = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.02, 0.6), new THREE.MeshStandardMaterial({ color: '#3a4048', roughness: 0.8 }));
    trayBox.position.y = 0.01;
    trayBox.receiveShadow = true;
    tray.add(trayBox);
    const ps = 1.6;
    const parts = [
      ['electrical-assets', 1], ['export-bench', 5], ['additional-hardware', 9], ['additional-hardware', 1],
      ['additional-hardware', 2], ['panels-and-mounts', 3], ['export-bench', 3], ['export-bench', 4],
      ['additional-hardware', 7], ['additional-hardware', 8], ['additional-hardware', 3], ['additional-hardware', 4],
      ['electrical-assets', 4], ['electrical-assets', 2], ['electrical-assets', 3], ['electrical-assets', 7],
      ['additional-hardware', 5], ['electrical-assets', 5], ['additional-hardware', 11], ['additional-hardware', 10],
      ['panels-and-mounts', 4],
    ].map(([f, i]) => prop(lib, f, i, { scale: ps }));
    packTray(tray, parts, 0.94, 0.54, 0.02);
    parts.forEach((p) => { if (p?.parent) n++; });
    world._addLabel(tray, 'prop.parts', V(0, 0.3, 0), 'lbl lbl-small', null, 9);
  }

  // (the inspection stand carries only the module: loose sample parts read as debris at that scale)

  // ------------------------------------------------------------------ ELE-04 AC distribution (breaker panel)
  const acdb = world.breaker?.parent;
  const bp = model(lib, 'breaker-panel');
  if (acdb && bp) {
    hideProcedural(acdb);
    place(acdb, bp, V(0, -0.31, 0.025 - acdb.position.z));
    const door = bp.getObjectByName('Door');
    if (door) door.visible = false;
    const bb = localBox(bp, world.equip);
    if (door) door.visible = true;
    const w = bb.max.x - bb.min.x, cx = (bb.min.x + bb.max.x) / 2;
    world.setBoardPorts({ acIn: { x: cx - w * 0.22, y: bb.min.y }, acOut: { x: cx + w * 0.22, y: bb.min.y } });
    adopt(world, bp, { pick: 'component:acdist' });
    count(bp);
  }

  // ------------------------------------------------------------------ ELE-08 energy meter
  const meterG = world.resolve('component:meter');
  const em = model(lib, 'electric-meter');
  if (meterG && em) {
    const display = meterG.children.find((c) => c.material?.map === world.meterDisplay.tex);
    hideProcedural(meterG, [display]);
    place(meterG, em, V(0, -0.4, 0.025 - meterG.position.z));
    const dial = byMaterial(em, 'Dial_White');
    if (display && dial.length) {
      const bb = localBox(dial[0], meterG);
      const w = (bb.max.x - bb.min.x) * 0.86;
      display.geometry.dispose();
      display.geometry = new THREE.PlaneGeometry(w, w / 2);
      display.position.set((bb.min.x + bb.max.x) / 2, bb.max.y - w / 4 - 0.012, bb.max.z + 0.003);
    }
    world.meterDisc = em.getObjectByName('Disc') || null;
    const mb = localBox(em, world.equip);
    world.setBoardPorts({ mIn: { x: (mb.min.x + mb.max.x) / 2, y: mb.min.y } });
    adopt(world, em, { pick: 'component:meter' });
    count(em);
  }

  // ------------------------------------------------------------------ AC isolator on the stairwell east wall
  const ds = model(lib, 'disconnect-switch');
  if (ds) {
    const iso = new THREE.Group();
    iso.name = 'ELE.acIsolator';
    world.scene.add(iso);
    place(iso, ds, V(-5, 1.0, -3.42), [0, Math.PI / 2, 0]);
    adopt(world, ds, { pick: 'component:acdist' });
    world._addLabel(iso, 'prop.isolator', V(-4.9, 1.8, -3.42), 'lbl lbl-small', null, 9);
    count(ds);
  }

  // ------------------------------------------------------------------ PPE shelf (SAFE-01..03)
  const ppe = world.scene.getObjectByName('SAFE-01..03.ppe');
  if (ppe) {
    const [, helmetOld, , , bootL, bootR] = ppe.children;
    const helmet = place(ppe, model(lib, 'vented-safety-helmet'), V(-0.25, 0.825, 0), [0, 0.5, 0]);
    if (helmet && helmetOld) { helmetOld.visible = false; helmetOld.userData.replaced = true; adopt(world, helmet, { pick: 'object:ppe' }); count(helmet); }
    const boots = place(ppe, model(lib, 'steel-toe-work-boots'), V(0.1, 0, 0.12), [0, -0.3, 0]);
    if (boots) { for (const b of [bootL, bootR]) if (b) { b.visible = false; b.userData.replaced = true; } adopt(world, boots, { pick: 'object:ppe' }); count(boots); }
  }

  // ------------------------------------------------------------------ Training room back wall (z 3.1, floor y −7)
  const roomWall = new THREE.Group();
  roomWall.name = 'ENV-11.wallBoards';
  world.scene.add(roomWall);
  count(place(roomWall, model(lib, 'fuse-box'), V(3.0, -5.75, 3.1)));
  count(place(roomWall, model(lib, 'conduit-and-fittings'), V(8.1, -6.1, 3.12)));
  const din = place(roomWall, model(lib, 'din-rail-breakers'), V(9.3, -5.6, 3.1));
  if (din) { count(din); world._addLabel(roomWall, 'prop.dinboard', V(9.3, -5.05, 3.3), 'lbl lbl-small', null, 8); }

  world.modelsLoaded = n;
  return n;
}
