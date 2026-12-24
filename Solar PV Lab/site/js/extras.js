// 3D additions for the reference lesson flow (s00–s14), built in code on top of the rooftop model:
//   · picking: a tap on the 3D view -> an id ('component:inverter', 'module:M3', 'cell:M6:87', 'hazard:edge', 'build:mod:M2', 'term:bench:A+', …)
//   · PPE crate, five safety hazards with markers, lightning arrester (LA) + its earth pit, an open-cabinet door for the ACDB
//   · guided installation: real parts hidden until installed, the next part glows as a ghost in place, installed parts drop in
//   · site B (the open south part of the roof), training bench with two modules, terminals + virtual cables (bench and roof)
//   · highlight of any part, energy-flow dots along the route array -> DCDB -> inverter -> ACDB -> building -> meter
// No textures are downloaded: every addition is simple geometry with physically based materials, lit by the same sun and sky.
import * as THREE from 'three';
import * as sc from './scene.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .6, metalness: 0, ...o });
const box = (w, h, d, m) => { const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); g.castShadow = g.receiveShadow = true; return g; };
const cyl = (r1, r2, h, m, seg = 20) => { const g = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), m); g.castShadow = g.receiveShadow = true; return g; };
const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };

export const X = { root: null, groups: {}, hazards: {}, markers: {}, ghosts: [], hidden: new Map(), hi: [], terms: { bench: {}, roof: {} }, cables: { bench: null, roof: null },
  flow: null, site: 'A', pickFn: null, door: null, t0: performance.now() };

// ---- picking ---------------------------------------------------------------------------------------------------------------------
// GLB nodes -> lesson ids (the reference's component names)
const TAGS = [
  ['bos.inverter', 'component:inverter'], ['bos.dcdb', 'component:protection'], ['bos.acdb', 'component:acdist'], ['bos.meter', 'component:meter'],
  ['bos.junction', 'component:combiner'], ['bos.earth', 'component:earthing'], ['bos.tray', 'component:dccable'], ['bos.cable.S1', 'component:dccable'],
  ['bos.cable.S2', 'component:dccable'], ['bos.cable.S1.array', 'component:dccable'], ['bos.cable.S2.array', 'component:dccable'], ['bos.conduits', 'component:dccable'],
  ['bos.cable.S1.drop', 'component:dccable'], ['bos.cable.S2.drop', 'component:dccable'],
  ['array.rails', 'component:mounting'], ['array.legs', 'component:mounting'], ['site.tank', 'object:tank'], ['site.stair', 'object:stair'],
];
function tagNodes() {
  TAGS.forEach(([n, id]) => { const o = sc.node(n); if (o) o.userData.pickId = id; });
  for (let i = 1; i <= 8; i++) { const o = sc.node('array.M0' + i); if (o) o.userData.pickId = 'module:M' + i; }
}
const ray = new THREE.Raycaster();
export function pickAt(cx, cy) {
  const r = sc.rayFrom(cx, cy); ray.set(r.origin, r.direction); ray.far = 400; ray.camera = sc.camera;   // sprites (hazard markers) need the camera
  const hits = ray.intersectObjects(sc.scene.children, true);
  // the glowing install target wins over anything in front of it (a thin cable behind a module is still easy to tap)
  for (const h of hits) { let o = h.object; while (o && !(o.userData.pickId && o.userData.ghost)) o = o.parent; if (o) return { id: o.userData.pickId, point: h.point }; }
  for (const h of hits) {
    let o = h.object, vis = true;
    for (let p = o; p; p = p.parent) if (p.visible === false) { vis = false; break; }
    if (!vis) continue;
    if (o.userData.noPick) continue;
    while (o && !o.userData.pickId) o = o.parent;
    if (!o) { if (h.object.isSprite || /surround|neighbours|roof/.test(nameChain(h.object))) continue; continue; }
    let id = o.userData.pickId;
    if (id.startsWith('module:')) {                                   // which cell
      const pm = sc.pickModule(cx, cy);
      if (pm) { const col = Math.min(5, Math.floor(pm.u * 6)), row = Math.min(23, Math.floor(pm.v * 24)); return { id, cell: 'cell:M' + (pm.m + 1) + ':' + (row * 6 + col), m: pm.m, point: h.point }; }
    }
    return { id, point: h.point };
  }
  return null;
}
const nameChain = o => { let s = ''; for (let p = o; p; p = p.parent) s += p.name + '/'; return s; };
export function onPick(fn) { X.pickFn = fn; }
function wirePicking() {
  const c = sc.renderer.domElement; let down = null;
  c.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  c.addEventListener('pointerup', e => {
    if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), long = performance.now() - down.t > 700; down = null;
    if (moved > 7 || long || !X.pickFn) return;
    const p = pickAt(e.clientX, e.clientY); if (p) X.pickFn(p);
  });
  c.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || down) return;
    const p = X.pickFn ? pickAt(e.clientX, e.clientY) : null;
    c.style.cursor = p && !/^object:stair/.test(p.id) ? 'pointer' : '';
  });
}

