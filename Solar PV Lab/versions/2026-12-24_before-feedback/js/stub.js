// Stand-in rooftop + hero module, built in code with EXACTLY the node names / pivots / UV contract of contracts/scene-manifest.md,
// so the app works the same before (or without) A3's site.glb / module_hero.glb.  ?stub=1 forces it.
import * as THREE from 'three';
import { planeXZ, planeXY, cylinder, tubeY, disc, box, tube, noiseTexture } from './geo.js';

const M = (o) => new THREE.MeshStandardMaterial({ roughness: .85, metalness: 0, ...o });
export const MOD = { w: 1.134, l: 2.278, t: .035, gap: .02 };

function mesh(name, g, mat, par, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(g, mat); m.name = name; m.position.set(x, y, z); par && par.add(m); return m; }
function group(name, par, x = 0, y = 0, z = 0) { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); par && par.add(g); return g; }

// one module, origin at its centre, glass up +Y, long side along Z (top edge toward -Z)
export function buildModule(id, mats) {
  const g = group('array.' + id);
  const { w, l, t } = MOD, fw = .03;
  mesh('array.' + id + '.backsheet', box(w - .01, t * .3, l - .01), mats.backsheet, g, 0, t * .2, 0).castShadow = true;
  const cells = mesh('array.' + id + '.cells', planeXZ(w - 2 * fw - .006, l - 2 * fw - .006), mats.cells, g, 0, t * .5 + .001, 0);
  cells.receiveShadow = true;
  const fr = group('array.' + id + '.frame', g);
  const add = (gg, x, z) => { const m = mesh('', gg, mats.frame, fr, x, t / 2, z); m.castShadow = true; };
  add(box(w, t, fw), 0, -(l - fw) / 2); add(box(w, t, fw), 0, (l - fw) / 2);
  add(box(fw, t, l - 2 * fw), -(w - fw) / 2, 0); add(box(fw, t, l - 2 * fw), (w - fw) / 2, 0);
  return g;
}

