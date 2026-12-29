// The whole project as one JSON file: blocks, variables, board and circuit.
// Also what another program (LoopOS) reads through window.mloopProject.
// El proyecto completo en un archivo JSON, con el circuito.

import { DEFS } from './defs.js';
import { PARTS, terminalsOf } from './circuit/sim.js';

export const FORMAT = 'mloop-project';
export const VERSION = 1;
export const EXT = '.mloopproj';
export const MAX_SIZE = 2_000_000;

// An mLoop Model: just the circuit, and the program that goes with it
// Un modelo mLoop: el circuito y, si quiere, el programa que lo acompaña
export const MODEL_FORMAT = 'mloop-model';
export const MODEL_EXT = '.mloopm';

const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isPlain = v => ['string', 'number', 'boolean'].includes(typeof v) || v === null;
const values = (o, ok) => isObject(o) && Object.values(o).every(ok);
const need = (ok, what) => { if (!ok) throw new Error(what); };

function checkBlock(b, ids) {
  need(isObject(b) && DEFS.has(b.type), 'block type');
  need(/^b\d+$/.test(b.id) && !ids.has(b.id), 'block id');
  ids.add(b.id);
  need(values(b.args, v => isPlain(v) || Array.isArray(v) && v.every(isPlain)), 'block args');
  need(values(b.subs, v => !v || (checkBlock(v, ids), true)), 'block inputs');
  need(values(b.bodies, list => Array.isArray(list) && (list.forEach(x => checkBlock(x, ids)), true)), 'block body');
  need(b.n === undefined || Number.isInteger(b.n) && b.n >= 0 && b.n <= 100, 'block size');
  need(b.params === undefined || Array.isArray(b.params) && b.params.every(p => typeof p === 'string'), 'block params');
}

function checkCircuit(c) {
  need(isObject(c) && Array.isArray(c.parts) && Array.isArray(c.wires), 'circuit');
  const terms = new Set(), ids = new Set();
  for (const p of c.parts) {
    need(isObject(p) && Object.hasOwn(PARTS, p.type) && /^\w{1,40}$/.test(p.id) && !ids.has(p.id), 'part');
    ids.add(p.id);
    need(Number.isFinite(p.x) && Number.isFinite(p.y) && [0, 1, 2, 3].includes(p.rot), 'part position');
    const usual = PARTS[p.type].props ?? {};
    need(values(p.props, isPlain), 'part values');
    for (const [k, v] of Object.entries(usual)) {
      if (p.props[k] === undefined || k === 'down') continue;
      need(typeof p.props[k] === typeof v && (typeof v !== 'number' || Number.isFinite(p.props[k])), 'part value ' + k);
    }
    for (const t of terminalsOf({ ...p, props: { ...usual, ...p.props } })) terms.add(p.id + ':' + t.t);
  }
  for (const w of c.wires) {
    need(isObject(w) && /^\w{1,40}$/.test(w.id) && /^#[0-9a-f]{6}$/i.test(w.color), 'wire');
    need([w.a, w.b].every(r => isObject(r) && terms.has(r.p + ':' + r.t)), 'wire ends');
    need(w.bends === undefined || Array.isArray(w.bends) && w.bends.every(q => Number.isFinite(q?.x) && Number.isFinite(q?.y)), 'wire bends');
  }
}

// A clean copy of the project, or an Error saying what is wrong with it
export function readProject(input) {
  if (typeof input === 'string') {
    need(input.length <= MAX_SIZE, 'too big');
    input = JSON.parse(input);
  }
  need(isObject(input) && input.format === FORMAT, 'not a project');
  need(input.version === VERSION, 'version');
  const data = JSON.parse(JSON.stringify(input));
  need(typeof data.name === 'string', 'name');
  need(Array.isArray(data.stacks) && Array.isArray(data.vars) && data.vars.every(v => typeof v === 'string'), 'blocks');
  const ids = new Set();
  for (const s of data.stacks) {
    need(isObject(s) && Number.isFinite(s.x) && Number.isFinite(s.y) && Array.isArray(s.blocks) && s.blocks.length, 'stack');
    s.blocks.forEach(b => checkBlock(b, ids));
  }
  need(values(data.parts, v => values(v, isPlain)), 'board');
  checkCircuit(data.circuit);
  data.name = data.name.slice(0, 40);
  return data;
}

export function readModel(input) {
  if (typeof input === 'string') {
    need(input.length <= MAX_SIZE, 'too big');
    input = JSON.parse(input);
  }
  need(isObject(input) && input.format === MODEL_FORMAT, 'not a model');
  need(input.version === VERSION, 'version');
  const data = JSON.parse(JSON.stringify(input));
  need(typeof data.name === 'string', 'name');
  need(data.code === undefined || typeof data.code === 'string' && data.code.length <= 200000, 'code');
  checkCircuit(data.circuit);
  data.name = data.name.slice(0, 40);
  return data;
}