// ---- materials ---------------------------------------------------------------------------------------------------------------------
const M = {};
function mats() {
  Object.assign(M, {
    wood: mat(0x8a6a45, { roughness: .8 }), helmet: mat(0xf1f1ea, { roughness: .35 }), glove: mat(0xe0682a, { roughness: .75 }),
    boot: mat(0x5a3a22, { roughness: .7 }), sole: mat(0x1b1b1b, { roughness: .9 }), steel: mat(0x9aa3ab, { metalness: .8, roughness: .35 }),
    galv: mat(0xb8bec4, { metalness: .65, roughness: .45 }), copper: mat(0xc8743c, { metalness: .9, roughness: .3 }), cable: mat(0x151515, { roughness: .55 }),
    red: mat(0xc8302c, { roughness: .5 }), black: mat(0x1d1f22, { roughness: .5 }), grey: mat(0x7d8288, { roughness: .6 }), concrete: mat(0x9b968c, { roughness: .9 }),
    hose: mat(0x2f8a44, { roughness: .6 }), cabinet: mat(0xd9d9d2, { roughness: .45, metalness: .2 }), table: mat(0x6d5a44, { roughness: .75 }),
    alu: mat(0xc9ced3, { metalness: .85, roughness: .3 }), yellow: mat(0xe7b416, { roughness: .5 }), ladder: mat(0xaab1b8, { metalness: .7, roughness: .4 }),
    ghost: new THREE.MeshBasicMaterial({ color: 0x22e4ff, transparent: true, opacity: .34, depthWrite: false, toneMapped: false }),
    ghostEdge: new THREE.LineBasicMaterial({ color: 0x8ff3ff, transparent: true, opacity: .9, toneMapped: false }),
    ghostX: new THREE.MeshBasicMaterial({ color: 0x22e4ff, transparent: true, opacity: .34, depthWrite: false, depthTest: false, toneMapped: false }),
  });
}

