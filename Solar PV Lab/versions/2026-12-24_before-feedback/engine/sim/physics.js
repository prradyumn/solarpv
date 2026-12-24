// The ONE place the app gets its physics from: A2's validated engine (engine/physics/index.js, pvlib golden tests).
// ?physics=shim swaps in the old stand-in (engine/sim/physics-shim.js) for testing only.
import * as engine from '../physics/index.js';

let impl = engine, name = 'engine';
if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('physics') === 'shim') {
  impl = await import('./physics-shim.js'); name = 'shim';
}
export const physicsName = name;
export const P = impl;
export const MODULE = impl.MODULE;
export const call = (fn, ...args) => impl[fn](...args);
