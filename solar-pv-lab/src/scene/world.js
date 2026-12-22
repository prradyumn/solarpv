// The single persistent 3D environment: rooftop site, training bench and inspection pedestal.
// Geometry here is procedural greybox/placeholder art that follows the brief's asset IDs and node
// naming so the 3D artist's GLB masters can replace it object by object.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Sky } from 'three/addons/objects/Sky.js';
import {
  BUILDING, PARAPET, STAIRWELL, EQUIP_BOARD, TANK, ADJ_BUILDING, RACK_SITES, RACK_PIVOT_HEIGHT, RACK_DECK, MODULE,
  ROOF_MODULE_IDS, BENCH_MODULE_IDS, BENCH, INSPECT, GROUND_Y, moduleOffsetX, cellLocal,
} from './layout.js';
import { createModule, CELL_BASE, substringTint, thermalColor } from './module.js';
import { initBuild } from './build3d.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { craftMats, Batch, run, fillet, sweepTube, stations, gland, tie, roofSupport, wallSaddle, roofClip, nut, earthPit, flowTexture as glowTexture } from './craft.js';
import { sunVector, substringOfCell } from '../sim/engine.js';

const deg = Math.PI / 180;
const INSPECT_PIVOT = 1.85; // height of the inspection module's centre above its plinth
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts });
}
function box(w, h, d, mat, x = 0, y = 0, z = 0, name) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  if (name) m.name = name;
  return m;
}
function boxFromBounds(b, mat, name) {
  return box(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ, mat, (b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2, name);
}
function tube(points, radius, mat, segs = 64) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.1);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, radius, 8), mat);
  m.castShadow = true;
  return m;
}
function canvasDisplay(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx: canvas.getContext('2d'), tex };
}
function label(text, cls = 'lbl') {
  const div = document.createElement('div');
  div.className = cls;
  div.textContent = text;
  const o = new CSS2DObject(div);
  o.center.set(0.5, 1.2);
  return o;
}
export class World {
  constructor(container) {
    this.container = container;
    this.listeners = { pick: [] };
    this.pickables = [];
    this.labels = {}; // key → CSS2DObject (text set via setLabelText)
    this.reducedMotion = false;
    this.clock = new THREE.Clock();
    this.time = 0;
    this.flowSpeed = { dc: 0, ac: 0 };
    this.fanSpeed = 0;
    this._camTween = null;
    this._lift = { target: 0, value: 0 };

    this._initRenderer();
    this._initEnvironment();
    this._initBuilding();
    this._initRoofProps();
    this._initRack();
    this._initEquipment();
    this._initRoutes();
    this._initHazards();
    this._initBench();
    this._initInspection();
    this._initCellSection();
    this._initWiring();
    this._initSunPath();
    initBuild(this);
    this._bindPointer();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.renderer.setAnimationLoop(() => this._frame());
  }

  // ---------------------------------------------------------------------------------- renderer
  _initRenderer() {
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.9;
    this.container.appendChild(r.domElement);
    r.domElement.setAttribute('aria-label', '3D solar rooftop simulation');
    r.domElement.setAttribute('role', 'img');
    this.renderer = r;

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.domElement.className = 'label-layer';
    this.container.appendChild(this.labelRenderer.domElement);

    this.scene = new THREE.Scene();
    // Image-based lighting: a soft studio environment so metal, glass and plastics get real reflections
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.32;
    pmrem.dispose();
    this.camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 600); // near 0.1: less depth fighting
    this.camera.position.set(30, 22, 40);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = 88 * deg;
    this.controls.minDistance = 0.3;
    this.controls.zoomToCursor = true; // wheel / pinch zooms toward whatever is under the pointer
    this.controls.screenSpacePanning = true;
    this.controls.zoomSpeed = 2.4; // trackpads send many tiny deltas: keep scroll/pinch zoom responsive
    this.controls.maxDistance = 90;
    this.controls.target.set(0, 0, 0);

    // Post-processing renders into its own target, which skips the canvas antialiasing: give it 4× MSAA,
    // otherwise every edge shimmers while the camera moves.
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.outline = new OutlinePass(new THREE.Vector2(1, 1), this.scene, this.camera);
    this.outline.edgeStrength = 4;
    this.outline.edgeGlow = 0;
    this.outline.edgeThickness = 1.5;
    this.outline.visibleEdgeColor.set('#f2c052');
    this.outline.hiddenEdgeColor.set('#87a8bf');
    this.composer.addPass(this.outline);
    this.composer.addPass(new OutputPass());
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.labelRenderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.outline.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------------------------- environment
  _initEnvironment() {
    const s = this.scene;
    this.sky = new Sky();
    this.sky.scale.setScalar(450);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 6;
    u.rayleigh.value = 1.4;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.8;
    // Playbook look: no sky dome; a dark navy (or light) studio with fog and a grid floor (setTheme)

    this.hemi = new THREE.HemisphereLight('#dfe9f2', '#8a8576', 0.9);
    s.add(this.hemi);

    const sun = new THREE.DirectionalLight('#fff3dc', 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -16; sc.right = 16; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 120;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.045;
    s.add(sun, sun.target);
    this.sunLight = sun;

    // Bench lamp (isolated reference illumination)
    this.benchLight = new THREE.SpotLight('#fff8e8', 14, 12, 35 * deg, 0.5, 1.2);
    this.benchLight.position.set(BENCH.x, BENCH.y + 4.5, BENCH.z + 1.5);
    this.benchLight.target.position.set(BENCH.x, BENCH.y + 1.2, BENCH.z - 0.5);
    s.add(this.benchLight, this.benchLight.target);

    this.sunDisc = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 16), new THREE.MeshBasicMaterial({ color: '#fff1c4', fog: false }));
    s.add(this.sunDisc);