// ---- props --------------------------------------------------------------------------------------------------------------------------
export const PPE = ['helmet', 'gloves', 'shoes', 'harness'];
function ppeCrate() {                                                 // a crate with four separate items: each one is tapped (worn) on its own
  const g = new THREE.Group(); g.name = 'x.ppe'; X.ppe = {};
  g.add(at(box(1.5, .42, .62, M.wood), 0, .21, 0));
  const item = (id, o) => { o.userData.pickId = 'ppe:' + id; const hit = new THREE.Mesh(new THREE.BoxGeometry(.4, .4, .5), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = .1; o.add(hit); X.ppe[id] = o; g.add(o); };
  const h = new THREE.Group();                                       // helmet: dome + brim + ridge
  const dome = new THREE.Mesh(new THREE.SphereGeometry(.17, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), M.yellow); dome.castShadow = true;
  const brim = cyl(.215, .215, .014, M.yellow, 32); brim.scale.z = .88; h.add(dome, brim, at(box(.035, .03, .3, M.yellow), 0, .16, 0)); at(h, -.52, .43, 0); item('helmet', h);
  const gv = new THREE.Group();                                      // insulating gloves: palm + fingers + cuff
  [-.09, .09].forEach((x, i) => {
    const gl = new THREE.Group(); gl.add(at(box(.12, .035, .15, M.glove), 0, 0, 0));
    for (let f = 0; f < 4; f++) gl.add(at(box(.024, .03, .1, M.glove), -.045 + f * .03, 0, -.12));
    gl.add(at(box(.14, .045, .13, M.glove), 0, 0, .13)); gl.rotation.y = i ? -.18 : .18; at(gl, x, 0, 0); gv.add(gl);
  }); at(gv, -.14, .445, .02); item('gloves', gv);
  const sh = new THREE.Group();                                      // safety shoes
  [-.085, .085].forEach(x => { const s = new THREE.Group(); s.add(at(box(.12, .04, .31, M.sole), 0, .02, 0), at(box(.11, .09, .29, M.boot), 0, .085, 0), at(box(.1, .13, .12, M.boot), 0, .19, -.08), at(box(.112, .05, .07, M.steel), 0, .07, .12)); at(s, x, 0, 0); sh.add(s); });
  at(sh, .23, .42, 0); item('shoes', sh);
  const hn = new THREE.Group(), strap = mat(0xff5a1f, { roughness: .7 });     // full-body harness: shoulder + leg loops, waist belt, D-ring
  const loop = (r, x, y, sx, sy) => { const t = new THREE.Mesh(new THREE.TorusGeometry(r, .016, 8, 32), strap); t.scale.set(sx, sy, 1); t.castShadow = true; at(t, x, y, 0); hn.add(t); };
  loop(.12, -.065, .42, .65, 1.15); loop(.12, .065, .42, .65, 1.15); loop(.1, -.07, .12, .72, 1); loop(.1, .07, .12, .72, 1);
  hn.add(at(box(.3, .05, .035, strap), 0, .25, 0), at(box(.07, .06, .045, M.steel), 0, .25, .01)); const ring = new THREE.Mesh(new THREE.TorusGeometry(.03, .008, 8, 20), M.steel); at(ring, 0, .43, .03); hn.add(ring);
  hn.rotation.x = -.12; at(hn, .57, .41, 0); item('harness', hn);
  g.userData.pickId = 'object:ppe';
  return g;
}
export function setPpe(worn) { for (const k in X.ppe || {}) X.ppe[k].visible = !worn.includes(k); sc.wake(); }
// earthing that can be seen: green-yellow bonding between the frames, a green-yellow down lead to the DC earth pit (copper electrode,
// clamp, sign), and the AC earth from the inverter and ACDB to its own pit
function stripeTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 8; const k = c.getContext('2d');
  k.fillStyle = '#1f9d3a'; k.fillRect(0, 0, 64, 8); k.fillStyle = '#ffd21f'; k.fillRect(0, 0, 26, 8);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function earthTube(pts, r = .016) {
  const c = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', .08), t = stripeTex(); t.repeat.set(Math.max(1, Math.round(c.getLength() / .14)), 1);
  const m = new THREE.Mesh(new THREE.TubeGeometry(c, Math.max(12, Math.round(c.getLength() * 24)), r, 8), new THREE.MeshStandardMaterial({ map: t, roughness: .5 })); m.castShadow = true; return m;
}
export function textPlate(text, { w = 128, h = 64, bg = '#0c7a33', fg = '#fff', px = 40 } = {}) {
  const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2; const k = c.getContext('2d'); k.scale(2, 2);
  k.fillStyle = bg; k.beginPath(); k.roundRect(1, 1, w - 2, h - 2, 10); k.fill(); k.lineWidth = 3; k.strokeStyle = fg; k.stroke();
  k.fillStyle = fg; k.font = `700 ${px}px Poppins, sans-serif`; k.textAlign = 'center'; k.textBaseline = 'middle'; const tw = k.measureText(text).width; if (tw > w - 16) k.font = `700 ${Math.floor(px * (w - 16) / tw)}px Poppins, sans-serif`; k.fillText(text, w / 2, h / 2 + px * .06);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function earthPit(label) {
  const g = new THREE.Group();
  [[0, -.24, .56, .08], [0, .24, .56, .08], [-.24, 0, .08, .4], [.24, 0, .08, .4]].forEach(([x, z, w, d]) => g.add(at(box(w, .1, d, M.concrete), x, .05, z)));
  g.add(at(box(.4, .01, .4, M.black), 0, .012, 0), at(cyl(.02, .02, .22, M.copper), 0, .11, 0), at(box(.075, .035, .05, M.copper), 0, .16, 0));
  const lid = at(box(.5, .035, .5, M.grey), .44, .15, -.12); lid.rotation.z = -.42; g.add(lid);
  const post = at(cyl(.012, .012, .52, M.steel), -.3, .26, -.3), sign = new THREE.Mesh(new THREE.PlaneGeometry(.38, .17), new THREE.MeshBasicMaterial({ map: textPlate(label, { w: 144, h: 64, px: 30 }), side: THREE.DoubleSide, toneMapped: false }));
  at(sign, -.3, .56, -.29); g.add(post, sign); return g;
}
export const EARTH_AT = { dc: [-5.35, 0, 1.75], ac: [-3.45, 0, -4.35] };
function earthing() {
  const g = new THREE.Group(); g.name = 'x.earth';
  const [px, , pz] = EARTH_AT.dc; const pit = at(earthPit('DC EARTH'), px, 0, pz); g.add(pit);
  const array = new THREE.Group(); X.earthLead = array; g.add(array);       // follows the array: hidden while the array is turned or moved
  array.add(earthTube([V(-4.6, .43, 1.17), V(-4.66, .3, 1.2), V(-4.7, .05, 1.3), V(-5.0, .03, 1.62), V(px + .2, .11, pz), V(px + .02, .17, pz)], .02));
  for (let i = 0; i < 7; i++) { const x = -4.61 + 1.154 * (i + 1) - .01; array.add(earthTube([V(x - .13, .455, 1.155), V(x - .07, .385, 1.185), V(x + .07, .385, 1.185), V(x + .13, .455, 1.155)], .012)); }
  const [ax, , az] = EARTH_AT.ac, apit = at(earthPit('AC EARTH'), ax, 0, az); apit.children[apit.children.length - 1].rotation.y = Math.PI / 2; g.add(apit);
  g.add(earthTube([V(-4.17, 1.2, -3.28), V(-4.13, .9, -3.3), V(-4.13, .1, -3.36), V(-3.9, .03, -3.8), V(ax - .2, .11, az + .05), V(ax, .17, az)], .016));
  g.add(earthTube([V(-5.36, 1.12, -2.43), V(-5.3, .96, -2.42), V(-4.3, .93, -2.42), V(-4.14, .9, -2.5), V(-4.13, .86, -3.24)], .013));
  g.userData.pickId = 'component:earthing'; return g;
}
// handheld tester (multimeter, earth tester, megger) with a live display and two probe leads
function tester() {
  const g = new THREE.Group(); g.name = 'x.tester'; const cv = document.createElement('canvas'); cv.width = 256; cv.height = 160;
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; const body = new THREE.Group();
  body.add(at(box(.17, .27, .045, M.yellow), 0, 0, 0), at(box(.15, .25, .05, M.black), 0, 0, 0)); const scr = new THREE.Mesh(new THREE.PlaneGeometry(.135, .084), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false }));
  at(scr, 0, .065, .0265); const dial = cyl(.035, .035, .012, M.grey, 24); dial.rotation.x = Math.PI / 2; at(dial, 0, -.05, .03); body.add(scr, dial); g.add(body);
  X.tester = { g, body, cv, tx, leads: new THREE.Group() }; g.add(X.tester.leads); return g;
}
export function showTester(o) {                                        // { at, az, a, b, text, unit, ok } or null
  const T = X.tester; if (!T) return; T.g.visible = !!o; T.leads.clear(); if (!o) { sc.wake(); return; }
  T.body.position.set(...o.at); T.body.rotation.set(0, o.az * Math.PI / 180, 0); T.body.scale.setScalar(o.k || 1);
  const from = V(0, -.13 * (o.k || 1), 0).applyEuler(T.body.rotation).add(T.body.position);
  [[o.a, M.red], [o.b, M.black]].forEach(([p, m]) => { const q = V(...p), mid = from.clone().lerp(q, .5); mid.y -= .05; T.leads.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([from, mid, q]), 24, .006, 6), m)); const tip = new THREE.Mesh(new THREE.SphereGeometry(.014, 10, 8), m); tip.position.copy(q); T.leads.add(tip); });
  const k = T.cv.getContext('2d'); k.fillStyle = o.ok ? '#c9f7c0' : '#d5dccb'; k.fillRect(0, 0, 256, 160); k.fillStyle = '#10201a'; k.textAlign = 'center'; k.textBaseline = 'middle';
  k.font = '700 74px Poppins, monospace'; k.fillText(o.text, 128, 68); k.font = '600 34px Poppins, monospace'; k.fillText(o.unit, 128, 128); T.tx.needsUpdate = true; sc.wake();
}
// the arrow over the thing to tap: always on top, always the same size on screen, bouncing
function arrowSprite() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.lineJoin = 'round';
  x.beginPath(); x.moveTo(64, 122); x.lineTo(20, 70); x.lineTo(46, 70); x.lineTo(46, 8); x.lineTo(82, 8); x.lineTo(82, 70); x.lineTo(108, 70); x.closePath();
  x.fillStyle = '#ffb81c'; x.fill(); x.lineWidth = 8; x.strokeStyle = '#fff'; x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true, toneMapped: false, sizeAttenuation: false })); s.center.set(.5, 0); s.scale.set(.056, .056, 1); s.renderOrder = 30; s.userData.noPick = true; s.visible = false; return s;
}
export function pointAt(fn) { X.pointFn = fn || null; if (X.arrow) X.arrow.visible = !!fn; sc.wake(); }
function lightningArrester() {
  const g = new THREE.Group(); g.name = 'x.la';
  g.add(at(box(.3, .06, .3, M.galv), 0, .03, 0));
  g.add(at(cyl(.025, .03, 3.2, M.galv), 0, 1.6, 0));
  const tip = new THREE.Group(); tip.add(at(cyl(.004, .02, .35, M.copper), 0, .17, 0));
  for (let k = 0; k < 4; k++) { const sp = at(cyl(.003, .008, .22, M.copper), 0, .1, 0); sp.rotation.z = .5; const w = new THREE.Group(); w.add(sp); w.rotation.y = k * Math.PI / 2; tip.add(w); }
  at(tip, 0, 3.2, 0); g.add(tip);
  const down = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(.05, 3.0, 0), V(.06, .2, 0), V(.12, .02, -.25), V(.5, .02, -.85)]), 40, .008, 6), M.copper); g.add(down);
  const pit = new THREE.Group(); pit.add(at(box(.36, .04, .36, M.concrete), 0, .02, 0), at(box(.2, .012, .2, M.black), 0, .045, 0));
  at(pit, .55, 0, -.95); pit.userData.pickId = 'component:earthing'; g.add(pit);
  g.userData.pickId = 'component:la';
  return g;
}
function ladder() {
  const g = new THREE.Group(), L = 3.3, w = .45;
  [-w / 2, w / 2].forEach(x => g.add(at(box(.04, L, .06, M.ladder), x, L / 2, 0)));
  for (let k = 1; k < 11; k++) g.add(at(cyl(.015, .015, w, M.ladder, 8), 0, k * .3, 0).rotateZ(Math.PI / 2));
  g.rotation.x = -.26; return g;
}
function damagedCable() {
  const g = new THREE.Group();
  const pts = [V(-1.2, .03, 0), V(-.5, .03, .12), V(0, .035, 0), V(.5, .03, -.1), V(1.1, .03, .05)];
  const c = new THREE.CatmullRomCurve3(pts);
  const tube = new THREE.Mesh(new THREE.TubeGeometry(c, 60, .034, 8), M.red); tube.castShadow = true; g.add(tube);
  const bare = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(-.13, .042, .02), V(0, .045, 0), V(.14, .042, -.02)]), 12, .03, 8), M.copper); g.add(bare);
  for (let k = 0; k < 7; k++) { const s = at(cyl(.004, .004, .13, M.copper, 5), (k - 3) * .03, .1, 0); s.rotation.z = (k - 3) * .25; s.rotation.x = .4; g.add(s); }
  return g;
}
function walkwayClutter() {
  const g = new THREE.Group();
  for (let k = 0; k < 5; k++) { const t = new THREE.Mesh(new THREE.TorusGeometry(.28 - k * .01, .022, 8, 40), M.hose); t.rotation.x = Math.PI / 2; at(t, 0, .025 + k * .04, 0); t.castShadow = true; g.add(t); }
  const tail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(.28, .03, 0), V(.8, .025, .3), V(1.3, .025, .1)]), 20, .022, 8), M.hose); g.add(tail);
  const tb = new THREE.Group(); tb.add(at(box(.45, .2, .22, M.red), 0, .1, 0), at(box(.3, .03, .03, M.black), 0, .23, 0)); at(tb, -.6, 0, .35); tb.rotation.y = .5; g.add(tb);
  return g;
}
function cabinetDoor() {                                             // the ACDB with its door swung open (s02)
  const acdb = sc.node('bos.acdb'); if (!acdb) return null;
  const b = new THREE.Box3().setFromObject(acdb), hinge = new THREE.Group();
  const w = b.max.z - b.min.z, h = b.max.y - b.min.y;
  const door = box(.012, h * .96, w * .96, M.cabinet); at(door, 0, 0, w * .48); hinge.add(door);
  hinge.position.set(b.max.x + .008, (b.min.y + b.max.y) / 2, b.min.z + w * .02); hinge.rotation.y = -1.9;
  const live = box(.004, h * .5, w * .5, mat(0xb3261e, { emissive: 0x8a1410 })); at(live, b.max.x + .002, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
  const g = new THREE.Group(); g.add(hinge, live); g.name = 'x.door'; g.userData.pickId = 'hazard:cabinet';
  return g;
}

// hazard marker: a red ring + "!" disc that floats above the hazard, pulses until found (green tick after)
function markerTex(found) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = found ? 'rgba(34,197,94,.95)' : 'rgba(225,45,45,.95)'; x.beginPath(); x.arc(64, 64, 54, 0, 7); x.fill();
  x.lineWidth = 8; x.strokeStyle = '#fff'; x.beginPath(); x.arc(64, 64, 54, 0, 7); x.stroke();
  x.fillStyle = '#fff'; x.font = '800 78px Poppins, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(found ? '✓' : '!', 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const TEX = {}, MK = .03;                                            // markers keep one size on screen, near or far
function marker(id, pos) {
  TEX.no = TEX.no || markerTex(false); TEX.ok = TEX.ok || markerTex(true);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.no, depthTest: false, transparent: true, toneMapped: false, sizeAttenuation: false }));
  s.scale.set(MK, MK, 1); s.position.copy(pos); s.renderOrder = 10; s.userData.pickId = 'hazard:' + id; s.userData.base = pos.clone();
  return s;
}