export function buildSite(mats) {
  const root = group('site_root');
  const conTex = noiseTexture(256, 150, 26, 3, 1400); conTex.repeat.set(8, 6); conTex.colorSpace = THREE.SRGBColorSpace;
  const concrete = M({ color: 0xc4bdb1, map: conTex, roughness: .95 });
  const wall = M({ color: 0xdcd5c8, roughness: .92 }), membrane = M({ color: 0x9a978f, roughness: .93, map: conTex });
  const dark = M({ color: 0x2b2e33, roughness: .6 }), grey = M({ color: 0xc8ccd0, roughness: .55, metalness: .1 });
  const steel = M({ color: 0x8d949b, metalness: .75, roughness: .45 });
  // roof: slab + parapet
  const roof = group('site.roof', root);
  const slab = mesh('slab', box(18, .3, 14), concrete, roof, 0, -.15, 0); slab.receiveShadow = true;
  mesh('membrane', planeXZ(17.5, 13.5), membrane, roof, 0, .004, 0).receiveShadow = true;
  const par = (w, d, x, z) => { const m = mesh('parapet', box(w, 1, d), wall, roof, x, .5, z); m.castShadow = m.receiveShadow = true; mesh('coping', box(w + .06, .05, d + .06), grey, roof, x, 1.025, z).castShadow = true; };
  par(18, .23, 0, -7 + .115); par(18, .23, 0, 7 - .115); par(.23, 13.54, -9 + .115, 0); par(.23, 13.54, 9 - .115, 0);
  for (const [x, z] of [[-8.6, 6.6], [8.6, 6.6], [-8.6, -6.6]]) mesh('drain', disc(.08, 16), dark, roof, x, .008, z);
  // stair room (NW): the inverter / DCDB hang on its south wall (z = -3.0)
  const stair = group('site.stair', root, -6.5, 0, -4.5);
  const sb = mesh('block', box(3, 2.6, 3), wall, stair, 0, 1.3, 0); sb.castShadow = sb.receiveShadow = true;
  mesh('slab', box(3.3, .12, 3.3), grey, stair, 0, 2.66, 0).castShadow = true;
  mesh('door', box(.05, 2.05, .9), M({ color: 0x56616b, metalness: .5, roughness: .5 }), stair, 1.52, 1.03, .3);
  // water tank (NE) on a steel stand: black ribbed plastic tank (~1000 L)
  const tank = group('site.tank', root, 6, 0, -4.5);
  for (const [x, z] of [[-.6, -.6], [.6, -.6], [-.6, .6], [.6, .6]]) mesh('leg', box(.06, 2, .06), steel, tank, x, 1, z).castShadow = true;
  for (const y of [.6, 1.4]) { mesh('brace', box(1.26, .04, .04), steel, tank, 0, y, -.6).castShadow = true; mesh('brace', box(1.26, .04, .04), steel, tank, 0, y, .6).castShadow = true; }
  mesh('platform', box(1.45, .08, 1.45), steel, tank, 0, 2.02, 0).castShadow = true;
  const tm = M({ color: 0x1a1b1d, roughness: .5 });
  const body = mesh('tank', tubeY(.66, 1.35, 40), tm, tank, 0, 2.06, 0); body.castShadow = body.receiveShadow = true;
  for (let k = 1; k < 5; k++) mesh('rib', tubeY(.675, .05, 40), tm, tank, 0, 2.06 + k * .27, 0).castShadow = true;
  mesh('top', cylinder(.25, .66, .3, 40), tm, tank, 0, 3.41, 0).castShadow = true;
  mesh('lid', cylinder(.22, .22, .06, 24), tm, tank, 0, 3.71, 0).castShadow = true;
  // array: base (azimuth) -> table (tilt, origin on the front-bottom edge) -> 8 modules
  const base = group('array.base', root, 0, .45, 0);
  const table = group('array.table', base, 0, 0, 1.0);
  const n = 8, pitch = MOD.w + MOD.gap;
  for (let i = 0; i < n; i++) {
    const id = 'M0' + (i + 1), m = buildModule(id, mats);
    m.position.set((i - (n - 1) / 2) * pitch, 0, -MOD.l / 2); table.add(m);
    mesh('bos.jbox.' + id, box(.16, .025, .12), mats.jbox, m, 0, -.015, -MOD.l * .32).castShadow = true;
  }
  const rail = M({ color: 0xb8bec4, metalness: .85, roughness: .38 });
  for (const zz of [-.45, -1.85]) mesh('rail', box(n * pitch + .2, .04, .04), rail, table, 0, -.03, zz).castShadow = true;
  // posts: on base; the app re-scales them to the tilt (userData.post = z of the rail they hold, in table space)
  const legs = group('array.legs', base);
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * (n * pitch / 4.3);
    for (const zz of [-.45, -1.85]) { const p = mesh('post', box(.05, 1, .05), rail, legs, x, 0, 0); p.userData.post = { z: zz }; p.castShadow = true; }
    mesh('foot', box(.3, .12, 2.6), concrete, legs, x, -.39, -.2).castShadow = true;
  }
  // balance of system on the stair-room south wall
  const wz = -3.0 + .001;
  const inv = group('bos.inverter', root, -7.25, 1.45, wz);
  mesh('body', box(.44, .56, .17), M({ color: 0xe8eaec, roughness: .42 }), inv, 0, 0, .09).castShadow = true;
  mesh('fins', box(.46, .5, .02), M({ color: 0x9aa0a6, metalness: .6, roughness: .5 }), inv, 0, 0, .006);
  mesh('bezel', box(.2, .13, .006), dark, inv, 0, .12, .178);
  const disp = mesh('bos.inverter.display', planeXY(.16, .09), new THREE.MeshBasicMaterial({ color: 0x111111 }), inv, 0, .12, .182);
  disp.renderOrder = 2;
  const dcdb = group('bos.dcdb', root, -6.3, 1.4, wz);
  mesh('body', box(.36, .42, .14), M({ color: 0xd6d9dd, roughness: .5 }), dcdb, 0, 0, .07).castShadow = true;
  mesh('window', box(.22, .08, .005), M({ color: 0x223344, roughness: .1 }), dcdb, 0, .06, .142);
  mesh('body', box(.3, .36, .12), M({ color: 0xd6d9dd, roughness: .5 }), group('bos.acdb', root, -5.6, 1.4, wz), 0, 0, .06).castShadow = true;
  mesh('body', box(.2, .3, .1), M({ color: 0xf0f0ee, roughness: .5 }), group('bos.meter', root, -8.1, 1.55, wz), 0, 0, .05).castShadow = true;
  const earth = group('bos.earth', root, -4.6, .02, -2.6);
  mesh('pit', cylinder(.16, .16, .04, 20), M({ color: 0x6b6f73, roughness: .7 }), earth, 0, 0, 0);
  mesh('strip', box(.03, .006, 1.2), M({ color: 0xb87333, metalness: .9, roughness: .4 }), earth, 0, .03, -.6);
  // cable tray from the array to the DCDB + string cables + MC4 pairs at the string ends
  const tray = group('bos.tray', root), trayM = M({ color: 0xa8adb2, metalness: .8, roughness: .45 });
  mesh('tray', box(.15, .06, 3.4), trayM, tray, -5.2, .06, -1.25).castShadow = true;
  mesh('tray2', box(1.1, .06, .15), trayM, tray, -5.75, .06, -2.95).castShadow = true;
  const cab = M({ color: 0x151515, roughness: .55 }), red = M({ color: 0x7a1a1a, roughness: .55 });
  mesh('c', tube([[-4.75, .45, .55], [-5.1, .14, .5], [-5.18, .1, -1.0], [-5.22, .1, -2.85], [-6.2, .3, -2.95], [-6.32, 1.18, -2.95]], .008), cab, group('bos.cable.S1', root));
  mesh('c', tube([[-4.75, .45, .8], [-5.25, .14, .75], [-5.26, .1, -1.0], [-5.28, .1, -2.88], [-6.25, .3, -2.93], [-6.26, 1.18, -2.93]], .008), red, group('bos.cable.S2', root));
  const mc4 = name => new THREE.MeshStandardMaterial({ color: 0x1e1f21, roughness: .42, name });
  const conn = (name, x, z) => {
    const g = group(name, root, x, .15, z), m = mc4(name);
    const a = mesh(name + '.f', cylinder(.012, .012, .07, 14), m, g, 0, 0, -.035); a.rotation.x = Math.PI / 2;
    const b = mesh(name + '.m', cylinder(.014, .014, .05, 14), m, g, 0, 0, .03); b.rotation.x = Math.PI / 2;
    mesh(name + '.nut', cylinder(.016, .016, .015, 6), m, g, 0, 0, .06).rotation.x = Math.PI / 2;
    return g;
  };
  conn('bos.mc4.S1.pos', -5.08, .42); conn('bos.mc4.S1.neg', -5.2, .42); conn('bos.mc4.S2.pos', -5.08, .68); conn('bos.mc4.S2.neg', -5.2, .68);
  // anchors (camera / label targets)
  const A = (n, x, y, z) => group('anchor.' + n, root, x, y, z);
  A('overview', 0, .8, -.5); A('array', 0, .9, -.1); A('inverter', -7.25, 1.5, -2.85); A('dcdb', -6.3, 1.4, -2.85); A('mc4', -5.14, .16, .55); A('tank', 6, 2.6, -4.5);
  return root;
}

