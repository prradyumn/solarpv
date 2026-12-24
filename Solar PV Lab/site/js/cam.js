// Camera helpers for the lesson flow: frame any set of lesson ids / boxes from a sensible side, staying clear of the cards.
import * as THREE from 'three';
import * as sc from './scene.js';
import { boxOf } from './extras.js';
export function frameIds(ids, { ms = 1100, az = 18, el = 30, k = 1.25 } = {}) {
  const b = new THREE.Box3(); ids.forEach(id => b.union(boxOf(id)));
  if (b.isEmpty()) return;
  const r = b.getSize(new THREE.Vector3()).length() / 2;                 // close-up factors are for small parts: a big box never sends the camera off the roof
  sc.lookAtBox(b, ms, az, el, Math.min(k, Math.max(1.05, 2.6 / Math.max(r, .4))));
}
export function frameBox(b, { ms = 1100, az = 18, el = 30, k = 1.25 } = {}) { if (!b || b.isEmpty()) return; const r = b.getSize(new THREE.Vector3()).length() / 2; sc.lookAtBox(b, ms, az, el, Math.min(k, Math.max(1.05, 2.6 / Math.max(r, .4)))); }
export function frameNodes(names, opts = {}) {
  const b = new THREE.Box3(); names.forEach(n => { const o = sc.node(n); if (o) b.union(new THREE.Box3().setFromObject(o)); });
  frameBox(b, opts);
}