// ---- build / init ----------------------------------------------------------------------------------------------------------------
export function init() {
  mats(); tagNodes();
  const root = X.root = new THREE.Group(); root.name = 'extras'; sc.scene.add(root);
  const add = (name, o, vis = false) => { o.visible = vis; X.groups[name] = o; root.add(o); return o; };
  // PPE near the stair-room door (the way onto the roof)
  add('ppe', at(ppeCrate(), -7.35, 0, -1.05), false);
  // lightning arrester on the south-east corner, above everything on the roof, with its own earth pit
  const la = add('la', at(lightningArrester(), 8.25, .93, 6.25), true); la.rotation.y = Math.PI;
  add('earthing', earthing(), true); add('tester', tester(), false);
  X.arrow = arrowSprite(); root.add(X.arrow); X.root = root;
  // hazards (s02)
  const hz = add('hazards', new THREE.Group(), false);
  const lad = at(ladder(), -5.4, 0, -1.75); hz.add(lad); lad.userData.pickId = 'hazard:edge';
  const edgeTape = new THREE.Group();                                  // the stair-room roof: no guard rail, a warning stripe at the edge
  for (let k = 0; k < 10; k++) edgeTape.add(at(box(.5, .012, .06, k % 2 ? M.yellow : M.black), -8.75 + k * .5, 2.91, -2.03));
  edgeTape.userData.pickId = 'hazard:edge'; hz.add(edgeTape);
  const cab = cabinetDoor(); if (cab) hz.add(cab);
  const dc = at(damagedCable(), 1.5, 0, 2.35); dc.userData.pickId = 'hazard:cable'; hz.add(dc);
  const ob = at(walkwayClutter(), -3.2, 0, 2.6); ob.userData.pickId = 'hazard:obstruction'; hz.add(ob);
  const mpos = { edge: V(-6.4, 3.45, -2.05), cabinet: V(-3.95, 1.95, -3.35), cable: V(1.5, .4, 2.35), panel: V(4.05, 1.55, 0), obstruction: V(-3.2, .75, 2.6) };
  for (const k in mpos) { const m = marker(k, mpos[k]); X.markers[k] = m; hz.add(m); }
  // training bench (s08): a table on the open south-west roof, two modules lying on it, a terminal board and a meter
  add('bench', makeBench(), false);
  // roof terminals (s09): + / − on every module's junction box, IN + / IN − at the AJB
  makeRoofTerminals();
  // energy-flow dots (s01 / s12)
  X.flow = makeFlow(); root.add(X.flow.group);
  wirePicking();
  sc.onFrame.fns.add(tick);
}
function tick() {
  const T = (performance.now() - X.t0) / 1000;
  let busy = false;
  if (X.groups.hazards && X.groups.hazards.visible) { for (const k in X.markers) { const m = X.markers[k]; if (!m.userData.found) { const s = MK * (1 + .12 * Math.sin(T * 4)); m.scale.set(s, s, 1); } m.position.y = m.userData.base.y + .05 * Math.sin(T * 2 + k.length); } busy = true; }
  if (X.ghosts.length) { M.ghost.opacity = M.ghostX.opacity = .3 + .3 * (.5 + .5 * Math.sin(T * 3.4)); busy = true; }
  if (X.hi.length) { const e = .16 + .12 * Math.sin(T * 4); X.hi.forEach(h => { if (h.c.emissive) h.c.emissiveIntensity = e; }); if (X.hiBox) X.hiBox.material.opacity = .6 + .4 * Math.sin(T * 4); busy = true; }
  if (X.drop) { const k = Math.min(1, (performance.now() - X.drop.t) / 650), e = 1 - Math.pow(1 - k, 3); X.drop.list.forEach(d => { d.o.position.y = d.y0 + (1 - e) * .7; }); if (k >= 1) X.drop = null; busy = true; }
  if (X.flow.on) { X.flow.step(T); busy = true; }
  if (X.arrow && X.pointFn) { const p = X.pointFn(); if (p) { X.arrow.visible = true; X.arrow.position.copy(p); X.arrow.center.y = -.12 - .22 * Math.abs(Math.sin(T * 3)); } else X.arrow.visible = false; busy = true; }
  if (X.earthLead) { const b = sc.node('array.base'); X.earthLead.visible = X.site === 'A' && (!b || Math.abs(b.rotation.y) < .01); }
  if (X.root) X.root.visible = sc.S.mode !== 'hero';                         // the module on its stage: no rooftop props around it
  if (busy) sc.wake(120);
}