    // Studio floor (ENV-08 minimal context): one plane with a mipmapped grid texture — a single surface,
    // so nothing can z-fight, and mipmaps/anisotropy stop the distant lines from shimmering (moiré)
    this._gridCanvas = document.createElement('canvas');
    this._gridCanvas.width = this._gridCanvas.height = 256;
    this._gridTex = new THREE.CanvasTexture(this._gridCanvas);
    this._gridTex.wrapS = this._gridTex.wrapT = THREE.RepeatWrapping;
    this._gridTex.repeat.set(100, 100); // 4 m cells on a 400 m floor
    this._gridTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this._gridTex.colorSpace = THREE.SRGBColorSpace;
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: this._gridTex, roughness: 1 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = GROUND_Y;
    this.floor.receiveShadow = true;
    s.add(this.floor);
    this.setTheme(document.documentElement.dataset.theme !== 'light');
    // Clouds (weather)
    this.clouds = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({ color: '#f4f6f8', transparent: true, opacity: 0, roughness: 1, depthWrite: false });
    this.cloudMat = cloudMat;
    const cloudSpots = [[-14, 26, 6], [4, 28, -10], [18, 25, 4], [-4, 27, 18], [26, 30, -18], [-24, 29, -14]];
    for (const [x, y, z] of cloudSpots) {
      const g = new THREE.Group();
      for (let i = 0; i < 5; i++) {
        const p = new THREE.Mesh(new THREE.SphereGeometry(2 + (i % 3), 14, 10), cloudMat);
        p.position.set(i * 2.2 - 4.4, Math.sin(i) * 0.6, (i % 2) * 1.4);
        p.scale.y = 0.55;
        g.add(p);
      }
      g.position.set(x, y, z);
      this.clouds.add(g);
    }
    s.add(this.clouds);
  }

  // ---------------------------------------------------------------------------------- building
  _initBuilding() {
    const s = this.scene;
    const wall = std('#f1f4f8', { roughness: 0.55 }); // modern white render
    const B = BUILDING;
    const H = B.height;
    const bld = new THREE.Group();
    bld.name = 'ENV-01.itiBuilding';
    // main block behind the training room
    bld.add(box(20, H - 0.15, 10, wall, 0, GROUND_Y + (H - 0.15) / 2, -2)); // top tucked under the roof slab (no z-fighting)
    // front-left block
    bld.add(box(12, H - 0.15, 4, wall, -4, GROUND_Y + (H - 0.15) / 2, 5));
    // upper floor slab above the training room (room is the cutaway at x 2..10, z 3..7, lower floor)
    bld.add(box(8, 3.35, 4, wall, 6, -1.825, 5));
    // room side wall (east)
    bld.add(box(0.25, 3.5, 4, wall, 9.875, GROUND_Y + 1.75, 5));
    // windows (decor) on the front-left block
    const winMat = new THREE.MeshPhysicalMaterial({ color: '#28466b', roughness: 0.08, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 });
    // continuous glazing bands with slim mullions (modern facade)
    const mull = std('#3a4656', { metalness: 0.5, roughness: 0.4 });
    for (const y of [-2.1, -5.1]) {
      bld.add(box(11.2, 1.3, 0.05, winMat, -4, y, 7.03));
      for (let i = 0; i <= 8; i++) bld.add(box(0.05, 1.3, 0.08, mull, -9.6 + i * 1.4, y, 7.05));
    }
    bld.add(box(7.4, 1.3, 0.05, winMat, 6, -1.6, 7.03));
    for (let i = 0; i <= 5; i++) bld.add(box(0.05, 1.3, 0.08, mull, 2.3 + i * 1.48, -1.6, 7.05));
    // dark accent band at the roof line
    bld.add(box(20.1, 0.35, 14.1, std('#2f3b4c', { roughness: 0.5 }), 0, -0.35, 0));
    // ITI signboard: a mounted panel between the roof-line band (bottom −0.525) and the upper glazing (top −1.45)
    const sign = canvasDisplay(1024, 144);
    const sg = sign.ctx;
    const grad = sg.createLinearGradient(0, 0, 0, 144);
    grad.addColorStop(0, '#2f5a86'); grad.addColorStop(1, '#244a72');
    sg.fillStyle = grad; sg.fillRect(0, 0, 1024, 144);
    sg.fillStyle = '#ffffff'; sg.font = '600 64px Poppins, Inter, Arial'; sg.textAlign = 'center'; sg.textBaseline = 'middle';
    sg.fillText('ITI TRAINING CENTRE', 512, 76);
    sign.tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    sign.tex.needsUpdate = true;
    const signBoard = new THREE.Mesh(new RoundedBoxGeometry(6.1, 0.82, 0.08, 3, 0.02), std('#1f2a38', { metalness: 0.4, roughness: 0.45 }));
    signBoard.position.set(-4, -0.99, 7.09);
    signBoard.castShadow = true;
    bld.add(signBoard);
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.94, 0.7), new THREE.MeshBasicMaterial({ map: sign.tex, toneMapped: false }));
    signMesh.position.set(-4, -0.99, 7.132);
    bld.add(signMesh);
    s.add(bld);

    // Rooftop surface (ENV-02)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(20, 0.12, 14), std('#c3cad3', { roughness: 0.9 }));
    roof.position.set(0, -0.06, 0);
    roof.receiveShadow = true;
    roof.name = 'ENV-02.rooftop';
    s.add(roof);

    // Parapet (ENV-03) with an unprotected gap on the east edge (edge hazard)
    const par = std('#e4e9ef', { roughness: 0.6 });
    const P = PARAPET;
    s.add(box(20, P.height, P.thickness, par, 0, P.height / 2, B.minZ + P.thickness / 2));
    s.add(box(20, P.height, P.thickness, par, 0, P.height / 2, B.maxZ - P.thickness / 2));
    s.add(box(P.thickness, P.height, 14, par, B.minX + P.thickness / 2, P.height / 2, 0));
    s.add(box(P.thickness, P.height, 5, par, B.maxX - P.thickness / 2, P.height / 2, -4.5));
    s.add(box(P.thickness, P.height, 5, par, B.maxX - P.thickness / 2, P.height / 2, 4.5));

    // Stairwell enclosure (ENV-04) with door
    const st = boxFromBounds({ minX: STAIRWELL.minX, maxX: STAIRWELL.maxX, minY: 0, maxY: STAIRWELL.height, minZ: STAIRWELL.minZ, maxZ: STAIRWELL.maxZ }, std('#eef1f5', { roughness: 0.6 }), 'ENV-04.stairwell');
    s.add(st);
    s.add(box(1.0, 2.1, 0.06, std('#3a4a5e', { roughness: 0.45, metalness: 0.3 }), -5.0 + 0.04, 1.05, -4.6).rotateY(Math.PI / 2)); // proud of the wall face

    // Training room interior (ENV-11) with LEDs (ENV-13) and fans (ENV-12)
    const room = new THREE.Group();
    room.name = 'ENV-11.trainingRoom';
    room.add(box(7.75, 0.05, 4, std('#9fa7a8'), 6, GROUND_Y + 0.025, 5)); // floor
    room.add(box(7.75, 3.5, 0.1, std('#f4f6f9'), 6, GROUND_Y + 1.75, 3.05)); // back wall
    // whiteboard & desks
    room.add(box(2.6, 1.1, 0.04, std('#fbfbf8', { roughness: 0.3 }), 6, GROUND_Y + 1.9, 3.12));
    for (let i = 0; i < 3; i++) {
      room.add(box(1.4, 0.06, 0.6, std('#a7896a'), 3.8 + i * 2.2, GROUND_Y + 0.75, 5.4));
      room.add(box(1.3, 0.7, 0.05, std('#7a6650'), 3.8 + i * 2.2, GROUND_Y + 0.38, 5.65));
    }
    this.leds = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.MeshStandardMaterial({ color: '#f5f5f0', emissive: '#fff4d6', emissiveIntensity: 0 });
      const l = box(1.2, 0.05, 0.2, m, 3.2 + i * 1.9, -3.55, 4.6);
      l.name = `ENV-13.led_${i + 1}`;
      room.add(l);
      this.leds.push(l);
    }
    this.roomLight = new THREE.PointLight('#fff1d0', 0, 9, 1.5);
    this.roomLight.position.set(6, -4.2, 5.2);
    room.add(this.roomLight);
    this.fans = [];
    for (let i = 0; i < 2; i++) {
      const fan = new THREE.Group();
      fan.add(box(0.04, 0.4, 0.04, std('#555'), 0, 0.2, 0));
      const blades = new THREE.Group();
      for (let b = 0; b < 3; b++) {
        const bl = box(0.7, 0.02, 0.12, std('#d9d9d4'), 0.38, 0, 0);
        const piv = new THREE.Group();
        piv.rotation.y = (b * 2 * Math.PI) / 3;
        piv.add(bl);
        blades.add(piv);
      }
      blades.add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 12), std('#c8c8c2')));
      fan.add(blades);
      fan.position.set(4.6 + i * 3, -4.0, 5.3);
      fan.name = `ENV-12.fan_${i + 1}`;
      room.add(fan);
      this.fans.push(blades);
    }
    // glazed front (cutaway glass)
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(7.75, 3.4), new THREE.MeshPhysicalMaterial({ color: '#cfe0ea', transparent: true, opacity: 0.12, roughness: 0.05 }));
    glass.position.set(6, GROUND_Y + 1.75, 7.0);
    room.add(glass);
    const roomHit = box(7.7, 3.4, 3.9, new THREE.MeshBasicMaterial({ visible: false }), 6, GROUND_Y + 1.75, 5);
    roomHit.castShadow = false;
    roomHit.userData.pick = 'route:building';
    room.add(roomHit);
    this.pickables.push(roomHit);
    s.add(room);
    this.labels.room = this._addLabel(room, 'route.building', V(6, GROUND_Y + 3.9, 7));
  }

  _initRoofProps() {
    const s = this.scene;
    // Water tank (ENV-05) on support (ENV-06)
    const tank = new THREE.Group();
    tank.name = 'ENV-05.waterTank';
    const tankMesh = new THREE.Mesh(new THREE.CylinderGeometry(TANK.radius, TANK.radius, TANK.height, 32), std('#2f3a44', { roughness: 0.6 }));
    tankMesh.position.y = TANK.supportHeight + TANK.height / 2;
    tankMesh.castShadow = true;
    tankMesh.userData.pick = 'object:tank';
    tank.add(tankMesh);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 16), std('#3b4752'));
    lid.position.y = TANK.supportHeight + TANK.height + 0.05;
    tank.add(lid);
    const steel = std('#7f8a92', { metalness: 0.6, roughness: 0.4 });
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      tank.add(box(0.08, TANK.supportHeight, 0.08, steel, sx * 0.55, TANK.supportHeight / 2, sz * 0.55));
    }
    tank.add(box(1.25, 0.06, 1.25, steel, 0, TANK.supportHeight - 0.03, 0));
    tank.position.set(TANK.x, 0, TANK.z);
    s.add(tank);
    this.tank = tank;
    this.pickables.push(tankMesh);
    this.labels.tank = this._addLabel(tank, 'obj.tank', V(0, TANK.supportHeight + TANK.height + 0.4, 0));

    // Electrical conduit (ENV-14) — shared with ELE-11
    this.conduitMat = std('#8f979c', { metalness: 0.3, roughness: 0.5 });
  }

  // ---------------------------------------------------------------------------------- rack & modules
  _initRack() {
    const s = this.scene;
    this.rackRoot = new THREE.Group(); // site position
    this.rackRoot.name = 'rack.root';
    this.rackAz = new THREE.Group(); // MNT-08 orientation pivot (azimuth)
    this.rackAz.name = 'rack.azimuthPivot';
    this.rackTilt = new THREE.Group(); // tilt pivot (MNT-03 hinges)
    this.rackTilt.name = 'rack.tiltPivot';
    this.rackRoot.add(this.rackAz);
    this.rackAz.add(this.rackTilt);
    s.add(this.rackRoot);

    const CM = craftMats();
    const D = RACK_DECK;
    this.rackTilt.position.y = RACK_PIVOT_HEIGHT - D; // hinge axis under the purlins
    const P = RACK_PIVOT_HEIGHT - D;
    // MNT-07 ballast, MNT-01 legs, MNT-03 hinges: 3 children per foot (roles: ballast / leg / hinge)
    const mount = new THREE.Group();
    mount.name = 'MNT.mountingStructure';
    const BH = 0.15; // precast ballast block height
    for (const x of [-1.9, 0, 1.9]) {
      const ballast = new THREE.Mesh(new RoundedBoxGeometry(0.5, BH, 1.4, 3, 0.025), CM.concrete);
      ballast.position.set(x, BH / 2, 0);
      ballast.castShadow = ballast.receiveShadow = true;
      ballast.userData.role = 'ballast';
      mount.add(ballast);
      // leg: 60 mm galvanised square section from the base plate to the hinge bracket
      const legTop = P - 0.03, legH = legTop - BH - 0.012;
      const leg = new THREE.Mesh(new RoundedBoxGeometry(0.06, legH, 0.06, 2, 0.006), CM.galv);
      leg.position.set(x, BH + 0.012 + legH / 2, 0);
      leg.castShadow = leg.receiveShadow = true;
      leg.userData.role = 'leg';
      const lb = new Batch();
      lb.add(new THREE.BoxGeometry(0.2, 0.012, 0.2), CM.galv, V(0, -legH / 2 - 0.006, 0)); // base plate
      for (const [bx, bz] of [[-0.075, -0.075], [0.075, -0.075], [-0.075, 0.075], [0.075, 0.075]]) {
        nut(lb, V(bx, -legH / 2 + 0.005, bz), V(0, 1, 0), 0.011); // anchor bolt nuts
        lb.add(new THREE.CylinderGeometry(0.005, 0.005, 0.02, 8), CM.steelDark, V(bx, -legH / 2 + 0.016, bz));
      }
      for (const sx of [-1, 1]) lb.add(new THREE.BoxGeometry(0.008, 0.11, 0.09), CM.galv, V(sx * 0.036, legH / 2 + 0.03, 0)); // hinge cheeks
      for (const sz of [-1, 1]) { // gussets
        const gs = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.07, 0), new THREE.Vector2(0, 0.09)]);
        const gg = new THREE.ExtrudeGeometry(gs, { depth: 0.006, bevelEnabled: false }).translate(0, 0, -0.003).rotateY(sz > 0 ? -Math.PI / 2 : Math.PI / 2);
        lb.add(gg, CM.galv, V(0, -legH / 2, sz * 0.03));
      }
      leg.add(lb.build('MNT-01.legHardware'));
      mount.add(leg);
      // hinge pin (axis along x) between the cheeks, at the tilt axis
      const hb = new Batch();
      hb.addAlong(new THREE.CylinderGeometry(0.022, 0.022, 0.09, 16), CM.galv, V(0, 0, 0), V(1, 0, 0));
      for (const sx of [-1, 1]) nut(hb, V(sx * 0.047, 0, 0), V(1, 0, 0), 0.013);
      const hinge = hb.build('MNT-03.hinge');
      hinge.position.set(x, P, 0);
      hinge.userData.role = 'hinge';
      mount.add(hinge);
    }
    mount.traverse((o) => { if (o.isMesh) o.userData.pick = 'component:mounting'; });
    this.rackAz.add(mount);
    mount.traverse((o) => { if (o.isMesh) this.pickables.push(o); });

    // MNT-02 rails (aluminium strut profile with a top slot) on purlins, all on the tilt pivot
    const rails = new THREE.Group();
    rails.name = 'MNT-02.rails';
    const span = MODULE.width + MODULE.gap;
    const arrayHalf = 2 * span - MODULE.gap / 2; // outer module edge
    const railLen = 2 * arrayHalf + 0.12;
    const prof = new THREE.Shape([
      [-0.02, -0.02], [0.02, -0.02], [0.02, 0.02], [0.007, 0.02], [0.007, 0.013], [-0.007, 0.013], [-0.007, 0.02], [-0.02, 0.02],
    ].map(([a, b]) => new THREE.Vector2(a, b)));
    const railGeo = new THREE.ExtrudeGeometry(prof, { depth: railLen, bevelEnabled: false }).translate(0, 0, -railLen / 2).rotateY(Math.PI / 2);
    const RY = D - 0.022 - 0.02; // rail centre: top touches the module frame underside
    const rb = new Batch();
    for (const z of [-0.5, 0.5]) {
      rb.add(railGeo, CM.alu, V(0, RY, z));
      for (const sx of [-1, 1]) rb.add(new THREE.BoxGeometry(0.006, 0.042, 0.042), CM.rubber, V(sx * (railLen / 2 + 0.003), RY, z)); // end caps
    }
    // purlins (C-section) under the rails, over each hinge
    const PY = RY - 0.02 - 0.025;
    for (const x of [-1.9, 0, 1.9]) {
      rb.add(new RoundedBoxGeometry(0.05, 0.05, 1.5, 2, 0.004), CM.galv, V(x, PY, 0));
      for (const sx of [-1, 1]) rb.add(new THREE.BoxGeometry(0.008, 0.06, 0.08), CM.galv, V(x + sx * 0.03, PY - 0.035, 0)); // hinge straps
      for (const z of [-0.5, 0.5]) { // rail-to-purlin L brackets + bolts
        rb.add(new THREE.BoxGeometry(0.05, 0.004, 0.06), CM.galv, V(x, RY - 0.022, z));
        nut(rb, V(x + 0.016, RY - 0.016, z + 0.026), V(0, 1, 0), 0.007);
      }
    }
    // MNT-04 mid clamps between modules, MNT-05 end clamps at the array ends (on both rails)
    const FT = D + 0.018; // module frame top
    for (let k = 0; k <= 4; k++) {
      const gx = -arrayHalf + k * span - (k === 0 ? 0 : MODULE.gap / 2) + (k === 4 ? MODULE.gap / 2 : 0);
      const xEdge = k === 0 ? -arrayHalf : k === 4 ? arrayHalf : gx;
      for (const z of [-0.5, 0.5]) {
        if (k === 0 || k === 4) {
          const out = k === 0 ? -1 : 1;
          rb.add(new THREE.BoxGeometry(0.032, 0.008, 0.045), CM.alu, V(xEdge - out * 0.004, FT + 0.004, z)); // lip over the frame
          rb.add(new THREE.BoxGeometry(0.01, FT - (RY + 0.02) + 0.008, 0.045), CM.alu, V(xEdge + out * 0.016, (FT + RY + 0.02) / 2 + 0.004, z)); // leg to the rail
          nut(rb, V(xEdge + out * 0.002, FT + 0.011, z), V(0, 1, 0), 0.008);
        } else {
          rb.add(new THREE.BoxGeometry(0.075, 0.008, 0.045), CM.alu, V(xEdge, FT + 0.004, z)); // cap over both frames
          rb.add(new THREE.BoxGeometry(0.02, FT - (RY + 0.02), 0.03), CM.alu, V(xEdge, (FT + RY + 0.02) / 2, z));
          nut(rb, V(xEdge, FT + 0.011, z), V(0, 1, 0), 0.008);
        }
      }
    }
    rails.add(rb.build('MNT-02.railParts'));
    rails.traverse((o) => { if (o.isMesh) o.userData.pick = 'component:mounting'; });
    this.rackTilt.add(rails);
    rails.traverse((o) => { if (o.isMesh) this.pickables.push(o); });
    this.railY = RY; // tilt-pivot space (string cables are dressed along the upper rail)

    this.roofModules = {};
    ROOF_MODULE_IDS.forEach((id, k) => {
      const mod = createModule(id);
      mod.group.position.x = moduleOffsetX(k);
      mod.group.position.y = D;
      mod.group.userData.baseY = D;
      this.rackTilt.add(mod.group);
      this.roofModules[id] = mod;
      this.pickables.push(mod.hit, mod.cells, ...mod.layers.frame.children);
      this._addLabel(mod.group, `@${id}`, V(0, 0.12, -0.95), 'lbl lbl-small', null, 16);
    });
    // Earthing (ELE-12): bonding lug on the east leg, conductor down the leg; the roof run to the earth pit
    // is rebuilt with the cable routes (_buildRoutes), since it depends on where the rack stands.
    this.earthing = new THREE.Group();
    this.earthing.name = 'ELE-12.earthing';
    this.rackAz.add(this.earthing);
    {
      const eb = new Batch();
      const lx = 1.9 + 0.03;
      eb.add(new THREE.BoxGeometry(0.004, 0.05, 0.03), CM.copper, V(lx + 0.002, 0.42, 0)); // crimped lug
      nut(eb, V(lx + 0.006, 0.43, 0), V(1, 0, 0), 0.008);
      const wire = run([V(lx + 0.006, 0.405, 0), V(lx + 0.01, 0.36, 0), V(lx + 0.01, BH + 0.007, 0), V(2.165, BH + 0.007, 0), V(2.165, 0.05, 0)], 0.006, CM.earth, 0.03);
      for (const y of [0.25, 0.33]) tie(eb, V(lx + 0.01, y, 0), V(0, 1, 0), 0.006);
      const parts = eb.build('ELE-12.bond');
      this.earthing.add(wire, parts);
      this.earthing.traverse((o) => { if (o.isMesh) { o.userData.pick = 'component:earthing'; this.pickables.push(o); } });
      this.earthFoot = V(2.165, 0.05, 0); // rackAz space: where the roof run starts (heading down)
    }

    // Combiner box (ELE-07) on its own galvanised stand, glands underneath, logical L+/L− ports
    this.combiner = box(0.36, 0.36, 0.16, std('#d7d9d6'), -2.45, 0.45, 0.35, 'ELE-07.stringCombiner');
    this.combiner.userData.pick = 'component:combiner';
    this.rackAz.add(this.combiner);
    this.pickables.push(this.combiner);
    this.mountCombiner({ h: 0.36, back: -0.08, depth: 0.16 });

    // Ghost of previous position (compare)
    const ghostMat = new THREE.MeshBasicMaterial({ color: '#87a8bf', transparent: true, opacity: 0.22, depthWrite: false });
    this.ghost = new THREE.Group();
    this.ghostTilt = new THREE.Group();
    this.ghostTilt.position.y = RACK_PIVOT_HEIGHT - RACK_DECK;
    const ghostDeck = new THREE.Mesh(new THREE.BoxGeometry(4.15, 0.03, MODULE.length), ghostMat);
    ghostDeck.position.y = RACK_DECK;
    this.ghostTilt.add(ghostDeck);
    this.ghost.add(this.ghostTilt);
    this.ghost.visible = false;
    s.add(this.ghost);

    // Compass rose (TOOL-07) + angle indicator (TOOL-06)
    this.compass = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 2.7, 64), new THREE.MeshBasicMaterial({ color: '#335c80', transparent: true, opacity: 0.6 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    this.compass.add(ring);
    for (const [k, ang] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) {
      const l = label(k, 'lbl lbl-compass');
      l.userData.key = `dir.${k}`; // compass letters follow the language (ઉ. પૂ. દ. પ.)
      (this._allLabels ||= []).push(l);
      l.position.set(Math.sin(ang * deg) * 2.95, 0.05, -Math.cos(ang * deg) * 2.95);
      this.compass.add(l);
    }
    this.compass.visible = false;
    this.rackRoot.add(this.compass);
    // azimuth needle
    this.azNeedle = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.6, 12), new THREE.MeshBasicMaterial({ color: '#c7594d' }));
    this.azNeedle.rotation.x = Math.PI / 2;
    this.azNeedle.position.set(0, 0.05, 2.3);
    const needleRoot = new THREE.Group();
    needleRoot.add(this.azNeedle);
    this.compass.add(needleRoot);
    this.needleRoot = needleRoot;

    // Sun ray & panel normal indicators
    const lineMat = (c) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.9 });
    this.normalLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(0, RACK_DECK, 0), V(0, RACK_DECK + 1.6, 0)]), lineMat('#335c80'));
    this.normalLine.visible = false;
    this.rackTilt.add(this.normalLine);
    this.rayLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(0, 0, 0), V(0, 6, 0)]), lineMat('#e9b54b'));
    this.rayLine.visible = false;
    s.add(this.rayLine);
  }

  // ---------------------------------------------------------------------------------- equipment board
  _initEquipment() {
    const s = this.scene;
    const eq = new THREE.Group();
    eq.name = 'ENV-10.equipmentBoard';
    eq.position.set(EQUIP_BOARD.x, 0, EQUIP_BOARD.z);
    s.add(eq);
    eq.add(box(3.6, 1.9, 0.05, std('#d5dbe3', { roughness: 0.6 }), 0.1, 1.35, 0));
    const grey = std('#e4e4df', { roughness: 0.55 });

    // DC protection enclosure (ELE-02) with door (open → cabinet hazard), isolator (ELE-03), fuse (ELE-06)
    const dc = new THREE.Group();
    dc.position.set(-1.15, 1.25, 0.12);
    // IP65 polycarbonate enclosure: rounded body, gasketed door on hinges, rotary DC isolator (red on yellow)
    const encl = std('#e6e8e6', { roughness: 0.35 });
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.6, 0.7, 0.2, 3, 0.018), encl);
    body.castShadow = body.receiveShadow = true;
    dc.add(body);
    this.dcDoor = new THREE.Group();
    this.dcDoor.position.set(-0.3, 0, 0.1);
    const door = new THREE.Mesh(new RoundedBoxGeometry(0.6, 0.7, 0.028, 3, 0.01), std('#eceeec', { roughness: 0.3 }));
    door.position.set(0.3, 0, 0.016);
    door.castShadow = true;
    this.dcDoor.add(door);
    const gasket = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.66, 0.004), std('#2a2d31', { roughness: 0.9 }));
    gasket.position.set(0.3, 0, 0.0);
    this.dcDoor.add(gasket);
    for (const y of [-0.22, 0.22]) { const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.08, 12), std('#9aa1a7', { metalness: 0.8, roughness: 0.35 })); hg.position.set(0.0, y, 0.014); this.dcDoor.add(hg); }
    const latch = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.09, 0.02, 2, 0.006), std('#2a2d31'));
    latch.position.set(0.56, 0, 0.04);
    this.dcDoor.add(latch);
    this.dcDoor.rotation.y = -1.1; // left open: hazard in safety scene
    dc.add(this.dcDoor);
    const isol = box(0.12, 0.12, 0.012, std('#f2c230', { roughness: 0.45 }), 0.15, -0.05, 0.106, 'ELE-03.dcIsolator');
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.025, 20), std('#c4302b', { roughness: 0.4 }));
    knob.rotation.x = Math.PI / 2;
    knob.position.z = 0.018;
    const bar = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.024, 0.026, 2, 0.008), std('#c4302b', { roughness: 0.4 }));
    bar.position.z = 0.038;
    bar.rotation.z = Math.PI / 4;
    isol.add(knob, bar);
    dc.add(isol);
    dc.add(box(0.06, 0.14, 0.05, std('#f2f2ec'), -0.12, 0.12, 0.1, 'ELE-06.fuseHolder'));
    dc.traverse((o) => { if (o.isMesh) o.userData.pick = 'component:protection'; });
    eq.add(dc);
    this.pickables.push(...this._meshes(dc));
    // warning sign (SAFE-04)
    const warn = canvasDisplay(128, 112);
    warn.ctx.fillStyle = '#f2c052';
    warn.ctx.beginPath(); warn.ctx.moveTo(64, 6); warn.ctx.lineTo(122, 106); warn.ctx.lineTo(6, 106); warn.ctx.closePath(); warn.ctx.fill();
    warn.ctx.strokeStyle = '#222'; warn.ctx.lineWidth = 6; warn.ctx.stroke();
    warn.ctx.fillStyle = '#222'; warn.ctx.font = 'bold 60px Arial'; warn.ctx.textAlign = 'center'; warn.ctx.fillText('⚡', 64, 96);
    warn.tex.needsUpdate = true;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.24), new THREE.MeshBasicMaterial({ map: warn.tex, transparent: true }));
    sign.position.set(-1.15, 1.78, 0.04);
    sign.name = 'SAFE-04.warningSign';
    eq.add(sign);

    // Inverter (ELE-01) with dynamic display
    const inv = new THREE.Group();
    inv.position.set(-0.2, 1.4, 0.13);
    inv.add(box(0.75, 0.95, 0.22, std('#f0f0ec', { roughness: 0.45 })));
    inv.add(box(0.75, 0.08, 0.24, std('#335c80'), 0, 0.44, 0));
    this.invDisplay = canvasDisplay(256, 160);
    const invScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.25), new THREE.MeshBasicMaterial({ map: this.invDisplay.tex }));
    invScreen.position.set(0, 0.12, 0.112);
    inv.add(invScreen);
    this.invLed = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 8), new THREE.MeshBasicMaterial({ color: '#3fbf6f' }));
    this.invLed.position.set(0.26, -0.3, 0.115);
    inv.add(this.invLed);
    inv.traverse((o) => { if (o.isMesh) o.userData.pick = 'component:inverter'; });
    eq.add(inv);
    this.pickables.push(...this._meshes(inv));

    // AC distribution enclosure (ELE-04) with breaker (ELE-05)
    const ac = new THREE.Group();
    ac.position.set(0.7, 1.25, 0.11);
    ac.add(box(0.5, 0.6, 0.18, grey));
    this.breaker = box(0.07, 0.14, 0.05, std('#2a2d30'), 0, 0, 0.11, 'ELE-05.circuitBreaker');
    ac.add(this.breaker);
    ac.traverse((o) => { if (o.isMesh) o.userData.pick = 'component:acdist'; });
    eq.add(ac);
    this.pickables.push(...this._meshes(ac));

    // Energy meter (ELE-08)
    const meter = new THREE.Group();
    meter.position.set(1.45, 1.35, 0.1);
    meter.add(box(0.36, 0.5, 0.14, std('#2b3440')));
    this.meterDisplay = canvasDisplay(256, 128);
    const ms = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.14), new THREE.MeshBasicMaterial({ map: this.meterDisplay.tex }));
    ms.position.set(0, 0.08, 0.072);
    meter.add(ms);
    meter.traverse((o) => { if (o.isMesh) o.userData.pick = 'component:meter'; });
    eq.add(meter);
    this.pickables.push(...this._meshes(meter));

    this.equip = eq;
    this._addLabel(eq, 'tag.protection', V(-1.15, 2.05, 0.15), 'lbl lbl-small', null, 9);
    this._addLabel(eq, 'comp.inverter', V(-0.2, 2.05, 0.15), 'lbl lbl-small', null, 9);
    this._addLabel(eq, 'tag.acdist', V(0.7, 1.8, 0.15), 'lbl lbl-small', null, 9);
    this._addLabel(eq, 'tag.meter', V(1.45, 1.8, 0.15), 'lbl lbl-small', null, 9);
  }

  _meshes(g) {
    const out = [];
    g.traverse((o) => { if (o.isMesh) out.push(o); });
    return out;
  }

  /**
   * AJB stand: galvanised strut post on a ballast pad behind the box, glands underneath (2 string inputs, 1 output).
   * dims (combiner-local): h = box height (centred), back = back face z, depth. Called again by dress.js for the GLB.
   */
  mountCombiner({ h, back, depth }) {
    const CM = craftMats();
    const c = this.combiner;
    const old = this.rackAz.getObjectByName('ELE-07.post');
    if (old) { old.removeFromParent(); this.pickables = this.pickables.filter((p) => !old.getObjectById(p.id) && p !== old); }
    const g = new THREE.Group();
    g.name = 'ELE-07.post';
    const b = new Batch();
    const px = c.position.x, pz = c.position.z + back - 0.006 - 0.0205; // post centre (rackAz)
    const top = c.position.y + h / 2 + 0.06;
    b.add(new RoundedBoxGeometry(0.26, 0.1, 0.24, 2, 0.015), CM.concrete, V(px, 0.05, pz - 0.05));
    b.add(new THREE.BoxGeometry(0.14, 0.01, 0.14), CM.galv, V(px, 0.105, pz));
    for (const [bx, bz] of [[-0.05, -0.05], [0.05, -0.05], [-0.05, 0.05], [0.05, 0.05]]) nut(b, V(px + bx, 0.115, pz + bz), V(0, 1, 0), 0.009);
    b.add(new RoundedBoxGeometry(0.041, top - 0.11, 0.041, 2, 0.004), CM.galv, V(px, 0.11 + (top - 0.11) / 2, pz));
    b.add(new THREE.BoxGeometry(0.043, 0.006, 0.043), CM.rubber, V(px, top + 0.003, pz)); // post cap
    // mounting plate + two strut brackets holding the box
    b.add(new THREE.BoxGeometry(0.24, h * 0.82, 0.006), CM.galv, V(px, c.position.y, c.position.z + back - 0.003));
    for (const dy of [-h * 0.3, h * 0.3]) {
      b.add(new THREE.BoxGeometry(0.07, 0.03, 0.012), CM.galv, V(px, c.position.y + dy, pz - 0.026));
      for (const sx of [-1, 1]) nut(b, V(px + sx * 0.022, c.position.y + dy, pz - 0.034), V(0, 0, -1), 0.007);
    }
    // glands on the bottom face
    const zc = c.position.z + back + depth / 2, yb = c.position.y - h / 2;
    const tips = {};
    for (const [id, dx, r] of [['L-', -0.095, 0.012], ['out', 0, 0.022], ['L+', 0.095, 0.012]]) {
      tips[id] = gland(b, V(px + dx, yb, zc), V(0, -1, 0), r);
    }
    g.add(b.build('ELE-07.stand'));
    g.traverse((o) => { if (o.isMesh) { o.userData.pick = 'component:combiner'; this.pickables.push(o); } });
    this.rackAz.add(g);
    // terminals (wiring mode) sit on the input glands; the DC conduit leaves from the output gland
    for (const id of ['L+', 'L-']) {
      const t = this.wiring?.roof?.terminals?.[id];
      if (t) t.mesh.position.copy(tips[id]).sub(c.position).add(V(0, -0.025, 0));
    }
    this._ajbTips = tips; // rackAz space
    if (this.wiring?.roof) this.wiring.roof._key = null;
    this._routeKey = null;
    if (this._routeArgs) this._buildRoutes(...this._routeArgs);
  }

  /** rackAz-local point → world, for the rack's target pose (routes are laid for where the rack ends up). */
  _rackToWorld(p, site, az) {
    const S = RACK_SITES[site];
    const yaw = (180 - az) * deg;
    return p.clone().applyAxisAngle(V(0, 1, 0), yaw).add(V(S.x, 0, S.z));
  }

  /** Where equipment ports are on the board (eq-local x, bottom y). dress.js refines them for the GLB models. */
  setBoardPorts(ports) {
    this._ports = { ...this._ports, ...ports };
    this._routeKey = null;
    if (this._routeArgs) this._buildRoutes(...this._routeArgs);
  }

  // ---------------------------------------------------------------------------------- energy route
  // Real installation practice: DC run in its own UV-stable conduit on roof support blocks, rising on the
  // wall into the DCDB; DC and AC kept in separate trunking on the board; AC out in conduit to the building
  // entry; each earth (DC structure, AC, LA) its own conductor clipped along the roof, over the parapet,
  // down the facade to its own earth pit.
  _routeLayout(site, az) {
    const eqx = EQUIP_BOARD.x, wallZ = EQUIP_BOARD.z + 0.025; // board face
    const P = this._ports || {};
    const port = (k, dflt) => P[k] || dflt;
    const RC = 0.022; // conduit radius
    const yc = 0.06 + RC; // conduit centre on the support blocks
    const zW = wallZ + RC + 0.004; // conduit centre on the wall
    const tips = this._ajbTips || {};
    const G = this._rackToWorld((tips.out || V(-2.45, 0.24, 0.35)).clone(), site, az);
    const dcIn = port('dcIn', { x: -1.3, y: 0.9 }), dcOut = port('dcOut', { x: -1.0, y: 0.9 });
    const invDC = port('invDC', { x: -0.38, y: 0.925 }), invAC = port('invAC', { x: -0.02, y: 0.925 });
    const acIn = port('acIn', { x: 0.6, y: 0.95 }), acOut = port('acOut', { x: 0.8, y: 0.95 });
    const mIn = port('mIn', { x: 1.45, y: 1.1 });
    const TY = 0.66, TH = 0.07, TD = 0.05, tz = wallZ + TD / 2; // trunking (centre y, height, depth)
    const X = (x) => eqx + x;
    const dc = [G, V(G.x, yc, G.z), V(G.x - 0.3, yc, G.z), V(G.x - 0.3, yc, -1.6), V(X(dcIn.x), yc, -1.6), V(X(dcIn.x), yc, zW), V(X(dcIn.x), dcIn.y - 0.03, zW)];
    const trunk = {
      dc: { x0: X(dcOut.x - 0.08), x1: X(invDC.x + 0.08) },
      ac: { x0: X(invAC.x - 0.08), x1: X(mIn.x + 0.22) },
    };
    const dcInv = [V(X(dcOut.x), dcOut.y - 0.03, tz), V(X(dcOut.x), TY, tz), V(X(invDC.x), TY, tz), V(X(invDC.x), invDC.y - 0.03, tz)];
    const acEnd = V(7.2, yc, 3.4);
    const ac = [
      V(X(invAC.x), invAC.y - 0.03, tz), V(X(invAC.x), TY, tz), V(X(acIn.x), TY, tz), V(X(acIn.x), acIn.y - 0.03, tz),
      V(X(acOut.x), acOut.y - 0.03, tz), V(X(acOut.x), TY, tz), V(X(mIn.x), TY, tz), V(X(mIn.x), mIn.y - 0.03, tz),
      V(X(mIn.x), TY, tz), V(trunk.ac.x1, TY, tz),
      V(trunk.ac.x1 + 0.05, TY, zW), V(trunk.ac.x1 + 0.05, yc, zW), V(trunk.ac.x1 + 0.05, yc, wallZ + 0.35), V(acEnd.x, yc, wallZ + 0.35), acEnd, V(acEnd.x, -0.4, acEnd.z),
    ];
    // the visible AC conduit: from the trunking end down the wall and across the roof to the building entry
    const acConduit = [V(trunk.ac.x1, TY, tz), V(trunk.ac.x1 + 0.05, TY, zW), V(trunk.ac.x1 + 0.05, yc, zW), V(trunk.ac.x1 + 0.05, yc, wallZ + 0.35), V(acEnd.x, yc, wallZ + 0.35), acEnd, V(acEnd.x, 0.02, acEnd.z)];
    return { dc, dcInv, ac, acConduit, trunk, TY, TH, TD, tz, zW, yc, RC, G, X, ports: { dcIn, dcOut, invDC, invAC, acIn, acOut, mIn }, wallZ };
  }

  _initRoutes() {
    this.routeGroup = new THREE.Group();
    this.routeGroup.name = 'ELE-09/11.cableRoutes';
    this.scene.add(this.routeGroup);
    this.flowTexDC = glowTexture('#ffc23d');
    this.flowTexAC = glowTexture('#5fb4ff');
    this._buildRoutes('A', 180);
  }

  /**
   * An earth conductor from `start` (arriving heading down) clipped along the roof to the north parapet at x = xLane,
   * up and over the coping, down the facade in saddles to its own earth pit. Returns meshes (world space).
   */
  earthRoute(start, xLane, mat = craftMats().earth, r = 0.006, jog = -0.25) {
    const zIn = BUILDING.minZ + PARAPET.thickness + r + 0.003, zOut = BUILDING.minZ - r - 0.004;
    const top = PARAPET.height + r + 0.004, yr = r + 0.001;
    const gy = GROUND_Y;
    const pts = [start.clone(), V(start.x, yr, start.z)];
    if (Math.abs(start.x - xLane) > 0.01) pts.push(V(start.x, yr, start.z + jog), V(xLane, yr, start.z + jog));
    pts.push(V(xLane, yr, zIn), V(xLane, top, zIn), V(xLane, top, zOut), V(xLane, gy + 0.1, zOut), V(xLane, gy + 0.1, zOut - 0.3), V(xLane, gy + 0.02, zOut - 0.3));
    const wire = run(pts, r, mat, 0.06, 10);
    const b = new Batch();
    for (const st of stations(wire.userData.path, 0.6, 0.12)) {
      if (Math.abs(st.t.y) < 0.1 && st.p.y < 0.05) roofClip(b, st.p, st.t, r);
      else if (Math.abs(st.t.y) > 0.9 && Math.abs(st.p.z - zOut) < 0.01) wallSaddle(b, st.p, st.t, V(0, 0, -1), r);
      else if (Math.abs(st.t.y) > 0.9 && Math.abs(st.p.z - zIn) < 0.01) wallSaddle(b, st.p, st.t, V(0, 0, 1), r);
    }
    earthPit(b, xLane, gy, zOut - 0.3);
    return [wire, b.build('ELE-12.earthFixings')];
  }

  _buildRoutes(site, az = this._routeArgs?.[1] ?? 180) {
    const key = `${site}|${az}|${JSON.stringify(this._ports || {})}`;
    this._routeArgs = [site, az];
    if (this._routeKey === key) return;
    this._routeKey = key;
    this._routeSite = site;
    const g = this.routeGroup;
    const disposeTree = (root) => root.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
    for (const c of [...g.children]) { g.remove(c); if (!c.isCSS2DObject) disposeTree(c); }
    this.pickables = this.pickables.filter((p) => !p.userData.route);
    const CM = craftMats();
    const L = this._routeLayout(site, az);
    const part = (name, buildPart, pick) => {
      const grp = new THREE.Group();
      grp.name = name;
      grp.userData.buildPart = buildPart;
      grp.userData.pick = pick;
      g.add(grp);
      return grp;
    };
    const finish = (grp) => {
      grp.traverse((o) => { if (o.isMesh) { o.userData.pick = grp.userData.pick; o.userData.route = true; this.pickables.push(o); } });
      return grp;
    };

    // ---- DC: AJB → conduit on roof supports → up the wall → DCDB
    const dcG = part('ELE-09.dcRun', 'dcdb', 'component:dccable');
    const dcPipe = run(L.dc, L.RC, CM.pvc, 0.16, 16);
    dcG.add(dcPipe);
    const b1 = new Batch();
    const pts = dcPipe.userData.path;
    for (const st of stations(pts, 1.2, 0.3)) {
      if (Math.abs(st.t.y) < 0.1 && st.p.y < 0.2) roofSupport(b1, st.p, st.t, L.RC);
      else if (Math.abs(st.t.y) > 0.9 && Math.abs(st.p.z - L.zW) < 0.01) wallSaddle(b1, st.p, st.t, V(0, 0, 1), L.RC);
    }
    for (const st of stations(pts, 3.0, 0.6)) b1.addAlong(new THREE.CylinderGeometry(L.RC + 0.004, L.RC + 0.004, 0.05, 16), CM.pvc, st.p, st.t); // couplers
    const dcdbG = V(L.X(L.ports.dcIn.x), L.ports.dcIn.y, L.zW);
    gland(b1, dcdbG.clone().add(V(0, -0.001, 0)), V(0, -1, 0), 0.026);
    dcG.add(b1.build('ELE-09.dcFixings'));
    finish(dcG);

    // ---- board: DC trunking (DCDB → inverter), AC trunking (inverter → ACDB → net meter → out)
    const trunkBox = (b, x0, x1) => {
      const len = x1 - x0;
      b.add(new RoundedBoxGeometry(len, L.TH, L.TD, 2, 0.006), CM.trunking, V((x0 + x1) / 2, L.TY, L.tz));
      b.add(new THREE.BoxGeometry(len - 0.01, 0.006, 0.004), CM.trunking, V((x0 + x1) / 2, L.TY + L.TH / 2 - 0.012, L.tz + L.TD / 2 + 0.002)); // lid lip
      for (const x of [x0, x1]) b.add(new THREE.BoxGeometry(0.006, L.TH + 0.004, L.TD + 0.004), CM.trunking, V(x, L.TY, L.tz)); // end caps
    };
    const drop = (b, x, yTop) => { // short round drop (flexible conduit) from an enclosure gland into the trunking
      const top = V(x, yTop, L.tz);
      const tip = gland(b, top, V(0, -1, 0), 0.016);
      b.add(new THREE.CylinderGeometry(0.013, 0.013, tip.y - (L.TY + L.TH / 2), 12), CM.glandBlack, V(x, (tip.y + L.TY + L.TH / 2) / 2, L.tz));
    };
    const invG = part('ELE-10.dcTrunking', 'inverter', 'component:dccable');
    const b2 = new Batch();
    trunkBox(b2, L.trunk.dc.x0, L.trunk.dc.x1);
    drop(b2, L.X(L.ports.dcOut.x), L.ports.dcOut.y);
    drop(b2, L.X(L.ports.invDC.x), L.ports.invDC.y);
    invG.add(b2.build('ELE-10.dcTrunkParts'));
    finish(invG);

    const acG = part('ELE-11.acRun', 'acdb', 'route:ac');
    const b3 = new Batch();
    trunkBox(b3, L.trunk.ac.x0, L.trunk.ac.x1);
    for (const k of ['invAC', 'acIn', 'acOut', 'mIn']) drop(b3, L.X(L.ports[k].x), L.ports[k].y);
    const acPipe = run(L.acConduit, L.RC, CM.pvc, 0.16, 16);
    acG.add(acPipe);
    for (const st of stations(acPipe.userData.path, 1.2, 0.3)) {
      if (Math.abs(st.t.y) < 0.1 && st.p.y < 0.2) roofSupport(b3, st.p, st.t, L.RC);
      else if (Math.abs(st.t.y) > 0.9 && Math.abs(st.p.z - L.zW) < 0.01) wallSaddle(b3, st.p, st.t, V(0, 0, 1), L.RC);
    }
    for (const st of stations(acPipe.userData.path, 3.0, 0.6)) b3.addAlong(new THREE.CylinderGeometry(L.RC + 0.004, L.RC + 0.004, 0.05, 16), CM.pvc, st.p, st.t);
    // weatherproof roof entry (upstand + hood) where the AC goes down to the building's distribution board
    const e = L.acConduit[L.acConduit.length - 2];
    b3.add(new THREE.CylinderGeometry(0.07, 0.08, 0.12, 20), CM.concrete, V(e.x, 0.06, e.z));
    b3.add(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 20), CM.rubber, V(e.x, 0.13, e.z));
    acG.add(b3.build('ELE-11.acFixings'));
    finish(acG);

    // ---- DC structure earth: from the rack's bonding lug, clipped along the roof, over the parapet, to its pit
    if (!this.earthRun) { this.earthRun = new THREE.Group(); this.earthRun.name = 'ELE-12.earthRun'; this.scene.add(this.earthRun); }
    for (const c of [...this.earthRun.children]) { this.earthRun.remove(c); disposeTree(c); }
    this.pickables = this.pickables.filter((p) => !p.userData.earthRun);
    const f = this._rackToWorld(this.earthFoot, site, az);
    const er = this.earthRoute(V(f.x, f.y, f.z), f.x);
    this.earthRun.add(...er);
    this.earthRun.traverse((o) => { if (o.isMesh) { o.userData.pick = 'component:earthing'; o.userData.earthRun = true; this.pickables.push(o); } });
    this.rebuildAcEarth?.();

    // energy-flow pulses: a sleeve of travelling light on the same path
    const mkFlow = (pts, tex, r, kind) => {
      const path = fillet(pts, 0.12);
      const mat = new THREE.MeshBasicMaterial({ map: tex.clone(), transparent: true, opacity: 1, depthWrite: false, toneMapped: false });
      mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping;
      mat.map.repeat.set(1 / 0.9, 1); // one pulse every 0.9 m (u is in metres)
      mat.map.needsUpdate = true;
      const m = new THREE.Mesh(sweepTube(path, r, 12, false), mat);
      m.renderOrder = 4;
      m.visible = !!this._flowOn?.[kind];
      g.add(m);
      return m;
    };
    this.flowDC = [mkFlow(L.dc, this.flowTexDC, L.RC + 0.016, 'dc'), mkFlow(L.dcInv, this.flowTexDC, 0.032, 'dc')];
    this.flowAC = [mkFlow(L.ac, this.flowTexAC, 0.032, 'ac')];
    this.flowDC[0].userData.buildPart = 'dcdb';
    this.flowDC[1].userData.buildPart = 'inverter';
    this.flowAC[0].userData.buildPart = 'acdb';
    this._buildKey = null; // routes were rebuilt: re-apply the installation state

    // Route section labels (scene 12)
    this.routeLabels = this.routeLabels || {};
    for (const l of Object.values(this.routeLabels)) l.parent?.remove(l);
    const stale = new Set(Object.values(this.routeLabels));
    this._allLabels = (this._allLabels || []).filter((o) => !stale.has(o));
    const S = RACK_SITES[site];
    this.routeLabels.array = this._addLabel(g, 'route.array', V(S.x, 2.4, S.z), 'lbl lbl-route', 'route:array');
    this.routeLabels.dc = this._addLabel(g, 'route.dc', V(EQUIP_BOARD.x - 1.35, 2.3, EQUIP_BOARD.z + 0.2), 'lbl lbl-route', 'route:dc');
    this.routeLabels.inverter = this._addLabel(g, 'route.inverter', V(EQUIP_BOARD.x - 0.35, 2.85, EQUIP_BOARD.z + 0.2), 'lbl lbl-route', 'route:inverter');
    this.routeLabels.ac = this._addLabel(g, 'route.ac', V(EQUIP_BOARD.x + 0.75, 2.3, EQUIP_BOARD.z + 0.2), 'lbl lbl-route', 'route:ac');
    this.routeLabels.grid = this._addLabel(g, 'route.grid', V(EQUIP_BOARD.x + 1.75, 2.85, EQUIP_BOARD.z + 0.2), 'lbl lbl-route', 'route:grid');
    for (const l of Object.values(this.routeLabels)) l.visible = !!this._showRouteLabels;
  }

  // ---------------------------------------------------------------------------------- hazards
  _initHazards() {
    const s = this.scene;
    this.hazards = {};
    // SAFE-08 rooftop edge indicator at the parapet gap
    const edge = new THREE.Group();
    const stripeTex = canvasDisplay(64, 16);
    for (let i = 0; i < 8; i++) { stripeTex.ctx.fillStyle = i % 2 ? '#c7594d' : '#ffffff'; stripeTex.ctx.fillRect(i * 8, 0, 8, 16); }
    stripeTex.tex.needsUpdate = true;
    stripeTex.tex.wrapS = THREE.RepeatWrapping;
    stripeTex.tex.repeat.set(4, 1);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(4, 0.4), new THREE.MeshBasicMaterial({ map: stripeTex.tex }));
    strip.rotation.x = -Math.PI / 2;
    strip.rotation.z = Math.PI / 2;
    strip.position.set(9.6, 0.015, 0);
    edge.add(strip);
    const edgeHit = box(1.2, 1.2, 4, new THREE.MeshBasicMaterial({ visible: false }), 9.6, 0.6, 0);
    edgeHit.castShadow = false;
    edge.add(edgeHit);
    // SAFE-05 barrier (partly placed)
    for (const z of [-2.2, 2.2]) edge.add(box(0.06, 1.0, 0.06, std('#e9b54b'), 8.9, 0.5, z));
    edge.add(box(0.04, 0.06, 1.2, std('#c7594d'), 8.9, 0.95, -1.6));
    edge.name = 'SAFE-08.edgeIndicator';
    s.add(edge);
    this._hazard('edge', edge, V(9.3, 1.5, 0));
    // SAFE-05 complete guard rail across the gap: shown whenever the safety inspection is not running (site made safe)
    {
      const rail = new Batch();
      const yel = std('#f2c230', { roughness: 0.45, metalness: 0.25 });
      const x = BUILDING.maxX - 0.1;
      for (const z of [-2, -0.67, 0.67, 2]) {
        rail.addAlong(new THREE.CylinderGeometry(0.024, 0.024, 1.08, 14), yel, V(x, 0.54, z), V(0, 1, 0));
        rail.add(new THREE.BoxGeometry(0.14, 0.012, 0.14), craftMats().galv, V(x, 0.006, z));
      }
      for (const y of [1.05, 0.56]) rail.addAlong(new THREE.CylinderGeometry(0.022, 0.022, 4.04, 14), yel, V(x, y, 0), V(0, 0, 1));
      rail.add(new THREE.BoxGeometry(0.012, 0.1, 4.0), yel, V(x, 0.06, 0)); // toe board
      this.guardRail = rail.build('SAFE-05.guardRail');
      this.guardRail.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      s.add(this.guardRail);
    }

    // Cabinet: open DC enclosure
    this._hazard('cabinet', null, V(EQUIP_BOARD.x - 1.15, 2.3, EQUIP_BOARD.z + 0.4), this.dcDoor.parent);

    // SAFE-07 damaged cable near the array (exposed copper)
    const dmg = new THREE.Group();
    dmg.name = 'SAFE-07.damagedCable';
    // a loose DC extension lead lying on the roof: insulation split open, copper strands exposed
    {
      const CM = craftMats();
      const R = 0.011, y = R + 0.001;
      const lay = (pts) => new THREE.Mesh(sweepTube(new THREE.CatmullRomCurve3(pts, false, 'centripetal').getPoints(60), R, 14), CM.cableBlack);
      const c1 = lay([V(-1.3, y, 2.55), V(-0.75, y, 2.82), V(-0.1, y, 2.9), V(0.36, y, 2.76)]);
      const c2 = lay([V(0.54, y, 2.76), V(1.0, y, 2.62), V(1.6, y, 2.52), V(2.1, y, 2.66)]);
      const cu = new THREE.Group();
      for (let i = 0; i < 7; i++) { // strands, slightly splayed
        const a = (i / 7) * Math.PI * 2, rr = i ? 0.0045 : 0;
        const w = new THREE.Mesh(sweepTube([V(0.355, y + Math.sin(a) * rr, 2.76 + Math.cos(a) * rr), V(0.45, y + Math.sin(a) * rr * 1.8 + 0.002, 2.755 + Math.cos(a) * rr * 1.8), V(0.545, y + Math.sin(a) * rr, 2.76 + Math.cos(a) * rr)], 0.0022, 6), CM.copper);
        cu.add(w);
      }
      const b = new Batch();
      for (const [x, d] of [[0.36, 1], [0.54, -1]]) b.addAlong(new THREE.CylinderGeometry(R * 1.05, R * 1.35, 0.012, 14, 1, true), CM.cableBlack, V(x + d * 0.004, y, 2.76), V(d, 0, 0)); // torn insulation
      for (const [p, d] of [[V(-1.3, y, 2.55), V(-0.9, 0, -0.45)], [V(2.1, y, 2.66), V(0.96, 0, 0.28)]]) { // MC4 plugs on both ends
        const dn = d.clone().normalize();
        b.addAlong(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 12), CM.glandBlack, p.clone().addScaledVector(dn, 0.03), dn);
        b.addAlong(new THREE.CylinderGeometry(0.0145, 0.0145, 0.014, 6), CM.glandBlack, p.clone().addScaledVector(dn, 0.045), dn);
      }
      dmg.add(c1, c2, cu, b.build('SAFE-07.parts'));
      dmg.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    }
    s.add(dmg);
    this._hazard('cable', dmg, V(0.45, 0.7, 2.75));

    // Illuminated panel (live PV module in sunlight)
    this._hazard('panel', null, V(1.6, 2.1, 0.5), null, () => this.roofModules.M4.group);

    // Obstruction: hose + toolbox in the walkway
    const obs = new THREE.Group();
    obs.name = 'obstruction';
    obs.add(box(0.5, 0.25, 0.25, std('#c7594d', { roughness: 0.5 }), -3.35, 0.125, -2.08));
    const hose = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.035, 8, 30), std('#3c7d4b'));
    hose.rotation.x = Math.PI / 2;
    hose.position.set(-2.3, 0.04, -2.0);
    obs.add(hose);
    s.add(obs);
    this._hazard('obstruction', obs, V(-2.8, 0.9, -2));
    this.hazardProps = [edge, dmg, obs];

    // PPE (SAFE-01..03) on a shelf by the stairwell door
    const ppe = new THREE.Group();
    ppe.name = 'SAFE-01..03.ppe';
    ppe.add(box(0.9, 0.05, 0.4, std('#8b7355'), 0, 0.8, 0));
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), std('#f2c052', { roughness: 0.4 }));
    helmet.position.set(-0.25, 0.83, 0);
    ppe.add(helmet);
    // a pair of electrician's insulating rubber gloves (long gauntlet cuff), lying on the shelf, one over the other
    const rubber = std('#e4691e', { roughness: 0.58 }), rubberIn = std('#7a3410', { roughness: 0.9 }), tagMat = std('#f4efe2', { roughness: 0.7 });
    const glove = (hand) => {
      const gb = new Batch();
      const along = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2); // cylinder / capsule axis → +z
      const flat = V(1, 0.46, 1); // a soft, empty glove lies flat
      // gauntlet cuff: flared towards the open end, with a rolled bead and a dark opening
      gb.add(new THREE.CylinderGeometry(0.047, 0.06, 0.135, 24, 1, true), rubber, V(0, 0, -0.0875), along, V(1, 1, 0.46));
      gb.add(new THREE.TorusGeometry(0.06, 0.0055, 8, 28), rubber, V(0, 0, -0.155), null, flat);
      gb.add(new THREE.CircleGeometry(0.058, 24), rubberIn, V(0, 0, -0.153), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.PI), flat);
      gb.add(new RoundedBoxGeometry(0.036, 0.003, 0.024, 2, 0.001), tagMat, V(0, 0.0255, -0.1)); // class / voltage label
      // wrist and palm
      gb.add(new THREE.SphereGeometry(0.05, 20, 12), rubber, V(0, 0, -0.02), null, V(0.96, 0.42, 0.7));
      gb.add(new RoundedBoxGeometry(0.104, 0.04, 0.105, 4, 0.019), rubber, V(0, 0, 0.035));
      // fingers (index → little), fanned a little
      const fingers = [[-0.0385, 0.062, 0.07], [-0.0128, 0.072, 0.02], [0.0128, 0.066, -0.03], [0.0385, 0.05, -0.1]];
      for (const [fx, len, fan] of fingers) {
        const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -fan * hand).multiply(along);
        const dir = V(0, 0, 1).applyAxisAngle(V(0, 1, 0), -fan * hand);
        gb.add(new THREE.CapsuleGeometry(0.0122, len, 5, 12), rubber, V(fx * hand, 0, 0.08).addScaledVector(dir, len / 2), q, V(1, 1, 0.8));
      }
      // thumb, set off from the side of the palm
      const tq = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -0.72 * hand).multiply(along);
      gb.add(new THREE.CapsuleGeometry(0.0138, 0.05, 5, 12), rubber, V(-0.062 * hand, 0, 0.03).add(V(0, 0, 0.012)), tq, V(1, 1, 0.8));
      return gb.build('SAFE-02.glove');
    };
    const gloveR = glove(1), gloveL = glove(-1);
    gloveR.position.set(0.07, 0.845, -0.005); gloveR.rotation.y = 0.32;
    gloveL.position.set(0.22, 0.857, 0.02); gloveL.rotation.set(0.05, -0.22, -0.1);
    ppe.add(gloveR, gloveL);
    ppe.add(box(0.14, 0.12, 0.26, std('#3a2e25'), 0.0, 0.06, 0.1));
    ppe.add(box(0.14, 0.12, 0.26, std('#3a2e25'), 0.2, 0.06, 0.1));
    ppe.position.set(-4.6, 0, -5.6);
    ppe.traverse((o) => { if (o.isMesh) o.userData.pick = 'object:ppe'; });
    s.add(ppe);
    this.pickables.push(...this._meshes(ppe));
    this.hazardMarkersVisible(false);
  }

  _hazard(id, group, markerPos, pickRoot, resolveRoot) {
    const root = pickRoot || group;
    if (root) {
      root.traverse((o) => { if (o.isMesh) { o.userData.hazard = id; this.pickables.push(o); } });
    }
    const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.24), new THREE.MeshBasicMaterial({ color: '#c7594d' }));
    marker.position.copy(markerPos);
    marker.userData.pick = `hazard:${id}`;
    marker.userData.hazard = id;
    this.scene.add(marker);
    this.pickables.push(marker);
    this.hazards[id] = { marker, root: root || null, resolveRoot, label: this._addLabel(marker, `hazard.${id}`, V(0, 0.35, 0), 'lbl lbl-hazard') };
  }

  hazardMarkersVisible(on, inspected = []) {
    this._hazardMode = on;
    for (const p of this.hazardProps || []) p.visible = on;
    if (this.guardRail) this.guardRail.visible = !on;
    for (const [id, h] of Object.entries(this.hazards)) {
      h.marker.visible = on;
      h.marker.material.color.set(inspected.includes(id) ? '#4f9a3c' : '#c7594d');
      h.label.visible = on && inspected.includes(id);
    }
  }

  // ---------------------------------------------------------------------------------- bench
  _initBench() {
    const s = this.scene;
    const g = new THREE.Group();
    g.name = 'ENV-09.trainingWorkbench';
    g.position.set(BENCH.x, BENCH.y, BENCH.z);
    s.add(g);
    // canopy + table
    g.add(box(6, 0.08, 4.2, std('#d7d3ca'), 0, 4.6, 0));
    for (const [x, z] of [[-2.9, -2], [2.9, -2], [-2.9, 2], [2.9, 2]]) g.add(box(0.1, 4.6, 0.1, std('#8a8f93'), x, 2.3, z));
    g.add(box(4.4, 0.08, 1.4, std('#a7896a'), 0, 0.92, 0.7));
    for (const [x, z] of [[-2.1, 0.1], [2.1, 0.1], [-2.1, 1.3], [2.1, 1.3]]) g.add(box(0.07, 0.9, 0.07, std('#5c5f62'), x, 0.45, z));
    // easel holding the two bench modules (60° tilt facing the lamp/camera)
    this.benchModules = {};
    const easel = new THREE.Group();
    easel.position.set(0, 1.0, -0.2);
    easel.rotation.x = 60 * deg;
    g.add(easel);
    BENCH_MODULE_IDS.forEach((id, k) => {
      const m = createModule(id);
      m.group.position.set((k - 0.5) * 1.15, 0.85, 0);
      easel.add(m.group);
      this.benchModules[id] = m;
      this._addLabel(m.group, id === 'B1' ? 'bench.modA' : 'bench.modB', V(0, 0.1, 0.95), 'lbl lbl-small');
    });
    this.benchEasel = easel;
    // Virtual measurement display (TOOL-01) with L+ / L− terminals
    this.benchDisplay = canvasDisplay(320, 200);
    const dispBox = box(0.8, 0.55, 0.25, std('#2b3440'), 0, 1.25, 1.0);
    g.add(dispBox);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.44), new THREE.MeshBasicMaterial({ map: this.benchDisplay.tex }));
    scr.position.set(0, 1.27, 1.13);
    g.add(scr);
    this.benchDisplayPos = { pos: V(0.5, 1.15, 1.0), neg: V(-0.5, 1.15, 1.0) };
    this.bench = g;
    this._drawBenchDisplay(null);
  }

  // ---------------------------------------------------------------------------------- inspection
  _initInspection() {
    const g = new THREE.Group();
    g.position.set(INSPECT.x, INSPECT.y, INSPECT.z);
    g.name = 'inspection.pedestal';
    this.scene.add(g);
    // Display stand: a dark plinth, a steel-framed table and two posts that hold the module by the long sides of its
    // frame, high enough that the rear layers (backsheet, junction box) can separate downwards without meeting the table.
    {
      const CM = craftMats();
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.6, 0.08, 72), std('#0d1836', { roughness: 0.55, metalness: 0.25 }));
      plinth.position.y = 0.04;
      plinth.receiveShadow = true;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.012, 8, 96), new THREE.MeshBasicMaterial({ color: '#2f6bff' }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.082;
      const top = new THREE.Mesh(new RoundedBoxGeometry(2.5, 0.05, 1.3, 3, 0.02), std('#e8ecf2', { roughness: 0.5 }));
      top.position.y = 0.955;
      top.castShadow = top.receiveShadow = true;
      const fr = new Batch();
      for (const [x, z] of [[-1.15, -0.55], [1.15, -0.55], [-1.15, 0.55], [1.15, 0.55]]) {
        fr.add(new THREE.BoxGeometry(0.05, 0.85, 0.05), CM.steelDark, V(x, 0.505, z));
        fr.add(new THREE.CylinderGeometry(0.035, 0.04, 0.02, 12), CM.rubber, V(x, 0.09, z));
      }
      for (const z of [-0.55, 0.55]) { fr.add(new THREE.BoxGeometry(2.3, 0.05, 0.03), CM.steelDark, V(0, 0.905, z)); fr.add(new THREE.BoxGeometry(2.3, 0.03, 0.03), CM.steelDark, V(0, 0.3, z)); }
      for (const x of [-1.15, 1.15]) { fr.add(new THREE.BoxGeometry(0.03, 0.05, 1.1), CM.steelDark, V(x, 0.905, 0)); fr.add(new THREE.BoxGeometry(0.03, 0.03, 1.1), CM.steelDark, V(x, 0.3, 0)); }
      // posts + pivot clamps (outside the 1.0 m wide laminate, so the exploded layers pass between them)
      for (const sx of [-1, 1]) {
        const x = sx * 0.6;
        fr.add(new THREE.BoxGeometry(0.2, 0.014, 0.34), CM.alu, V(x, 0.987, 0));
        fr.add(new THREE.BoxGeometry(0.05, 0.9, 0.06), CM.alu, V(x, 1.43, 0));
        for (const z of [-0.12, 0.12]) nut(fr, V(x, 0.999, z));
        fr.addAlong(new THREE.CylinderGeometry(0.016, 0.016, 0.12, 12), CM.galv, V(sx * 0.555, INSPECT_PIVOT, 0), V(1, 0, 0));
        fr.add(new THREE.BoxGeometry(0.03, 0.07, 0.12), CM.alu, V(sx * 0.512, INSPECT_PIVOT, 0));
        fr.addAlong(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 20), CM.glandBlack, V(sx * 0.645, INSPECT_PIVOT, 0), V(1, 0, 0));
      }
      const frame = fr.build('inspection.stand');
      frame.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      g.add(plinth, ring, top, frame);
    }
    const mod = createModule('INSPECT');
    mod.group.position.set(0, INSPECT_PIVOT, 0);
    mod.group.rotation.x = 35 * deg;
    g.add(mod.group);
    this.inspectModule = mod;
    for (const [name, obj] of Object.entries(mod.layers)) {
      if (name === 'ribbons') continue;
      obj.traverse?.((o) => { if (o.isMesh) { o.userData.pick = `layer:${name}`; this.pickables.push(o); } });
    }
    mod.cells.userData.pick = 'layer:cells';
    const ins = new THREE.SpotLight('#ffffff', 9, 10, 40 * deg, 0.5, 1.2);
    ins.position.set(0, 5, 3);
    ins.target = mod.group;
    g.add(ins);
    this.inspectGroup = g;
    this.layerLabels = {};
    const lp = { glass: 0.65, encapF: 0.45, cells: 0.25, encapR: 0.0, backsheet: -0.2, frame: 0.05, jbox: -0.45 };
    for (const [k, y] of Object.entries(lp)) {
      const l = this._addLabel(mod.group, `layer.${k}`, V(k === 'frame' ? -0.6 : 0.62, y, k === 'jbox' ? -0.6 : 0), 'lbl lbl-small');
      l.visible = false;
      this.layerLabels[k] = l;
    }
  }

  // PV-15 stylised cell cross-section with charge-carrier effect (not physically scaled)
  _initCellSection() {
    const g = new THREE.Group();
    g.name = 'PV-15.cellCrossSection';
    g.position.set(INSPECT.x + 4.5, INSPECT.y + 1.2, INSPECT.z);
    g.visible = false;
    this.scene.add(g);
    const W = 1.6, D = 0.8;
    const layers = [
      ['arc', 0.03, '#26346b', 0.62],
      ['nType', 0.18, '#4d7cc7', 0.515],
      ['junction', 0.02, '#f2c052', 0.415],
      ['pType', 0.55, '#8a9bb5', 0.13],
      ['backContact', 0.06, '#b8bcc0', -0.175],
    ];
    for (const [n, h, c, y] of layers) {
      const m = box(W, h, D, std(c, { roughness: 0.5, emissive: n === 'junction' ? '#f2c052' : '#000', emissiveIntensity: n === 'junction' ? 0.5 : 0 }), 0, y, 0, `PV-15.${n}`);
      g.add(m);
      const l = this._addLabel(g, `xs.${n}`, V(W / 2 + 0.35, y + 0.02, 0), 'lbl lbl-small');
      l.center.set(0, 0.5);
    }
    for (let i = 0; i < 5; i++) g.add(box(0.05, 0.06, D, std('#e9ecef', { metalness: 0.9, roughness: 0.2 }), -0.64 + i * 0.32, 0.665, 0));
    // carriers
    this.carriers = [];
    const eMat = new THREE.MeshBasicMaterial({ color: '#4fa3ff' });
    const hMat = new THREE.MeshBasicMaterial({ color: '#ff6b5b' });
    const pMat = new THREE.MeshBasicMaterial({ color: '#ffd76a' });
    for (let i = 0; i < 10; i++) {
      const photon = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.12, 8), pMat);
      photon.rotation.x = Math.PI; // arrow pointing down into the cell
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), eMat);
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), hMat);
      g.add(photon, e, h);
      this.carriers.push({ photon, e, h, x: -0.7 + (i / 9) * 1.4, z: -0.3 + ((i * 37) % 10) / 16, phase: i / 10 });
    }
    this.cellSection = g;
    this._addLabel(g, 'xs.stylised', V(0, 1.15, 0), 'lbl lbl-note');
  }

  // ---------------------------------------------------------------------------------- wiring
  _initWiring() {
    this.wiring = {
      bench: { terminals: {}, cables: new THREE.Group(), selected: null, enabled: false },
      roof: { terminals: {}, cables: new THREE.Group(), selected: null, enabled: false },
    };
    this.scene.add(this.wiring.bench.cables, this.wiring.roof.cables);
    const mkTerm = (ctx, id, parent, pos, positive) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(ctx === 'roof' ? 0.05 : 0.045, 16, 12),
        new THREE.MeshStandardMaterial({ color: positive ? '#c7594d' : '#2b2f33', emissive: '#f2c052', emissiveIntensity: 0, roughness: 0.4 }));
      m.position.copy(pos);
      m.userData.pick = `term:${ctx}:${id}`;
      parent.add(m);
      this.pickables.push(m);
      const nice = id.startsWith('L') ? `IN ${id[1] === '+' ? '+' : '−'}` : `${ctx === 'bench' ? (id.startsWith('B1') ? 'A' : 'B') : id.slice(0, -1)} ${id.endsWith('+') ? '+' : '−'}`;
      const l = this._addLabel(m, `@${nice}`, V(0, 0.09, 0), 'lbl lbl-term');
      this.wiring[ctx].terminals[id] = { mesh: m, label: l };
    };
    for (const id of BENCH_MODULE_IDS) {
      const mod = this.benchModules[id];
      mkTerm('bench', `${id}+`, mod.group, mod.posAnchor.position.clone(), true);
      mkTerm('bench', `${id}-`, mod.group, mod.negAnchor.position.clone(), false);
    }
    mkTerm('bench', 'L+', this.bench, this.benchDisplayPos.pos, true);
    mkTerm('bench', 'L-', this.bench, this.benchDisplayPos.neg, false);
    for (const id of ROOF_MODULE_IDS) {
      const mod = this.roofModules[id];
      mkTerm('roof', `${id}+`, mod.group, mod.posAnchor.position.clone(), true);
      mkTerm('roof', `${id}-`, mod.group, mod.negAnchor.position.clone(), false);
    }
    const tp = (id) => this._ajbTips[id].clone().sub(this.combiner.position).add(V(0, -0.025, 0)); // on the input glands
    mkTerm('roof', 'L+', this.combiner, tp('L+'), true);
    mkTerm('roof', 'L-', this.combiner, tp('L-'), false);
    this.setWiringEnabled('bench', false);
    this.setWiringEnabled('roof', false);
  }

  /** World-space corner points for a roof cable between two terminals (module tails or AJB glands). */
  _roofCablePath(a, b, k) {
    const w = this.wiring.roof;
    this.rackTilt.updateMatrixWorld(true);
    const TW = this.rackTilt.matrixWorld, AW = this.rackAz.matrixWorld;
    const tiltInv = TW.clone().invert();
    const world = (id) => w.terminals[id].mesh.getWorldPosition(V(0, 0, 0));
    const isMod = (id) => !id.startsWith('L');
    const yR = this.railY - 0.02 - 0.0065 - k * 0.0095; // under the upper rail, one lane per cable
    const zR = -0.5;
    const toW = (p, M) => p.clone().applyMatrix4(M);
    // module end (tilt space): tail → onto the rail
    const modLeg = (id) => {
      const p = world(id).applyMatrix4(tiltInv);
      return [p, V(p.x, yR, p.z + 0.08), V(p.x, yR, zR)];
    };
    if (isMod(a) && isMod(b)) {
      const A = modLeg(a), B = modLeg(b).reverse();
      return [...A, ...B].map((p) => toW(p, TW));
    }
    if (!isMod(a) && !isMod(b)) return [world(a), world(b)];
    const [mid, lid] = isMod(a) ? [a, b] : [b, a];
    // rail → west purlin → down the west leg → over the ballast → up into the AJB gland from below
    const xP = -1.9 - 0.031 - k * 0.0095;
    const PY = this.railY - 0.045;
    const tiltPts = [...modLeg(mid), V(xP, yR, zR), V(xP, PY, zR), V(xP, PY, -0.07)].map((p) => toW(p, TW));
    const tip = world(lid).add(V(0, 0.025, 0)).applyMatrix4(AW.clone().invert());
    const P = RACK_PIVOT_HEIGHT - RACK_DECK;
    const xl = -1.9 - 0.036 - k * 0.0095, yb = 0.168 + k * 0.0095;
    const azPts = [V(xl, P - 0.09, -0.04), V(xl, yb, -0.04), V(-2.18 - k * 0.0095, yb, -0.04), V(-2.18 - k * 0.0095, yb, tip.z), V(tip.x, yb, tip.z), tip].map((p) => toW(p, AW));
    const pts = [...tiltPts, ...azPts];
    return isMod(a) ? pts : pts.reverse();
  }

  setWiringEnabled(ctx, on) {
    const w = this.wiring[ctx];
    w.enabled = on;
    for (const t of Object.values(w.terminals)) { t.mesh.visible = on; t.label.visible = on; }
    w.cables.visible = ctx === 'bench' ? true : on;
  }

  setWiringSelected(ctx, termId) {
    const w = this.wiring[ctx];
    w.selected = termId;
    for (const [id, t] of Object.entries(w.terminals)) t.mesh.material.emissiveIntensity = id === termId ? 1.2 : 0;
  }

  /** Rebuild cable meshes for a wiring context from a connection list. */
  setConnections(ctx, connections, validStrings = null) {
    const w = this.wiring[ctx];
    const key = JSON.stringify(connections) + (ctx === 'roof' ? this._rackKey : '');
    if (w._key === key) return;
    w._key = key;
    for (const c of [...w.cables.children]) { w.cables.remove(c); c.traverse((o) => o.geometry?.dispose()); }
    this.pickables = this.pickables.filter((p) => !(p.userData.cable && p.userData.ctx === ctx));
    this.scene.updateMatrixWorld(true);
    connections.forEach(([a, b], idx) => {
      const pa = w.terminals[a].mesh.getWorldPosition(V(0, 0, 0));
      const pb = w.terminals[b].mesh.getWorldPosition(V(0, 0, 0));
      const mid = pa.clone().lerp(pb, 0.5);
      const sag = Math.min(0.35, pa.distanceTo(pb) * 0.25);
      mid.y -= sag;
      const positive = a.endsWith('+') || b.endsWith('+');
      let m;
      if (ctx === 'roof') {
        // dressed like an installer would: along the rail, down the purlin and leg, up into the AJB glands
        const CM = craftMats();
        m = run(this._roofCablePath(a, b, idx), 0.0045, positive ? CM.cableRed : CM.cableBlack, 0.035, 8);
        const tb = new Batch();
        for (const st of stations(m.userData.path, 0.3, 0.1)) tie(tb, st.p, st.t, 0.0045);
        m.add(tb.build('ties'));
      } else {
        const mat = new THREE.MeshStandardMaterial({ color: positive ? '#b8423a' : '#25282b', roughness: 0.55 });
        m = tube([pa, mid, pb], 0.012, mat, 24);
      }
      m.userData = { pick: `cable:${ctx}:${idx}`, cable: true, ctx };
      w.cables.add(m);
      this.pickables.push(m);
    });
  }

  // ---------------------------------------------------------------------------------- sun path
  _initSunPath() {
    const pts = [];
    for (let h = 6; h <= 18; h += 0.25) {
      const frac = (h - 6) / 12;
      const el = 60 * Math.sin(Math.PI * frac);
      const az = 90 + 180 * frac;
      const v = sunVector(el, az);
      pts.push(V(v.e * 14, v.u * 14, -v.n * 14));
    }
    this.sunPath = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: '#e9b54b', dashSize: 0.4, gapSize: 0.25 }));
    this.sunPath.computeLineDistances();
    this.sunPath.visible = false;
    this.scene.add(this.sunPath);
  }

  // ---------------------------------------------------------------------------------- labels
  _addLabel(parent, key, pos, cls = 'lbl', pick, maxDist) {
    const o = label('', cls);
    if (maxDist) o.userData.maxDist = maxDist;
    o.userData.key = key;
    o.position.copy(pos);
    if (pick) {
      o.element.classList.add('lbl-btn');
      o.element.setAttribute('role', 'button');
      o.element.tabIndex = 0;
      const fire = () => this._emitPick(pick);
      o.element.addEventListener('click', fire);
      o.element.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fire(); } });
    }
    parent.add(o);
    (this._allLabels ||= []).push(o);
    if (this._t) this._labelText(o);
    return o;
  }

  /** Re-render label text in the current language. */
  setLabelText(t) {
    this._t = t;
    for (const o of this._allLabels || []) {
      const k = o.userData.key;
      this._labelText(o);
    }
  }

  /** Route stops are numbered pins from far away (no overlapping pills) and full names once the camera is close. */
  _labelText(o) {
    const k = o.userData.key;
    const text = k.startsWith('@') ? k.slice(1) : this._t(k);
    const route = o.element.classList.contains('lbl-route');
    const pin = route && o.userData.far !== false;
    o.element.textContent = pin ? text.split(' ')[0] : text;
    o.element.classList.toggle('pin', pin);
    if (route) o.element.setAttribute('aria-label', text);
  }

  // ---------------------------------------------------------------------------------- picking
  _bindPointer() {
    const el = this.renderer.domElement;
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let down = null;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const hits = ray.intersectObjects(this.pickables, false);
      for (const h of hits) {
        if (!this._visibleChain(h.object)) continue;
        if (h.object.userData.disabled) continue;
        const id = this._pickId(h);
        if (id && (!this.pickFilter || this.pickFilter(id))) { this._emitPick(id, h); return; }
      }
    });
    // double-click / double-tap: fly to the spot under the pointer and make it the orbit centre
    const focusAt = (cx, cy) => {
      const r = el.getBoundingClientRect();
      ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const hit = ray.intersectObjects(this.scene.children, true).find((h) => h.object.isMesh && this._visibleChain(h.object) && !h.object.userData.ghost && h.object.material?.visible !== false);
      if (hit) this.focusPoint(hit.point);
    };
    el.addEventListener('dblclick', (e) => focusAt(e.clientX, e.clientY));
    let lastTap = 0;
    el.addEventListener('pointerup', (e) => {
      if (e.pointerType !== 'touch') return;
      const now = performance.now();
      if (now - lastTap < 300) { focusAt(e.clientX, e.clientY); lastTap = 0; } else lastTap = now;
    });
    el.addEventListener('pointermove', (e) => {
      if (e.buttons) return;
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const hits = ray.intersectObjects(this.pickables, false);
      let ok = false;
      for (const h of hits) {
        if (!this._visibleChain(h.object) || h.object.userData.disabled) continue;
        const id = this._pickId(h);
        if (id && (!this.pickFilter || this.pickFilter(id))) { ok = true; }
        break;
      }
      el.style.cursor = ok ? 'pointer' : 'grab';
    });
  }

  _visibleChain(o) {
    while (o) { if (!o.visible) return false; o = o.parent; }
    return true;
  }

  _pickId(hit) {
    const o = hit.object;
    if (o.userData.hazard && this._hazardMode) return `hazard:${o.userData.hazard}`;
    if (o.isInstancedMesh && hit.instanceId != null) {
      const modId = o.name.split('.')[0];
      if (modId === 'INSPECT') return 'layer:cells';
      return `cell:${modId}:${hit.instanceId}`;
    }
    return o.userData.pick || null;
  }

  _emitPick(id, hit) { for (const cb of this.listeners.pick) cb(id, hit); }
  onPick(cb) { this.listeners.pick.push(cb); }
  setPickFilter(fn) { this.pickFilter = fn; }

  // ---------------------------------------------------------------------------------- outline
  highlight(ids = []) {
    const objs = [];
    for (const id of ids) {
      const o = this.resolve(id);
      if (o) objs.push(o);
    }
    this.outline.selectedObjects = objs;
  }

  /** Resolve semantic ids to scene objects (component:*, module:*, hazard:*, layer:*, route:*). */
  resolve(id) {
    const [kind, name] = id.split(':');
    if (kind === 'module') return (this.roofModules[name] || this.benchModules?.[name])?.group;
    if (kind === 'hazard') {
      const h = this.hazards[name];
      return h ? (h.resolveRoot ? h.resolveRoot() : h.root || h.marker) : null;
    }
    if (kind === 'layer') return this.inspectModule.layers[name];
    if (kind === 'component') {
      switch (name) {
        case 'module': return this.roofModules.M2.group;
        case 'mounting': return this.rackAz.children.find((c) => c.name === 'MNT.mountingStructure');
        case 'dccable': return this.routeGroup.children[0];
        case 'protection': return this.dcDoor.parent;
        case 'inverter': return this.equip.children.find((c) => c.children.some((k) => k.userData.pick === 'component:inverter'));
        case 'meter': return this.equip.children.find((c) => c.children.some((k) => k.userData.pick === 'component:meter'));
        case 'acdist': return this.equip.children.find((c) => c.children.some((k) => k.userData.pick === 'component:acdist'));
        case 'earthing': return this.earthing;
        case 'combiner': return this.combiner;
        case 'la': return this.lightningArrester;
        default: return null;
      }
    }
    if (kind === 'route') {
      switch (name) {
        case 'array': return this.rackTilt;
        case 'dc': return this.resolve('component:protection');
        case 'inverter': return this.resolve('component:inverter');
        case 'ac': return this.routeGroup.children[2];
        case 'building': return this.leds[0]?.parent;
        case 'grid': return this.resolve('component:meter');
        default: return null;
      }
    }
    if (kind === 'string') {
      const [a, b] = name === '1' ? ['M1', 'M2'] : ['M3', 'M4'];
      return [this.roofModules[a].group, this.roofModules[b].group];
    }
    if (kind === 'object' && name === 'tank') return this.tank;
    return null;
  }

  // ---------------------------------------------------------------------------------- camera
  static PRESETS = {
    intro: { pos: [34, 24, 44], target: [0, 0, 0] },
    site: { pos: [15, 11, 17], target: [-0.5, 0.5, 0] },
    array: { pos: [4.2, 4.2, 7.2], target: [0.4, 0.9, 0.4] },
    arrayB: { pos: [8.2, 4.2, 6.2], target: [4.2, 0.9, -0.5] },
    arrayClose: { pos: [1.4, 2.6, 3.4], target: [-1, 0.9, 0.5] },
    arrayBack: { pos: [0.6, 2.3, -3.6], target: [-0.5, 0.75, 0.2] },
    equipment: { pos: [-4.6, 2.6, 2.4], target: [-7.2, 1.4, -2.9] },
    shade: { pos: [3.5, 6.5, 9], target: [-1.6, 0.6, 1.2] },
    safety: { pos: [9.5, 11.5, 12.5], target: [0.6, 0, -0.4] },
    room: { pos: [9, -4.2, 15], target: [6, -5.2, 4.5] },
    route: { pos: [2.6, 7.6, 7.6], target: [-3.4, 0.7, -1.2] },
    mission: { pos: [7.4, 5.0, 7.4], target: [-2.4, 0.9, -1.0] },
    bench: { pos: [BENCH.x, BENCH.y + 2.6, BENCH.z + 4.6], target: [BENCH.x, BENCH.y + 1.3, BENCH.z] },
    inspect: { pos: [INSPECT.x + 3.3, INSPECT.y + 2.75, INSPECT.z + 2.9], target: [INSPECT.x, INSPECT.y + 1.8, INSPECT.z] },
    cell: { pos: [INSPECT.x + 4.0, INSPECT.y + 2.5, INSPECT.z + 3.6], target: [INSPECT.x + 4.85, INSPECT.y + 1.45, INSPECT.z] },
    tank: { pos: [-0.5, 4.5, 8], target: [-3.2, 1.2, 1.5] },
  };

  /** Playbook §7: the 3D scene follows the UI theme (background, fog, floor, grid). */
  setTheme(dark) {
    const bg = new THREE.Color(dark ? '#030c29' : '#e9f0fc');
    this._bg = bg;
    this.scene.background = bg;
    this.scene.fog = new THREE.Fog(bg, 60, 170);
    if (this._gridCanvas) {
      const g = this._gridCanvas.getContext('2d');
      g.fillStyle = dark ? '#071643' : '#dfe8f7';
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = dark ? '#2249ad' : '#a9c1ec';
      g.lineWidth = 4;
      g.strokeRect(0, 0, 256, 256); // edges tile into a continuous grid
      this._gridTex.needsUpdate = true;
    }
    this.hemi?.color.set(dark ? '#cfdcff' : '#ffffff');
    this.hemi?.groundColor.set(dark ? '#1b2a55' : '#9aa7bf');
  }

  focus(preset, duration = 1.2) {
    let p = World.PRESETS[preset];
    if (!p) {
      const obj = typeof preset === 'string' ? this.resolve(preset) : preset;
      const o = Array.isArray(obj) ? obj[0] : obj;
      if (!o) return;
      const bb = o.userData?.box ? o.userData.box.clone() : new THREE.Box3().setFromObject(o);
      const c = bb.getCenter(V(0, 0, 0));
      const size = Math.max(0.8, bb.getSize(V(0, 0, 0)).length());
      const dir = this.camera.position.clone().sub(this.controls.target).normalize();
      dir.y = Math.max(dir.y, 0.35);
      dir.normalize();
      p = { pos: c.clone().add(dir.multiplyScalar(size * 1.6 + 1.2)).toArray(), target: c.toArray() };
    }
    const from = { pos: this.camera.position.clone(), target: this.controls.target.clone() };
    const to = { pos: V(...p.pos), target: V(...p.target) };
    if (this.reducedMotion || duration <= 0) {
      this.camera.position.copy(to.pos);
      this.controls.target.copy(to.target);
      this._camTween = null;
      this.controls.enabled = true;
      return;
    }
    this._camTween = { from, to, start: performance.now(), duration };
    this.controls.enabled = false; // no user/damping input during the move (re-enabled when it ends)
    this._stopOrbitInertia();
  }

  /** Move the orbit centre to a world point and come closer (keeps the current viewing direction). */
  focusPoint(p, duration = 0.8) {
    const dir = this.camera.position.clone().sub(this.controls.target);
    const d = THREE.MathUtils.clamp(dir.length() * 0.5, 1.2, 8);
    dir.normalize();
    const key = `__pt`;
    World.PRESETS[key] = { pos: p.clone().addScaledVector(dir, d).toArray(), target: p.toArray() };
    this.focus(key, duration);
  }

  /**
   * Bring objects into view when the learner has to work with them: frame them if they are off-screen,
   * hidden behind the HUD edges or too small to tap comfortably.
   */
  ensureVisible(objs, { minFrac = 0.07 } = {}) {
    const list = (Array.isArray(objs) ? objs : [objs]).map((o) => (typeof o === 'string' ? this.resolve(o) : o)).filter(Boolean);
    if (!list.length || this._camTween) return;
    const bb = new THREE.Box3();
    for (const o of list) bb.expandByObject(o);
    if (bb.isEmpty()) return;
    const pts = [];
    for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) pts.push(V(x, y, z).project(this.camera));
    const c = bb.getCenter(V(0, 0, 0)).project(this.camera);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2;
    const offscreen = c.z > 1 || Math.abs(c.x) > 0.62 || Math.abs(c.y) > 0.75; // side panels / dock cover the edges
    if (offscreen || span < minFrac) this.focus(list.length === 1 ? list[0] : (() => { const g = new THREE.Object3D(); g.position.copy(bb.getCenter(V(0, 0, 0))); g.userData.box = bb; return g; })(), 0.9);
  }

  /** Drop any leftover orbit/zoom/pan momentum so it cannot nudge the camera after a scripted move. */
  _stopOrbitInertia() {
    const c = this.controls;
    c._sphericalDelta?.set(0, 0, 0);
    c._panOffset?.set(0, 0, 0);
    if (typeof c._scale === 'number') c._scale = 1;
  }

  // ---------------------------------------------------------------------------------- per-frame sync
  /**
   * Sync visuals with application state.
   * @param app {state, roof, bench, expected}
   */
  sync(app) {
    this._lastSyncApp = app;
    const { state, roof, bench } = app;
    const sim = state.sim;
    const sun = roof.sun;

    // Sun light & sky
    const v = sunVector(Math.max(sun.elevation, -4), sun.azimuth);
    const dir = V(v.e, v.u, -v.n).normalize();
    this.sunLight.position.copy(dir.clone().multiplyScalar(40));
    this.sunLight.target.position.set(0, 0, 0);
    this.sunDisc.position.copy(dir.clone().multiplyScalar(150));
    this.sunDisc.visible = sun.elevation > 0 && !state.overlays.thermal;
    this.sky.material.uniforms.sunPosition.value.copy(dir);
    const irr = sim.env.irradiance / 1000;
    const dayK = Math.max(0, Math.min(1, sun.elevation / 15));
    this.sunLight.intensity = 2.4 * irr * dayK;
    this.hemi.intensity = 0.25 + 0.38 * dayK * (0.55 + 0.45 * irr);
    const cloudiness = Math.max(0, Math.min(1, (1 - irr) * 1.6));
    this.cloudMat.opacity = 0.85 * cloudiness;
    this.clouds.visible = cloudiness > 0.02;
    this.sky.material.uniforms.turbidity.value = 4 + cloudiness * 14;
    this.sky.material.uniforms.rayleigh.value = 1.4 + cloudiness * 2;
    this.renderer.toneMappingExposure = 0.5 + 0.35 * dayK * (0.6 + 0.4 * irr);

    // Rack transforms (smooth movement about pivots)
    const site = RACK_SITES[sim.rack.site];
    this._rackTarget = { x: site.x, z: site.z, yaw: (180 - sim.rack.azimuth) * deg, tilt: sim.rack.tilt * deg };
    this._buildRoutes(sim.rack.site, sim.rack.azimuth);

    // Module visual states
    const xray = state.overlays.xray;
    const thermal = state.overlays.thermal;
    const hl = state.cellHighlight || null; // {modules:[ids], cell?:{module,index}}
    const bypassBy = {};
    for (const s of roof.strings) for (const b of s.bypassed) (bypassBy[b.module] ||= []).push(b.index);
    ROOF_MODULE_IDS.forEach((id, k) => {
      const mod = this.roofModules[id];
      const shade = roof.shade[k];
      const ms = sim.modules[id];
      mod.setXray(xray);
      mod.setThermal(thermal);
      mod.setSoiling(state.missionActive && !state.reveal.soiling ? ms.soiling * 0.25 : ms.soiling);
      mod.setBypass(xray ? bypassBy[id] || [] : []);
      mod.paintCells((c) => {
        if (thermal) {
          const tc = cellTemperature(sim, id, c, shade[c]);
          return thermalColor((tc - 15) / 70);
        }
        if (hl) {
          if (hl.cell && hl.cell.module === id && hl.cell.index === c) return new THREE.Color('#f2c052');
          if (hl.modules?.includes(id)) return new THREE.Color('#e9b54b').multiplyScalar(0.75);
        }
        if (xray) {
          const base = substringTint(c).clone();
          const sh = shade[c];
          const isBypassed = (bypassBy[id] || []).includes(substringOfCell(c));
          base.multiplyScalar(isBypassed ? 0.35 : 0.9);
          if (sh > 0) base.lerp(new THREE.Color('#1a1a22'), sh * 0.8);
          return base;
        }
        return CELL_BASE;
      });
    });
    // Open string evidence: disconnected connector on M3 negative, revealed after visual inspection
    const openRevealed = sim.openStrings.includes(1) && state.reveal.connector;
    const c3 = this.roofModules.M3.negAnchor.userData.connector;
    c3.position.x = this.roofModules.M3.negAnchor.position.x + (openRevealed ? -0.12 : 0);
    c3.material.color.set(openRevealed ? '#c7594d' : '#202326');

    // Inspection module
    this.inspectModule.setExplode(state.explode);
    for (const [k, l] of Object.entries(this.layerLabels)) l.visible = state.view === 'inspect' && state.explode > 0.4;
    this.cellSection.visible = state.view === 'inspect' && state.cellZoom;

    // Wiring visuals
    this._rackKey = `${sim.rack.tilt}|${sim.rack.azimuth}|${sim.rack.site}`;
    this.setConnections('bench', sim.benchWiring);
    this.setConnections('roof', sim.roofWiring);
    this.wiring.roof.cables.visible = state.wiringMode === 'roof' || state.showRoofCables;

    // Equipment displays
    this._drawInverter(roof, state);
    this._drawMeter(roof, state);
    this._drawBenchDisplay(bench, state);

    // Energy flow (state-dependent directional pulses)
    const flowOn = state.overlays.flow;
    const dcOn = flowOn && roof.dcW > 1;
    const acOn = flowOn && roof.acW > 1;
    this._flowOn = { dc: dcOn, ac: acOn };
    this.flowDC?.forEach((m) => { m.visible = dcOn; });
    this.flowAC?.forEach((m) => { m.visible = acOn; });
    this.flowSpeed = { dc: dcOn ? 0.3 + roof.dcW / 1000 : 0, ac: acOn ? 0.3 + roof.acW / 1000 : 0 };
    this.applyBuild?.();

    // Building loads (ELE-13): lights & fans follow delivered AC power
    const acK = Math.min(1, roof.acW / 960);
    for (const l of this.leds) l.material.emissiveIntensity = 0.55 + 1.35 * acK;
    this.roomLight.intensity = 5 + 11 * acK;
    this.fanSpeed = 3 + 9 * acK;

    // Thermal camera look
    if (thermal) {
      this.scene.background = new THREE.Color('#120a24');
      this.hemi.intensity = 0.25;
      this.sunLight.intensity *= 0.2;
    } else {
      this.scene.background = this._bg;
    }

    // Orientation aids
    const showOrient = !!state.showOrientationAids;
    this.compass.visible = showOrient;
    this.sunPath.visible = showOrient || !!state.showSunPath;
    this.normalLine.visible = showOrient;
    this.rayLine.visible = showOrient && sun.elevation > 0;
    if (this.rayLine.visible) {
      const c = V(site.x, RACK_PIVOT_HEIGHT, site.z);
      this.rayLine.geometry.setFromPoints([c, c.clone().add(dir.clone().multiplyScalar(7))]);
    }
    this.needleRoot.rotation.y = (180 - sim.rack.azimuth) * deg;
    this.ghost.visible = !!state.ghost;
    if (state.ghost) {
      const gs = RACK_SITES[state.ghost.site || 'A'];
      this.ghost.position.set(gs.x, 0, gs.z);
      this.ghost.rotation.y = (180 - state.ghost.azimuth) * deg;
      this.ghostTilt.rotation.x = state.ghost.tilt * deg;
    }
    this._lift.target = state.liftModule ? 0.3 : 0;

    // Route labels (scene 12)
    this._showRouteLabels = !!state.showRouteLabels;
    for (const l of Object.values(this.routeLabels)) l.visible = this._showRouteLabels;
    this.labels.room.visible = this._showRouteLabels;
    this.labels.tank.visible = !!state.showTankLabel;

    // Hazards
    this.hazardMarkersVisible(!!state.hazardMode, state.progress.hazards || []);
    this.dcDoor.rotation.y = state.cabinetClosed ? 0 : -1.1;
  }

  _drawInverter(roof, state) {
    const { ctx, tex } = this.invDisplay;
    const key = `${roof.inverterState}|${Math.round(roof.acW)}|${Math.round(roof.dcV)}|${state.lang}|${state.reveal.inverterCode}`;
    if (this._invKey === key) return;
    this._invKey = key;
    ctx.fillStyle = '#0e1a14';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#7dffb0';
    ctx.font = 'bold 22px ui-monospace, monospace';
    const st = roof.inverterState;
    const status = { running: 'RUN', fault: 'FAULT', out_of_window: 'LOW DC V', over_voltage: 'DC OVER-V', no_input: 'NO DC', idle: 'IDLE' }[st];
    ctx.fillStyle = st === 'running' ? '#7dffb0' : '#ff8a7a';
    ctx.fillText(status, 14, 34);
    ctx.fillStyle = '#7dffb0';
    ctx.font = 'bold 40px ui-monospace, monospace';
    ctx.fillText(`${Math.round(roof.acW)} W`, 14, 88);
    ctx.font = '20px ui-monospace, monospace';
    ctx.fillText(`DC ${roof.dcV.toFixed(1)} V`, 14, 122);
    if (st === 'fault' && state.reveal.inverterCode) { ctx.fillStyle = '#ff8a7a'; ctx.fillText('ERR E-07 AC', 14, 150); }
    this.invLed.material.color.set(st === 'running' ? '#3fbf6f' : st === 'fault' ? '#c7594d' : '#e9b54b');
    tex.needsUpdate = true;
  }

  _drawMeter(roof, state) {
    const { ctx, tex } = this.meterDisplay;
    const key = `${Math.round(roof.acW)}|${state.energyKWh.toFixed(3)}`;
    if (this._meterKey === key) return;
    this._meterKey = key;
    ctx.fillStyle = '#b9d3b0';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#16210f';
    ctx.font = 'bold 34px ui-monospace, monospace';
    ctx.fillText(`${state.energyKWh.toFixed(3)} kWh`, 12, 52);
    ctx.font = '26px ui-monospace, monospace';
    ctx.fillText(`${Math.round(roof.acW)} W`, 12, 100);
    tex.needsUpdate = true;
  }

  _drawBenchDisplay(bench) {
    const { ctx, tex } = this.benchDisplay;
    const key = bench ? `${bench.dcV.toFixed(2)}|${bench.dcI.toFixed(2)}|${bench.topologyCode}` : 'none';
    if (this._benchKey === key) return;
    this._benchKey = key;
    ctx.fillStyle = '#0d1520';
    ctx.fillRect(0, 0, 320, 200);
    ctx.fillStyle = '#9fd3ff';
    ctx.font = 'bold 18px ui-monospace, monospace';
    ctx.fillText('VIRTUAL MEASUREMENT', 14, 28);
    ctx.font = 'bold 34px ui-monospace, monospace';
    const vv = bench?.valid ? bench.dcV : 0;
    const ii = bench?.valid ? bench.dcI : 0;
    ctx.fillText(`${vv.toFixed(1)} V`, 14, 78);
    ctx.fillText(`${ii.toFixed(2)} A`, 14, 124);
    ctx.fillText(`${(vv * ii).toFixed(0)} W`, 14, 170);
    ctx.font = '14px ui-monospace, monospace';
    ctx.fillStyle = '#87a8bf';
    ctx.fillText('MPP @ 1000 W/m², 25°C', 160, 190);
    tex.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------- loop
  _frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time += dt;
    // camera tween
    if (this._camTween) {
      const tw = this._camTween;
      tw.t = Math.min(1, (performance.now() - tw.start) / 1000 / tw.duration);
      const k = tw.t >= 1 ? 1 : tw.t < 0.5 ? 4 * tw.t ** 3 : 1 - (-2 * tw.t + 2) ** 3 / 2;
      this.camera.position.lerpVectors(tw.from.pos, tw.to.pos, k);
      this.controls.target.lerpVectors(tw.from.target, tw.to.target, k);
      if (tw.t >= 1) { this._camTween = null; this.controls.enabled = true; this._stopOrbitInertia(); }
    }
    // smooth rack motion about pivots
    if (this._rackTarget) {
      const a = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 6);
      const T = this._rackTarget;
      this.rackRoot.position.x += (T.x - this.rackRoot.position.x) * a;
      this.rackRoot.position.z += (T.z - this.rackRoot.position.z) * a;
      this.rackAz.rotation.y += (T.yaw - this.rackAz.rotation.y) * a;
      this.rackTilt.rotation.x += (T.tilt - this.rackTilt.rotation.x) * a;
      const moving = Math.abs(T.tilt - this.rackTilt.rotation.x) + Math.abs(T.yaw - this.rackAz.rotation.y) + Math.abs(T.x - this.rackRoot.position.x) > 1e-3;
      if (moving) this.wiring.roof._key = null; // cables follow the rack while it moves
      if (moving && this._lastSyncApp) this.setConnections('roof', this._lastSyncApp.state.sim.roofWiring);
    }
    // module lift (component inspection)
    this._lift.value += (this._lift.target - this._lift.value) * (this.reducedMotion ? 1 : 1 - Math.exp(-dt * 5));
    if (!this._buildAnims?.some((a) => a.o === this.roofModules.M2.group)) this.roofModules.M2.group.position.y = RACK_DECK + this._lift.value;
    // flows
    const anim = this.reducedMotion ? 0.25 : 1;
    this.flowDC?.forEach((m) => { m.material.map.offset.x -= dt * this.flowSpeed.dc * anim; });
    this.flowAC?.forEach((m) => { m.material.map.offset.x -= dt * this.flowSpeed.ac * anim; });
    for (const f of this.fans) f.rotation.y += dt * this.fanSpeed * anim;
    this.tickBuild?.(dt);
    // GLB extras (scene/dress.js): meter disc turns with delivered AC power; tracker follows the sun
    if (this.meterDisc) this.meterDisc.rotation.y += dt * this.fanSpeed * 0.8 * anim;
    // hazard markers bob
    for (const h of Object.values(this.hazards)) if (h.marker.visible) h.marker.rotation.y += dt * 1.5;
    // charge carriers (stylised)
    if (this.cellSection.visible) {
      for (const c of this.carriers) {
        const t = (this.time * 0.35 * anim + c.phase) % 1;
        c.photon.position.set(c.x, 1.1 - t * 0.7, c.z);
        c.photon.visible = t < 0.55;
        const s = Math.max(0, (t - 0.5) / 0.5);
        c.e.visible = c.h.visible = t >= 0.5;
        c.e.position.set(c.x, 0.415 + s * 0.26, c.z);
        c.h.position.set(c.x, 0.415 - s * 0.55, c.z);
      }
    }
    // distance-based label culling (keeps the wide views uncluttered)
    if (!this._lblTmp) this._lblTmp = V(0, 0, 0);
    for (const o of this._allLabels || []) {
      const md = o.userData.maxDist;
      if (o.visible && this._t && o.element.classList.contains('lbl-route')) {
        o.getWorldPosition(this._lblTmp);
        const far = this._lblTmp.distanceTo(this.camera.position) > 7.5;
        if (o.userData.far !== far) { o.userData.far = far; this._labelText(o); }
      }
      if (!md) continue;
      o.getWorldPosition(this._lblTmp);
      const d = this._lblTmp.distanceTo(this.camera.position);
      const a = !this.labelsOn && o.element.classList.contains('lbl-small') ? 0 : THREE.MathUtils.clamp((md - d) / (md * 0.15), 0, 1);
      if (o.userData.fade !== a) { o.userData.fade = a; o.element.style.opacity = a; o.element.style.visibility = a > 0 ? '' : 'hidden'; }
    }
    // during a scripted move the tween owns the camera (leftover orbit damping would make it wobble)
    if (this._camTween) this.camera.lookAt(this.controls.target);
    else this.controls.update();
    this.composer.render();
    this.labelRenderer.render(this.scene, this.camera);
  }
}

/** Authored illustrative cell temperatures for the thermal view (not a thermal calculation). */
export function cellTemperature(sim, moduleId, c, shade = 0) {
  let t = sim.env.cellTemp + (sim.env.irradiance / 1000) * 3 - shade * 4;
  const hot = sim.modules[moduleId].hotspotCell;
  if (hot != null) {
    const a = cellLocal(hot), b = cellLocal(c);
    const d = Math.hypot(a.x - b.x, a.z - b.z) / 0.158;
    t += 32 * Math.exp(-d * d * 0.6);
  }
  return t;
}