// hero module for "Inside a module": same names as module_hero.glb, assembled, glass up +Y, long side along Z
export function buildHero(mats) {
  const root = group('hero_root'), { w, l } = MOD, fw = .035;
  const glassM = new THREE.MeshPhysicalMaterial({ color: 0xe6f2f2, roughness: .04, metalness: 0, transparent: true, opacity: .22, clearcoat: 1, clearcoatRoughness: .02, depthWrite: false });
  const evaM = new THREE.MeshStandardMaterial({ color: 0xf6f3ea, roughness: .55, transparent: true, opacity: .5, depthWrite: false });
  mesh('hero.glass', box(w - .012, .0032, l - .012), glassM, root, 0, .031, 0).renderOrder = 3;
  mesh('hero.eva_front', box(w - .014, .0008, l - .014), evaM, root, 0, .0285, 0).renderOrder = 2;
  mesh('hero.cells', planeXZ(w - 2 * fw, l - 2 * fw), mats.cells, root, 0, .027, 0);
  mesh('hero.eva_back', box(w - .014, .0008, l - .014), evaM, root, 0, .025, 0).renderOrder = 2;
  mesh('hero.backsheet', box(w - .012, .0016, l - .012), mats.backsheet, root, 0, .023, 0);
  const fr = group('hero.frame', root);
  mesh('', box(w, .035, fw), mats.frame, fr, 0, .0175, -(l - fw) / 2); mesh('', box(w, .035, fw), mats.frame, fr, 0, .0175, (l - fw) / 2);
  mesh('', box(fw, .035, l - 2 * fw), mats.frame, fr, -(w - fw) / 2, .0175, 0); mesh('', box(fw, .035, l - 2 * fw), mats.frame, fr, (w - fw) / 2, .0175, 0);
  const jz = -l * .38;
  mesh('hero.jbox', box(.18, .022, .13), mats.jbox, root, 0, .01, jz);
  mesh('hero.jbox.lid', box(.18, .006, .13), mats.jbox, root, 0, -.004, jz);
  const dM = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: .4 });
  for (let k = 1; k <= 3; k++) mesh('hero.diode.' + k, box(.03, .01, .04), dM, root, (k - 2) * .05, .012, jz);
  const cab = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: .55 });
  mesh('hero.cable.pos', tube([[.06, .005, jz - .06], [.12, -.005, jz - .3], [.2, -.005, jz - .5]], .0035), cab, root);
  mesh('hero.cable.neg', tube([[-.06, .005, jz - .06], [-.12, -.005, jz - .3], [-.2, -.005, jz - .5]], .0035), cab, root);
  const mc = new THREE.MeshStandardMaterial({ color: 0x202124, roughness: .35 });
  mesh('hero.mc4.pos', cylinder(.009, .009, .07, 14), mc, root, .2, -.005, jz - .5).rotation.x = Math.PI / 2;
  mesh('hero.mc4.neg', cylinder(.011, .011, .07, 14), mc, root, -.2, -.005, jz - .57).rotation.x = Math.PI / 2;
  return root;
}
export function standardMats(cellMap) {
  return {
    cells: new THREE.MeshPhysicalMaterial({ map: cellMap, roughness: .3, metalness: 0, clearcoat: 1, clearcoatRoughness: .05, color: 0xffffff }),
    frame: new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 1, roughness: .35 }),
    backsheet: new THREE.MeshStandardMaterial({ color: 0xf2f2f0, roughness: .7 }),
    jbox: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: .5 }),
  };
}