// ---- show / hide / highlight -------------------------------------------------------------------------------------------------------
export function show(name, on) { const g = X.groups[name]; if (g) g.visible = !!on; sc.wake(); }
export function hazardFound(id, on = true) { const m = X.markers[id]; if (!m) return; m.userData.found = on; m.material.map = on ? TEX.ok : TEX.no; m.scale.set(MK * .85, MK * .85, 1); m.material.needsUpdate = true; sc.wake(); }
export function resetHazards() { for (const k in X.markers) hazardFound(k, false); }
// emissive pulse on the meshes of the given lesson ids (or node names)
// The part keeps its own material (labels, screen, texture stay readable): a light cyan tint + a glowing outline round small parts.
const TINT = new THREE.Color(0x0dd3ef);
export function highlight(ids = []) {
  X.hi.forEach(({ o, m, c }) => { if (o.material === c) o.material = m; else if (o.userData.mat0 === c) o.userData.mat0 = m; c.dispose(); }); X.hi = [];
  if (X.hiBox) { X.hiBox.removeFromParent(); X.hiBox.geometry.dispose(); X.hiBox.material.dispose(); X.hiBox = null; }
  if (!ids.length) { sc.wake(); return; }
  const objs = ids.flatMap(id => objectsOf(id)), b = new THREE.Box3();
  objs.forEach(o => { b.union(new THREE.Box3().setFromObject(o)); o.traverse(m => {
    if (!m.isMesh || !m.visible || m.userData.noHi || Array.isArray(m.material) || !m.material.emissive || (m.material.userData && m.material.userData.ov)) return;
    const c = m.material.clone(); c.onBeforeCompile = m.material.onBeforeCompile; c.customProgramCacheKey = m.material.customProgramCacheKey;
    c.color.lerp(TINT, .3); c.emissive.copy(TINT); c.emissiveMap = null; c.emissiveIntensity = .18; X.hi.push({ o: m, m: m.material, c }); m.material = c; }); });
  if (!b.isEmpty() && b.getSize(new THREE.Vector3()).length() < 3.2) {
    b.expandByScalar(.03); const s = b.getSize(new THREE.Vector3()); X.hiBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(s.x, s.y, s.z)), new THREE.LineBasicMaterial({ color: 0x22e4ff, transparent: true, depthTest: false, toneMapped: false }));
    b.getCenter(X.hiBox.position); X.hiBox.renderOrder = 20; X.hiBox.userData.noPick = true; X.root.add(X.hiBox);
  }
  sc.wake();
}
// world objects of a lesson id
export function objectsOf(id) {
  const out = [];
  if (id.startsWith('module:')) { const o = sc.node('array.M0' + id.slice(8)); if (o) out.push(o); return out; }
  if (id.startsWith('hazard:')) { X.groups.hazards && X.groups.hazards.traverse(o => { if (o.userData.pickId === id && !o.isSprite) out.push(o); }); return out; }
  if (id === 'conn:S2') return ['bos.mc4.S2.pos'].map(n => sc.node(n)).filter(Boolean);
  if (id === 'component:la') return X.groups.la ? [X.groups.la] : [];
  if (id === 'component:earthing' && X.groups.earthing) out.push(X.groups.earthing);
  if (id === 'object:ppe') return X.groups.ppe ? [X.groups.ppe] : [];
  TAGS.forEach(([n, tid]) => { if (tid === id) { const o = sc.node(n); if (o) out.push(o); } });
  if (id === 'component:module') for (let i = 1; i <= 8; i++) { const o = sc.node('array.M0' + i); if (o) out.push(o); }
  if (id === 'component:earthing' && X.groups.la) X.groups.la.traverse(o => { if (o.userData.pickId === 'component:earthing') out.push(o); });
  return out;
}
export function boxOf(id) { const b = new THREE.Box3(); objectsOf(id).forEach(o => b.union(new THREE.Box3().setFromObject(o))); if (id.startsWith('hazard:') && X.markers[id.slice(7)]) b.expandByPoint(X.markers[id.slice(7)].position); return b; }

// ---- site B: the array table moves 3.4 m south onto the open roof, away from the tank's morning shadow -------------------------------
export function setSite(s) {
  X.site = s; const base = sc.node('array.base'); if (!base) return;
  if (base.userData.z0 == null) base.userData.z0 = base.position.z;
  base.position.z = base.userData.z0 + (s === 'B' ? 3.4 : 0);
  ['bos.cable.S1.drop', 'bos.cable.S2.drop', 'bos.junction'].forEach(n => { const o = sc.node(n); if (o) { if (o.userData.z0 == null) o.userData.z0 = o.position.z; } });
  base.updateMatrixWorld(true); sc.wake();
}

// ---- guided installation: hidden parts, ghost target, drop-in ---------------------------------------------------------------------
export const PART_NODES = {
  ballast: ['array.legs'], structure: ['array.rails'], earth: ['bos.earth', 'x.earth'], la: ['x.la'],
  'str:0': ['bos.cable.S1.array', 'bos.mc4.S1.pos', 'bos.mc4.S1.neg'], 'str:1': ['bos.cable.S2.array', 'bos.mc4.S2.pos', 'bos.mc4.S2.neg'],
  ajb: ['bos.junction', 'bos.cable.S1.drop', 'bos.cable.S2.drop'], dcdb: ['bos.dcdb', 'bos.tray', 'bos.cable.S1', 'bos.cable.S2'],
  inverter: ['bos.inverter'], acdb: ['bos.acdb', 'bos.conduits'], meter: ['bos.meter'],
};
for (let i = 1; i <= 8; i++) PART_NODES['mod:M' + i] = ['array.M0' + i];
const nodeOf = n => n === 'x.la' ? X.groups.la : n === 'x.earth' ? X.groups.earthing : sc.node(n);
const SEE_THROUGH = /^(earth|str:|ajb|dcdb|inverter|acdb|meter)/;       // small or tucked-away parts: their glow shows through whatever is in front
export const ALL_PARTS = Object.keys(PART_NODES);
// installed: Set of part keys; target: { id, parts: [...] } -> ghost of those parts, tappable as 'build:<id>'
export function setBuild(state) {
  clearGhosts();
  if (!state) { ALL_PARTS.forEach(p => PART_NODES[p].forEach(n => { const o = nodeOf(n); if (o) o.visible = true; })); if (X.groups.la) X.groups.la.visible = true; X.earthLead.parent.visible = true; sc.wake(); return; }
  ALL_PARTS.forEach(p => PART_NODES[p].forEach(n => { const o = nodeOf(n); if (o) o.visible = state.installed.has(p); }));
  const tg = state.target;
  if (tg && tg.parts) tg.parts.forEach(p => PART_NODES[p].forEach(n => { const o = nodeOf(n); if (o) ghostOf(o, 'build:' + tg.id, SEE_THROUGH.test(p)); }));
  sc.wake();
}
function ghostOf(o, pickId, through) {
  const g = o.clone(true); g.visible = true;
  g.traverse(m => { m.visible = true; if (m.isMesh) { m.material = through ? M.ghostX : M.ghost; m.renderOrder = 15; m.castShadow = false; m.receiveShadow = false; m.userData.noHi = true; } });
  g.userData.pickId = pickId; g.userData.ghost = true;
  if (pickId === 'build:earth') { X.ghosts.push(g); o.parent.add(g); return; }     // no hit box round the whole array: the pit and the leads are the tap target
  // a fat invisible hit box so a thin cable or a small box is easy to tap
  const b = new THREE.Box3().setFromObject(o); if (!b.isEmpty()) {
    const s = b.getSize(new THREE.Vector3()).max(V(.25, .25, .25)), c = b.getCenter(new THREE.Vector3());
    const hit = new THREE.Mesh(new THREE.BoxGeometry(s.x, s.y, s.z), new THREE.MeshBasicMaterial({ visible: false }));
    hit.userData.pickId = pickId; hit.position.copy(o.parent ? o.parent.worldToLocal(c.clone()) : c); hit.userData.ghost = true;
    o.parent.add(hit); X.ghosts.push(hit);
  }
  o.parent.add(g); X.ghosts.push(g);
}
function clearGhosts() { X.ghosts.forEach(g => g.removeFromParent()); X.ghosts = []; }
export function dropIn(parts) {
  const list = []; parts.forEach(p => (PART_NODES[p] || []).forEach(n => { const o = nodeOf(n); if (o) list.push({ o, y0: o.userData.y0 ?? (o.userData.y0 = o.position.y) }); }));
  if (list.length) X.drop = { t: performance.now(), list };
}

// ---- terminals + virtual cables --------------------------------------------------------------------------------------------------
function termMesh(label, pos, parent, ctx) {
  const plus = label.endsWith('+');
  const g = new THREE.Group(); g.position.copy(pos);
  const k = cyl(.03, .03, .05, plus ? M.red : M.black, 16); k.position.y = .025; g.add(k);
  const hit = new THREE.Mesh(new THREE.SphereGeometry(.09, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = .03; g.add(hit);
  const big = ctx === 'roof' ? .3 : .17, tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: textPlate(label.replace('IN', 'IN ').replace('-', '\u2212'), { w: 110, h: 56, px: 34, bg: plus ? '#b3261e' : '#15181d' }), transparent: true, depthTest: false, toneMapped: false }));
  tag.scale.set(big, big * .51, 1); tag.position.set(0, ctx === 'roof' ? .2 : .14, 0); tag.renderOrder = 12; g.add(tag);
  g.userData.pickId = 'term:' + ctx + ':' + label; parent.add(g); X.terms[ctx][label] = g; return g;
}
export function termWorld(ctx, label) { const g = X.terms[ctx][label]; return g ? g.getWorldPosition(new THREE.Vector3()).add(V(0, .05, 0)) : new THREE.Vector3(); }
export function setTermSelected(ctx, label) {
  for (const l in X.terms[ctx]) { const k = X.terms[ctx][l].children[0]; k.scale.setScalar(l === label ? 1.6 : 1); }
  sc.wake();
}
export function setCables(ctx, cables, show = true) {
  if (X.cables[ctx]) { X.cables[ctx].removeFromParent(); X.cables[ctx].traverse(o => o.geometry && o.geometry.dispose()); }
  const g = new THREE.Group(); X.cables[ctx] = g; X.root.add(g); g.visible = show;
  cables.forEach(([a, b], i) => {
    const p = termWorld(ctx, a), q = termWorld(ctx, b), mid = p.clone().lerp(q, .5); mid.y += Math.max(.06, p.distanceTo(q) * .18);
    const col = a.endsWith('-') && b.endsWith('-') ? M.black : M.red;
    const t = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(p, mid, q), 24, ctx === 'roof' ? .014 : .012, 6), a.endsWith('+') || b.endsWith('+') ? (a.endsWith('-') || b.endsWith('-') ? M.red : M.red) : col);
    t.userData.pickId = 'cable:' + ctx + ':' + i; t.castShadow = true; g.add(t);
    // a wide invisible sleeve (not over the terminals) makes one single cable easy to tap
    const mk = f => new THREE.Vector3().lerpVectors(p, mid, f).lerp(new THREE.Vector3().lerpVectors(mid, q, f), f);
    const hit = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([.2, .35, .5, .65, .8].map(mk)), 16, ctx === 'roof' ? .06 : .04, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.userData.pickId = t.userData.pickId; g.add(hit);
  });
  sc.wake();
}
function makeBench() {
  const g = new THREE.Group(); g.name = 'x.bench'; at(g, -5.6, 0, 4.4);
  const top = box(2.9, .06, 2.7, M.table); at(top, 0, .78, 0); g.add(top);
  [[-1.35, -1.25], [1.35, -1.25], [-1.35, 1.25], [1.35, 1.25]].forEach(([x, z]) => g.add(at(box(.07, .78, .07, M.steel), x, .39, z)));
  // two modules: copies of the roof module (same look), lying on the table
  const src = sc.node('array.M01');
  ['A', 'B'].forEach((n, i) => {
    let m;
    if (src) { m = src.clone(true); m.traverse(o => { if (o.isMesh) o.userData.noHi = true; delete o.userData.pickId; }); m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); m.scale.copy(src.getWorldScale(new THREE.Vector3())); }
    else m = box(1.13, .035, 2.28, M.black);
    const holder = new THREE.Group(); holder.add(m);
    const bb = new THREE.Box3().setFromObject(m), c = bb.getCenter(new THREE.Vector3());
    m.position.sub(c); holder.position.set(i ? .63 : -.63, .81 + (bb.max.y - bb.min.y) / 2, -.05); holder.userData.pickId = 'bench:mod' + n;
    g.add(holder);
  });
  // terminal board along the front edge: A+ A− B+ B− | meter IN+ IN−
  const board = box(2.5, .04, .22, M.grey); at(board, 0, .83, 1.2); g.add(board);
  [['A+', -1.05], ['A-', -.8], ['B+', -.25], ['B-', 0]].forEach(([l, x]) => termMesh(l, V(x, .85, 1.2), g, 'bench'));
  const meter = new THREE.Group(); meter.add(at(box(.36, .08, .24, M.yellow), 0, .04, 0), at(box(.26, .01, .12, mat(0x2a3d2f, { emissive: 0x0a1a10 })), 0, .085, -.02)); at(meter, .85, .81, 1.05); g.add(meter);
  termMesh('IN+', V(.75, .85, 1.25), g, 'bench'); termMesh('IN-', V(1.0, .85, 1.25), g, 'bench');
  // short leads from each module's junction box to its terminals
  return g;
}
function makeRoofTerminals() {
  const g = new THREE.Group(); g.name = 'x.roofTerms'; X.root.add(g); X.roofTerms = g;
  for (let i = 1; i <= 8; i++) ['+', '-'].forEach(sg => termMesh('M' + i + sg, V(0, 0, 0), g, 'roof'));
  ['IN+', 'IN-'].forEach(l => termMesh(l, V(0, 0, 0), g, 'roof'));
  g.visible = false;
}
// + / − of each module on its lower (south) edge, IN + / IN − in front of the array's middle (the AJB input)
function placeRoofTerminals() {
  for (let i = 1; i <= 8; i++) {
    const b = sc.moduleBox([i - 1]); if (b.isEmpty()) continue;
    const y = b.min.y + .07, z = b.max.z - .03, w = b.max.x - b.min.x;
    X.terms.roof['M' + i + '+'].position.set(b.min.x + w * .3, y, z); X.terms.roof['M' + i + '-'].position.set(b.max.x - w * .3, y, z);
  }
  const a = sc.moduleBox([0, 1, 2, 3, 4, 5, 6, 7]); if (!a.isEmpty()) { const c = a.getCenter(new THREE.Vector3()); X.terms.roof['IN+'].position.set(c.x - .25, .05, a.max.z + .55); X.terms.roof['IN-'].position.set(c.x + .25, .05, a.max.z + .55); }
}
export function showRoofTerminals(on) { if (on) placeRoofTerminals(); if (X.roofTerms) X.roofTerms.visible = !!on; if (X.cables.roof) X.cables.roof.visible = !!on; sc.wake(); }

// ---- energy flow: bright dots running from the array to the grid --------------------------------------------------------------------
const ROUTE = [V(.05, .45, .6), V(.05, .15, 1.2), V(-.3, .08, .05), V(-6.5, .1, -.9), V(-6.5, 1.05, -2.45), V(-6.55, 1.4, -2.45), V(-5.55, 1.2, -2.42), V(-4.4, 1.0, -2.5), V(-4.2, 1.3, -3.35), V(-4.2, 1.55, -3.95), V(-4.2, .2, -4.3)];
export const ROUTE_AT = { array: 0, dc: 5, inverter: 6, ac: 8, building: 9, grid: 10 };
function makeFlow() {
  const group = new THREE.Group(); group.visible = false;
  const curve = new THREE.CatmullRomCurve3(ROUTE, false, 'catmullrom', .1);
  const dcM = new THREE.MeshBasicMaterial({ color: 0xffc23d, toneMapped: false }), acM = new THREE.MeshBasicMaterial({ color: 0x3de0ff, toneMapped: false });
  const N = 46, dots = []; for (let k = 0; k < N; k++) { const d = new THREE.Mesh(new THREE.SphereGeometry(.035, 10, 8), dcM); d.userData.noPick = true; group.add(d); dots.push(d); }
  const split = curve.getUtoTmapping(0, 0) || 0; void split;
  const lens = curve.getLengths(400), total = lens[lens.length - 1];
  const uOf = i => { const L = ROUTE.slice(0, i + 1).reduce((a, p, k) => k ? a + p.distanceTo(ROUTE[k - 1]) : 0, 0); const LT = ROUTE.reduce((a, p, k) => k ? a + p.distanceTo(ROUTE[k - 1]) : 0, 0); return L / LT; };
  const uInv = uOf(6);
  const f = { group, on: false, speed: 1, step(T) {
    dots.forEach((d, k) => { const u = ((k / N) + T * .045 * f.speed) % 1; d.position.copy(curve.getPointAt(u)); d.material = u > uInv ? acM : dcM; d.visible = f.speed > 0.01; });
  } };
  void total;
  return f;
}
export function setFlow(on, speed = 1) { X.flow.on = !!on; X.flow.group.visible = !!on; X.flow.speed = speed; sc.wake(); }
export function routePoint(sec) { return ROUTE[ROUTE_AT[sec]].clone(); }

// the meshes a label belongs to, from its pick id (a build target: its ghost while it is still to be fitted, else the fitted part)
export function meshesFor(id) {
  if (!id) return [];
  if (id.startsWith('ppe:')) return [X.ppe[id.slice(4)]];
  if (id.startsWith('build:')) { const k = id.slice(6), g = []; sc.scene.traverse(o => { if (o.userData.ghost && o.userData.pickId === id) g.push(o); }); return g.length ? g : (PART_NODES[k] || []).map(nodeOf).filter(Boolean); }
  if (id === 'hazard:panel') return objectsOf('module:M8');
  return objectsOf(id);
}
