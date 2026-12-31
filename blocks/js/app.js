// Puts everything together: project, code panel, console, simulator and USB.
// Une todo: proyecto, código, consola, simulador y USB.

import { Editor } from './editor.js';
import { Palette, ORDER } from './palette.js';
import { Popups, el } from './popup.js';
import { Board, Sound } from './board.js';
import { Runner, MAX_CODE } from './runner.js';
import { reverse } from './reverse.js';
import { AirLink, Link, latest, firmware, newer, selfUpdates, goesBack } from './serialink.js';
import { EXAMPLES } from './examples.js';
import { WORDS } from './words.js';
import { blocksIn, read, withLibrary, write } from './convert.js';
import { DEFS, keepIds } from './defs.js';
import { BUILTINS, LangError } from './lang.js';
import { forgetWidths } from './view.js';
import { Canvas } from './circuit/canvas.js';
import { Bench } from './circuit/bench.js';
import { CIRCUITS } from './circuit/examples.js';
import { TEMPLATES } from './templates.js';
import { CIRCUIT_WORDS } from './circuit/words.js';
import { circuitFor } from './circuit/build.js';
import { planOf } from './board.js';
import { OPEN } from './runner.js';
import { FORMAT, VERSION, EXT, MAX_SIZE, readProject, MODEL_FORMAT, MODEL_EXT, readModel } from './project.js';

const $ = id => document.getElementById(id);
for (const l of Object.keys(CIRCUIT_WORDS)) Object.assign(WORDS[l], CIRCUIT_WORDS[l]);
const store = { // private windows may not have it
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* full or blocked */ } },
};
let lang = store.get('coki-lang') ?? (navigator.language?.startsWith('es') ? 'es' : 'en');
if (!WORDS[lang]) lang = 'es';
const t = (key, data = {}) => String(WORDS[lang][key] ?? key).replace(/\{(\w+)\}/g, (_, k) => data[k] ?? '');

const sound = new Sound();
const popups = new Popups(t, () => lang, hz => sound.note(hz));
let program = { text: '', lines: [], problems: [] };
let broken = null; // the code panel has an error: { line, text }
let loading = false;

// ---- Workspace, palette and board ----

const editor = new Editor($('space'), {
  t, lang: () => lang, close: () => popups.close(), say: s => popups.say(s), speak: s => popups.speak(s),
  menu: (...a) => popups.menu(...a), pins: (...a) => popups.pins(...a), color: (...a) => popups.color(...a),
  piano: (...a) => popups.piano(...a), ask: (...a) => popups.ask(...a),
}, {
  change: () => { compile(); palette.render(); save(); },
  draw: () => { $('hint').hidden = editor.stacks.length > 0; lit = new Set(); if (failed) editor.geo.get(failed)?.el.classList.add('failed'); },
  move: () => { editor.typing?.place(); },
  select: id => paint(id),
  run: () => toggle(),
  want: kind => {
    popups.say(t(kind === 'bool' ? 'wantBool' : 'wantList'));
    palette.show(kind === 'bool' ? 5 : 1);
  },
  showCode: id => {
    showTab('code');
    const line = program.lines.indexOf(id);
    if (line < 0) return;
    paint(id);
    $('code').querySelector('.paper').scrollTo({ top: Math.max(0, (line - 4) * 20), behavior: 'smooth' });
  },
});
const palette = new Palette({ rail: $('rail'), list: $('pieces'), search: $('find'), editor, t, lang: () => lang });
const runner = new Runner({ text: s => listen(s), frame, end });
const board = new Board($('board'), runner, { t, lang: () => lang, menu: (...a) => popups.menu(...a), sound }, () => {
  board.plan(editor.stacks);
  save();
});

// ---- Circuit / circuito ----

let view = 'blocks';
const benchHost = el('div', { className: 'bench-host' });
const canvas = new Canvas(benchHost, $('parts'), { t, say: s => popups.say(s), unsay: s => popups.unsay(s) }, { change: circuitChanged, poke: () => {}, send: (part, text) => {
  if (!text.trim()) return false;
  if (runner.running && bench.phone(part, text)) { plain(`${t('phone')}: ${text}\n`); return true; }
  popups.say(t('phoneOff'));
  return false;
} });
const bench = new Bench(canvas, runner, sound, {
  message: (part, id) => { if (id !== 'reverse') say(`${t('c_' + canvas.part(part)?.type)}: ${t('w_' + id)}`, id !== 'ground'); },
  tick: () => {},
  reply: text => plain(`Pico > ${t('phone')}: ${text.trim()}\n`),
});
const partsButton = el('button', { type: 'button', className: 'parts-open-button', onclick: () => document.body.classList.toggle('parts-open') });
benchHost.append(partsButton);
// Offered while the canvas is empty: the parts the program needs, already wired
const buildButton = el('button', { type: 'button', className: 'build-button', onclick: () => build() });
benchHost.append(buildButton);
function build() {
  canvas.load(circuitFor(planOf(editor.stacks)), { keep: true });
  requestAnimationFrame(() => canvas.fit());
}

// The canvas is the workspace in the circuit view and a small window in the other
function placeBench() {
  const circuit = view === 'circuit', both = view === 'both', small = view === 'blocks' && !canvas.empty && !!canvas.pico;
  const home = circuit ? $('bench-slot') : small || both ? $('board') : null;
  if (benchHost.parentNode !== home) {
    if (home) home.append(benchHost);
    else benchHost.remove();
    canvas.wantFit = true;
    requestAnimationFrame(() => canvas.fit());
  }
  benchHost.classList.toggle('small', small);
  $('board').classList.toggle('mine', small || both);
  buildButton.hidden = !canvas.empty;
  if (circuit || both) benchHost.append(board.tools);
  else $('board').prepend(board.tools);
  board.tools.hidden = (circuit || both) && !canvas.pico; // step by step and sound are for the Pico
}
function setView(next) {
  view = next;
  document.body.dataset.view = view;
  document.body.classList.remove('palette-open', 'parts-open');
  for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.view === view);
  store.set('mloop-view', view);
  showSide(view === 'circuit' ? 'code' : 'board'); // the side panel, not the phone tab
  const tab = document.body.dataset.tab;
  showTab(tab === 'board' && view === 'circuit' ? 'blocks' : tab, { side: false });
  placeBench();
}
function circuitChanged() {
  placeBench();
  if (!loading) save();
}
const circuitRuns = () => !canvas.empty && (view !== 'blocks' || !!canvas.pico);
function stopAll() {
  const only = bench.running && !runner.running;
  runner.stop();
  bench.stop();
  board.off();
  glow(new Set());
  if (only) say(t('stopped'));
  buttons();
}

// ---- Program / programa ----

function compile() {
  program = write(editor.stacks);
  editor.setProblems(program.problems.map(p => ({ id: p.id, text: t('p_' + p.key, p) })));
  board.plan(editor.stacks);
  if (!loading) {
    broken = null;
    $('text').value = program.text;
  }
  failed = null;
  paint();
}

// Typed code becomes blocks / el código escrito se vuelve bloques
let typing = 0;
function fromText() {
  clearTimeout(typing);
  typing = 0;
  const text = $('text').value;
  if (text === program.text) { broken = null; paint(); return; }
  try {
    const { stacks } = read(withLibrary(text));
    broken = null;
    loading = true;
    editor.load(stacks, { keep: true });
  } catch (e) {
    if (!(e instanceof LangError)) throw e;
    broken = { line: e.line, text: t('err_' + e.key) };
  } finally { loading = false; }
  paint();
}
$('text').addEventListener('input', () => {
  clearTimeout(typing);
  typing = setTimeout(fromText, 350);
  paint();
});
$('text').addEventListener('blur', () => {
  if (typing) fromText();
  if (!broken && $('text').value !== program.text) { $('text').value = program.text; paint(); } // tidy
});
$('text').addEventListener('keydown', e => {
  if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault();
    document.execCommand('insertText', false, '    '); // keeps the undo of the text box
  } else if (e.key === 'Escape') $('text').blur();
});
document.addEventListener('selectionchange', () => {
  if (document.activeElement !== $('text') || broken || $('text').value !== program.text) return;
  const line = $('text').value.slice(0, $('text').selectionStart).split('\n').length;
  const id = program.lines[line];
  if (id && id !== editor.sel?.id) { editor.select(id); editor.reveal(id); }
});

const TOKENS = /(\/\/[^\n]*|#[^\n]*)|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|\b(0x[\da-f_]+|0b[01_]+|\d[\d_]*(?:\.\d+)?)\b|\b(let|fn|if|else|loop|repeat|while|for|in|step|return|break|continue|try|catch|throw|pio|and|or|not|true|false|nil|match)\b|([A-Za-z_][\w.]*)(?=\s*\()/gi;
function paint(id = editor.sel?.id) {
  const text = $('text').value, same = text === program.text;
  const color = new Map([...editor.all()].map(b => [b.id, DEFS.get(b.type).cat]));
  const rows = text.split('\n').map((line, i) => {
    const row = el('span', { className: 'row' }), at = same ? program.lines[i + 1] : null;
    const n = el('span', { className: 'ln' + (at && color.has(at) ? ' c' + color.get(at) : '') }, String(i + 1));
    row.append(n);
    if (at && at === id) row.classList.add('here');
    if (broken?.line === i + 1) row.classList.add('err');
    let last = 0;
    for (const m of line.matchAll(TOKENS)) {
      row.append(line.slice(last, m.index));
      const kind = m[1] ? 'note' : m[2] ? 'str' : m[3] ? 'num' : m[4] ? 'word' : BUILTINS.has(m[5]) ? 'call' : '';
      row.append(kind ? el('span', { className: 'k-' + kind }, m[0]) : m[0]);
      last = m.index + m[0].length;
    }
    row.append(line.slice(last));
    return row;
  });
  $('paint').replaceChildren(...rows);
  $('wrong').textContent = broken ? t('lineError', broken) : '';
}

// ---- Console / consola ----

const out = $('out');
let rest = '';
function say(text, bad, go) {
  const line = el(go ? 'button' : 'span', { className: bad ? 'bad' : 'say', ...go && { type: 'button', onclick: go } }, text);
  if (out.lastChild && !out.textContent.endsWith('\n') && out.lastChild.nodeType === 3) out.append('\n');
  out.append(line);
  trim();
}
function trim() {
  const low = out.scrollHeight - out.scrollTop - out.clientHeight;
  while (out.childNodes.length > 1 && out.textContent.length > 20000) out.firstChild.remove();
  const first = out.firstChild;
  if (first?.nodeType === 3 && first.data.length > 20000) first.data = first.data.slice(-15000);
  if (low < 200 || document.activeElement !== out) out.scrollTop = out.scrollHeight;
}
function plain(text) {
  if (!text) return;
  if (out.lastChild?.nodeType === 3) out.lastChild.appendData(text);
  else out.append(text);
  trim();
}
// What the program shows, mixed with notes of the board ("\1name data")
function listen(chunk) {
  rest += chunk;
  let shown = '';
  for (;;) {
    const at = rest.indexOf('\x01');
    if (at < 0) { shown += rest; rest = ''; break; }
    shown += rest.slice(0, at);
    const end = rest.indexOf('\n', at);
    if (end < 0) { rest = rest.slice(at); break; }
    const [name, ...data] = rest.slice(at + 1, end).split(' ');
    rest = rest.slice(end + 1);
    const [kind, act] = name.split('_');
    if (['i2c', 'spi', 'uart'].includes(kind)) {
      if (bench.bus(kind, act, data)) continue;
      if (act === 'write') {
        const bytes = data.slice(1), ascii = kind === 'uart' && bytes.every(b => b === '...' || (parseInt(b, 16) > 31 && parseInt(b, 16) < 127) || b === '0a' || b === '0d');
        board.data(kind, data[0], ascii ? bytes.map(b => b === '...' ? '…' : String.fromCharCode(parseInt(b, 16))).join('').trim() : bytes.join(' '));
      }
    } else {
      plain(shown);
      shown = '';
      say(t('n_' + name, data));
    }
  }
  plain(shown.length > 20000 ? shown.slice(-15000) : shown);
}

// ---- Simulator / simulador ----

let lit = new Set(), failed = null;
function glow(ids) {
  for (const id of lit) if (!ids.has(id)) editor.geo.get(id)?.el.classList.remove('live');
  for (const id of ids) if (!lit.has(id)) editor.geo.get(id)?.el.classList.add('live');
  lit = ids;
}
function frame(view, at, line) {
  const now = view[at.time_ms], on = new Set();
  if (line) on.add(program.lines[line]);
  else {
    const here = program.lines[view[at.lines]]; // it may be waiting for a long time
    if (here && runner.running) on.add(here);
    for (let i = 1; i < program.lines.length; i++) {
      const ran = view[at.lines + i];
      if (ran && now - ran < 120 && program.lines[i]) on.add(program.lines[i]);
    }
  }
  glow(on);
  if (!bench.running) board.update(view, at);
}
function end({ error, line, detail, name }) {
  buttons();
  glow(new Set());
  if (!error) say(t(bench.running ? 'circuitOn' : 'done'));
  else if (error === 7) { say(t('stopped')); board.off(); }
  else {
    const [en, es] = name.split(' / '), id = program.lines[line];
    const what = (lang === 'es' ? es ?? en : en) + (detail ? ': ' + detail : '');
    failed = id;
    editor.geo.get(id)?.el.classList.add('failed');
    say(id ? what : t('lineError', { line, text: what }), true, id && (() => { showTab('blocks'); editor.select(id); editor.reveal(id); }));
    if (id) editor.reveal(id);
    board.off();
  }
}
function ready() { // the program to run or send, or null
  if (typing) fromText();
  if (broken) { showTab('code'); popups.say(t('fixFirst')); return null; }
  if (!program.lines.some(Boolean)) { popups.say(t('nothing')); return null; }
  if (new TextEncoder().encode(program.text).length > MAX_CODE) { popups.say(t('tooLong')); return null; }
  return program.text;
}
async function toggle() {
  if (runner.running || bench.running) return stopAll();
  if (typing) fromText();
  if (view === 'both' && canvas.empty) build(); // the canvas is the simulator here
  const circuit = circuitRuns();
  // With a circuit, the program only runs if there is a Pico and something to do
  const wants = !circuit || !!canvas.pico && (broken || program.lines.some(Boolean));
  const text = wants ? ready() : null;
  if (wants && !text) return;
  if (text && !Runner.works) return say(t('noShared'), true);
  sound.wake();
  failed = null;
  editor.render();
  out.replaceChildren();
  rest = '';
  canvas.cancelDraft();
  if (circuit) {
    board.off();
    runner.outside.fill(OPEN);
    bench.programmed = !!text;
  } else {
    board.forget();
    board.plan(editor.stacks);
    board.off();
    board.connect();
  }
  const starting = text && runner.start(text);
  if (circuit) bench.start();
  buttons();
  try { await starting; } catch { say(t('noEngine'), true); bench.stop(); buttons(); }
}

// ---- A real board over USB / una placa de verdad ----

// On a phone the console can be out of sight: show it over the page too
// En el celular la consola puede no verse: también sale encima
function note(text, bad) {
  say(text, bad);
  if (matchMedia('(max-width: 860px)').matches) popups.say(text);
}
let leaving = false; // the person asked to let go of the board
const link = new Link({
  text: plain,
  change: on => { if (!on && !leaving) note(t('unplugged')); },
});
const air = new AirLink({
  text: plain,
  change: on => { note(t(on ? 'airOn' : 'airOff')); },
});
// With internet, tell when the board is behind / avisa si hay uno nuevo
async function lookForUpdate() {
  if (!link.port) return;
  const [has, cloud] = [await link.version(), await latest()];
  if (cloud && (!has || newer(cloud.version, has))) note(t('rpNewer', { v: cloud.version }));
}
addEventListener('online', lookForUpdate);
async function send() {
  const text = ready();
  if (!text) return;
  if (air.port && !link.port) return upload(text, air);
  if (!Link.works) return help(t('usbTitle'), [el('p', {}, t('noUsb'))], null);
  if (link.port) return upload(text);
  const port = await link.known();
  if (port) return connect(text, port);
  help(t('usbTitle'), [
    el('p', {}, t('usbFirst')), el('p', {}, el('a', { className: 'go', href: 'mloop.uf2?v=serialink', download: 'mloop.uf2' }, t('usbFile'))), el('p', {}, t('usbThen')),
  ], [t('usbPick'), () => connect(text)]);
}
async function connect(text, port) {
  try { await link.open(port); } catch (e) {
    if (e.name !== 'NotFoundError') note(t('usbBusy'), true); // that one is "cancel"
    return;
  }
  await upload(text);
  return lookForUpdate();
}
async function upload(text, over = link) {
  $('send').disabled = true;
  $('send').textContent = t('sending');
  const wrong = await over.send(text).catch(() => 'deaf');
  $('send').disabled = false;
  $('send').textContent = t('send');
  if (wrong) note(t('usb_' + wrong), true);
  else note(t('sent'));
}
// RP I/O: stop, restart, reboot and update the board
async function rpio() {
  if (!link.port && !air.port) {
    const known = await link.known();
    if (!known) return wireless();
    try { await link.open(known); } catch { return wireless(); }
  }
  if (!link.port) {
    const cloud = await latest();
    const only = help('RP I/O', [
      el('p', {}, t('airOn')),
      el('div', { className: 'orders' },
        el('button', { type: 'button', onclick: () => { only.close(); air.stop().then(() => note(t('rpStopped')), () => note(t('usb_deaf'), true)); } }, t('rpStop')),
        cloud?.bin && el('button', { type: 'button', onclick: () => { only.close(); updateOverAir(cloud); } }, t('rpUpdate')),
        el('button', { type: 'button', onclick: () => { only.close(); air.close(); } }, t('airLeave'))),
    ], null);
    return;
  }
  const has = await link.version();
  const cloud = await latest();
  const order = (name, done) => async () => {
    box.close();
    if (await link.order(name)) note(t(done));
    else note(t('rpOld'), true);
  };
  const item = (text, run) => el('button', { type: 'button', onclick: run }, t(text));
  const box = help('RP I/O', [
    el('p', {}, has ? t('rpHas', { v: has }) : t('rpOld')),
    el('p', {}, !cloud ? t('rpOffline') : has && !newer(cloud.version, has) ? t('rpCurrent') : t('rpNewer', { v: cloud.version })),
    el('div', { className: 'orders' },
      item('rpStop', has ? order('stop', 'rpStopped') : () => { box.close(); link.stop(); }),
      has && item('rpRestart', order('restart', 'rpRestarted')),
      has && item('rpReboot', order('reboot', 'rpRebooted')),
      cloud && item('rpUpdate', () => { box.close(); update(has, cloud); }),
      item('rpFree', () => { box.close(); free(); }),
      item('airTitle', () => { box.close(); wireless(); })),
    el('details', {}, el('summary', {}, t('rpMore')),
      el('div', { className: 'orders' },
        item('rpReverse', () => { box.close(); if (invert()) send(); }),
        goesBack(has) && item('rpBack', () => { box.close(); goBack(); }))),
  ], null);
}
async function update(has, cloud) {
  if (selfUpdates(has) && cloud.bin) return help(t('rpUpdate'), [
    el('p', {}, t(has === cloud.version ? 'rpSame' : 'rpNew', { v: cloud.version })),
    el('p', {}, t('rpSelf')),
  ], [t('rpUpdate'), () => updateOverLink(cloud)]);
  // An old firmware cannot be told to reboot: hold BOOTSEL instead
  const alone = !!has && await link.order('bootsel');
  help(t('rpUpdate'), [
    el('p', {}, t(has === cloud.version ? 'rpSame' : 'rpNew', { v: cloud.version })),
    el('p', {}, t(alone ? 'rpDrive' : 'rpHold')),
    el('p', {}, el('a', { className: 'go', href: `${cloud.file}?v=${cloud.version}`, download: 'mloop.uf2' }, t('usbFile'))),
  ], window.showSaveFilePicker && [t('rpCopy'), () => copyFirmware(cloud)]);
}
async function updateOverLink(cloud) {
  try {
    const image = await firmware(cloud.bin);
    const wrong = await link.update(image, p => {
      $('rpio').textContent = `${p} %`;
      if (matchMedia('(max-width: 860px)').matches) popups.say(`${t('rpUpdate')}: ${p} %`);
    });
    if (wrong) return note(t('rpFailed'), true);
    await comeBack('rpUpdated');
  } catch { note(t('rpFailed'), true); }
  finally { $('rpio').textContent = 'RP I/O'; }
}
// By Bluetooth it takes a few minutes; the board checks it before installing
function updateOverAir(cloud) {
  help(t('rpUpdate'), [el('p', {}, t('airUpdate', { v: cloud.version }))], [t('rpUpdate'), async () => {
    try {
      const wrong = await air.update(await firmware(cloud.bin), p => {
        $('rpio').textContent = `${p} %`;
        if (matchMedia('(max-width: 860px)').matches) popups.say(`${t('rpUpdate')}: ${p} %`);
      });
      if (wrong) return note(t('airUpdFail'), true);
      await air.close(); // the module must be free when the board starts again
      note(t('airUpdated', { v: cloud.version }));
    } catch { note(t('airUpdFail'), true); }
    finally { $('rpio').textContent = 'RP I/O'; }
  }]);
}
// Lets go of the board, so a game or another program can read it
// Suelta la placa para que la lea otro programa
async function free() {
  leaving = true;
  await link.close();
  leaving = false;
  note(t('rpFreed'));
}
// «Callback»: the program the other way round
function invert() {
  const turned = reverse(program.text);
  if (turned === null) { say(t('noReverse'), true); return false; }
  openCode(turned, $('name').value, { quiet: true, circuit: 'keep' });
  say(t('reversed'));
  return true;
}
// The board installs and reboots; then open it again
async function comeBack(done) {
  note(t('rpInstalling'));
  await new Promise(go => setTimeout(go, 4000));
  await link.close();
  const port = await link.known();
  if (!port) return note(t('rpReplug'), true);
  await link.open(port);
  note(t(done, { v: await link.version() ?? '?' }));
}
async function goBack() {
  try {
    const wrong = await link.rollback();
    if (wrong) return note(t(wrong === 'none' ? 'rpNoBack' : 'rpFailed'), true);
    await comeBack('rpBacked');
  } catch { note(t('rpFailed'), true); }
}
async function copyFirmware(cloud) {
  try {
    const file = await showSaveFilePicker({ suggestedName: 'mloop.uf2' }); // on the RPI-RP2 drive
    const data = await firmware(cloud);
    const out = await file.createWritable();
    await out.write(data);
    await out.close();
    note(t('rpCopied'));
  } catch (e) { if (e.name !== 'AbortError') note(t('rpCopyFailed'), true); }
}
// Wireless SeriaLink: how to wire it, set the key and connect
// Guía corta: cables, clave y conexión
function wireless() {
  const key = el('input', { type: 'text', maxLength: 15, value: store.get('mloop-air-key') ?? '', 'aria-label': t('airKey'), autocomplete: 'off', spellcheck: false });
  const good = () => {
    const value = key.value.trim();
    if (!/^[A-Za-z0-9]{4,15}$/.test(value)) { note(t('airBadKey'), true); return null; }
    store.set('mloop-air-key', value);
    return value;
  };
  const enable = async () => { // over USB / por USB
    const value = good();
    if (!value) return;
    try {
      if (!link.port) await link.open(await link.known() ?? undefined);
      link.quiet = true;
      link.heard = '';
      await link.write('\x03');
      await link.until(/mloop> $/, 2000);
      await link.write(`:bt on ${value}\n`);
      const said = await link.until(/Bluetooth on|Key of|Flash error/, 3000);
      note(t(said === 'Bluetooth on' ? 'airSet' : 'airOld'), said !== 'Bluetooth on');
    } catch (e) { if (e.name !== 'NotFoundError') note(t('usbBusy'), true); }
    finally { link.quiet = false; }
  };
  // Takes the link away: GP0, GP1 and the module are the program's again
  const disable = async () => {
    try {
      if (!link.port) await link.open(await link.known() ?? undefined);
      link.quiet = true;
      link.heard = '';
      await link.write('\x03');
      await link.until(/mloop> $/, 2000);
      await link.write(':bt off\n');
      const said = await link.until(/Bluetooth off/, 3000);
      if (said) await air.close();
      note(t(said ? 'airGone' : 'airOld'), !said);
    } catch (e) { if (e.name !== 'NotFoundError') note(t('usbBusy'), true); }
    finally { link.quiet = false; }
  };
  // With no key typed, the Pico hands it over when BOOTSEL is pressed
  const join = async () => {
    const value = key.value.trim();
    if (value && !good()) return;
    air.key = value;
    try { await air.open(); } catch (e) { if (e.name !== 'NotFoundError') note(t('airFail'), true); return; }
    box.close();
    if (value) return;
    const wait = help(t('airTitle'), [el('p', {}, t('airPress'))], null);
    const got = await air.pair().catch(() => null);
    wait.close();
    if (got) { store.set('mloop-air-key', got); note(t('airPaired')); }
    else { note(t('airNoPair'), true); air.close(); }
  };
  const box = help(t('airTitle'), [
    el('ol', {}, ...['airStep1', 'airStep2', 'airStep3'].map(k => el('li', {}, t(k)))),
    el('label', { className: 'air-key' }, el('span', {}, t('airKey')), key),
    el('div', { className: 'orders' },
      Link.works && el('button', { type: 'button', className: 'line', onclick: enable }, t('airEnable')),
      AirLink.works && el('button', { type: 'button', className: 'line', onclick: join }, t('airConnect'))),
    el('p', {}, t('airOwn')),
    Link.works && el('div', { className: 'orders' }, el('button', { type: 'button', className: 'line', onclick: disable }, t('airDisable'))),
    el('p', {}, t(AirLink.works ? 'airNote' : 'airNoWeb')),
  ], null);
  // The factory key is only told over USB / la clave de fábrica solo sale por USB
  if (link.port) {
    link.quiet = true;
    link.heard = '';
    link.write(':bt\n').then(() => link.until(/clave: \w+\n/, 1500)).then(said => {
      if (said) key.value = said.slice(7).trim();
    }).finally(() => { link.quiet = false; });
  }
}

function help(title, body, action) {
  const box = el('dialog', { className: 'ask' }, el('h2', {}, title), ...body);
  const close = el('button', { type: 'button', onclick: () => box.close() }, t('close'));
  box.append(el('div', { className: 'row' }, close, action && el('button', { type: 'button', className: 'main', onclick: () => { box.close(); action[1](); } }, action[0])));
  box.onclose = () => box.remove();
  document.body.append(box);
  box.showModal();
  return box;
}

// ---- Projects / proyectos ----

const KEY = 'mloop-blocks';
let saving = 0;
function save() {
  clearTimeout(saving);
  saving = setTimeout(saveNow, 300);
}
function saveNow() {
  clearTimeout(saving);
  saving = 0;
  const now = stored();
  store.set(KEY, now);
  if (now !== announced && announced !== null) dispatchEvent(new CustomEvent('mloopproject:change', { detail: { name: $('name').value } }));
  if (announced !== null) announced = now;
}
let announced = null; // what was last announced; null until the page is ready
// A button held down is not part of the project
const stored = () => JSON.stringify({ name: $('name').value, stacks: editor.stacks, vars: editor.vars, parts: board.own, circuit: canvas.data() }, (k, v) => k === 'down' ? undefined : v);

// ---- The whole project / el proyecto completo ----

function exportProject() {
  if (typing) fromText();
  return { format: FORMAT, version: VERSION, ...JSON.parse(stored()) };
}
function putProject(data) {
  stopAll();
  popups.close();
  clearTimeout(typing);
  typing = 0;
  broken = null;
  $('name').value = data.name;
  board.own = structuredClone(data.parts);
  board.held.clear();
  for (const s of data.stacks) for (const b of blocksIn(s.blocks)) keepIds(Number(b.id.slice(1)));
  editor.load(structuredClone(data.stacks), { vars: [...data.vars] });
  canvas.load(data.circuit, { keep: true });
  compile();
  editor.fit();
  if (view === 'circuit') canvas.fit();
}
// Returns false and leaves the open project alone when the JSON is not one
function loadProject(input) {
  let data;
  try { data = readProject(input); } catch (e) { console.warn('mloop project:', e.message); return false; }
  document.activeElement?.blur(); // an open field belongs to the old project
  const before = exportProject();
  try { putProject(data); } catch (e) {
    console.warn('mloop project:', e);
    putProject(before);
    return false;
  }
  saveNow(); // at once, so no pending save writes over it
  return true;
}
function openCode(code, name, { quiet, circuit } = {}) {
  let stacks;
  try { ({ stacks } = read(withLibrary(code.replace(/\r\n?/g, '\n')))); } catch (e) {
    if (!(e instanceof LangError)) throw e;
    // It has an error: it stays in the code panel to be fixed
    showTab('code');
    $('text').value = code;
    fromText();
    $('name').value = name;
    return;
  }
  stopAll();
  board.own = {};
  board.held.clear();
  $('name').value = name;
  // 'auto': on a breadboard, from the pins the program uses
  if (circuit !== 'keep') {
    canvas.load(circuit === 'auto' ? circuitFor(planOf(stacks)) : circuit ?? { parts: [], wires: [] }, { keep: !quiet });
    requestAnimationFrame(() => canvas.fit());
  }
  editor.load(stacks, { vars: [] });
  editor.fit();
  if (!quiet) popups.say(t('replaced', { name }));
}
function download() {
  offer(program.text, 'text/plain', '.mloop');
}
function downloadProject() {
  offer(JSON.stringify(exportProject()), 'application/json', EXT);
}
function downloadModel() {
  if (typing) fromText();
  const model = { format: MODEL_FORMAT, version: VERSION, name: $('name').value, code: program.text, circuit: JSON.parse(canvas.snapshot()) };
  offer(JSON.stringify(model, null, 1), 'application/json', MODEL_EXT);
}
function openModel(text) {
  let model;
  try { model = readModel(text); } catch (e) { console.warn('mloop model:', e.message); return popups.say(t('badModel')); }
  if (model.code !== undefined) openCode(model.code, model.name, { quiet: true, circuit: 'keep' });
  setView('circuit');
  canvas.load(model.circuit, { keep: true });
  requestAnimationFrame(() => canvas.fit());
  popups.say(t('replaced', { name: model.name }));
}
function offer(content, type, ext) {
  const a = el('a', { href: URL.createObjectURL(new Blob([content], { type })), download: ($('name').value.trim() || t('noName')).replace(/[\\/:*?"<>|]+/g, ' ') + ext });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function openFile(file) {
  if (!file) return;
  if (file.name.toLowerCase().endsWith(MODEL_EXT)) {
    return file.size <= MAX_SIZE ? openModel(await file.text()) : popups.say(t('badModel'));
  }
  if (file.name.toLowerCase().endsWith(EXT)) {
    const ok = file.size <= MAX_SIZE && loadProject(await file.text());
    return popups.say(ok ? t('replaced', { name: $('name').value }) : t('badProject'));
  }
  const text = await file.text();
  if (file.size > 200000 || text.includes('\0')) return popups.say(t('notText'));
  openCode(text, file.name.replace(/\.\w+$/, ''), { circuit: 'keep' });
}
// The whole program travels in the link, after the "#": it reaches no server
const pack = async (data, way) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(way)).arrayBuffer());
async function copyLink() {
  const bytes = await pack(JSON.stringify({ n: $('name').value, c: program.text, k: canvas.empty ? undefined : canvas.data() }), new CompressionStream('deflate-raw'));
  const code = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const url = `${location.origin}${location.pathname}#p=${code}`;
  try { await navigator.clipboard.writeText(url); popups.say(t('linkCopied')); } catch { prompt(t('copyLink'), url); }
}
async function fromLink() {
  const m = location.hash.match(/^#p=([\w-]+)$/);
  if (!m) return false;
  try {
    const bytes = Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const { n, c, k } = JSON.parse(new TextDecoder().decode(await pack(bytes, new DecompressionStream('deflate-raw'))));
    history.replaceState(null, '', location.pathname);
    openCode(String(c), String(n).slice(0, 40), { quiet: true, circuit: k });
    return true;
  } catch { return false; }
}

// In "all" the canvas is undone when it was the last thing touched
let onBench = false;
addEventListener('pointerdown', e => {
  if (benchHost.contains(e.target) || $('parts').contains(e.target)) onBench = true;
  else if ($('space').contains(e.target) || $('palette').contains(e.target)) { onBench = false; document.body.classList.remove('parts-open'); }
}, true);
const history_ = () => view === 'circuit' || view === 'both' && onBench ? canvas : editor;
// Every example comes wired on a breadboard / todos con su protoboard
function openExample(e, more) {
  const made = CIRCUITS.find(c => c.project === e.id && !c.auto);
  openCode(e.code(lang), e[lang], { circuit: made ?? 'auto', ...more });
}
function openCircuit(c) {
  setView('circuit');
  openCode(c.code(lang), c[lang], { circuit: c.auto ? 'auto' : c });
  requestAnimationFrame(() => canvas.fit());
}
function openTemplate(p) {
  if (view === 'blocks') setView(wide.matches ? 'both' : 'circuit'); // the circuit is what changes
  openCode(p.code(lang), p[lang], { circuit: p });
}
function filesMenu() {
  popups.menu($('files'), [
    { text: t('newProject'), run: () => openCode('', t('noName')) },
    { text: t('templates'), run: () => popups.menu($('files'), TEMPLATES.map(p => ({ text: p[lang], run: () => openTemplate(p) }))) },
    { text: t('openFile'), run: () => $('file').click() },
    { text: t('saveFile'), run: download },
    { text: t('saveProject'), run: downloadProject },
    { text: t('saveModel'), off: canvas.empty, run: downloadModel },
    { text: t('copyLink'), run: copyLink },
    null,
    { text: t('examples'), run: () => popups.menu($('files'), EXAMPLES.map(e => ({ text: e[lang], run: () => openExample(e) }))) },
    { text: 'RP I/O', run: rpio },
    { text: t('reverse'), run: invert },
    { text: t('circuits'), run: () => popups.menu($('files'), CIRCUITS.map(c => ({ text: c[lang], run: () => openCircuit(c) }))) },
    { text: t('help'), run: () => help(t('help'), [el('dl', { className: 'keys' }, ...WORDS[lang].keys.flatMap(([k, what]) => [el('dt', {}, k), el('dd', {}, what)]))], null) },
    ...matchMedia('(max-width: 860px)').matches ? [
      null,
      { text: t('send'), run: send },
      { text: t('undo'), off: !history_().undos.length, run: () => history_().undo() },
      { text: t('redo'), off: !history_().redos.length, run: () => history_().redo() },
      { text: t('theme'), run: () => $('theme-toggle').click() },
      { text: t('otherLabel'), run: () => $('lang').click() },
      { text: t('apps'), run: () => setTimeout(() => $('cs-waffle-toggle')?.click()) },
    ] : [],
  ]);
}

// ---- Page / página ----

function buttons() {
  const on = runner.running || bench.running;
  $('run').innerHTML = `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="${on ? 'M1 1h10v10H1z' : 'M2 0L12 6L2 12z'}"/></svg>`;
  $('run').append(t(on ? 'stop' : 'run'));
  $('run').title = 'Ctrl/⌘ + Enter';
}
const slow = el('button', { type: 'button', 'aria-pressed': 'false' }), loud = el('button', { type: 'button', 'aria-pressed': 'true' });
slow.onclick = () => { runner.setSlow(!runner.slow); slow.setAttribute('aria-pressed', !!runner.slow); };
loud.onclick = () => { sound.on = !sound.on; loud.setAttribute('aria-pressed', sound.on); if (!sound.on) sound.quiet(); };
board.tools.append(slow, loud);
const panel = el('button', { type: 'button', id: 'rpio', onclick: rpio }, 'RP I/O');
$('clear').before(panel);

function showSide(tab) {
  for (const k of ['board', 'code']) {
    $(k).hidden = view !== 'both' && k !== tab; // "all" shows both at once
    $('tab-' + k).setAttribute('aria-selected', k === tab);
    $('tab-' + k).tabIndex = k === tab ? 0 : -1;
  }
}
function showTab(tab, { side = true } = {}) {
  if (side && tab !== 'blocks') showSide(tab);
  document.body.dataset.tab = tab;
  const current = view === 'circuit' && tab === 'blocks' ? 'circuit' : tab;
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-current', b.dataset.go === current);
}

function words() {
  document.documentElement.lang = lang;
  document.title = `${t('title')} — Coki Studios`;
  const text = { files: 'files', send: 'send', lang: 'other', 'tab-board': 'board', 'tab-code': 'code', 'console-title': 'console', clear: 'clear', hint: 'start' };
  for (const [id, key] of Object.entries(text)) $(id).textContent = t(key);
  slow.textContent = t('slow');
  loud.textContent = t('sound');
  const label = { undo: 'undo', redo: 'redo', less: 'zoomOut', more: 'zoomIn', fit: 'fit', lang: 'otherLabel', name: 'projectName', text: 'codeLabel', out: 'console', find: 'find', rail: 'categories', palette: 'blocks' };
  for (const [id, key] of Object.entries(label)) $(id).setAttribute('aria-label', t(key));
  for (const id of ['undo', 'redo', 'less', 'more', 'fit']) $(id).title = t(label[id]);
  editor.svg.setAttribute('aria-label', t('space'));
  $('find').placeholder = t('find');
  document.querySelector('.bin').textContent = t('bin');
  for (const b of document.querySelectorAll('.tabs button')) b.textContent = t(b.dataset.go);
  buttons();
  palette.drawRail();
  for (const b of $('views').children) b.textContent = t(b.dataset.view + 'View');
  $('views').setAttribute('aria-label', t('viewSwitch'));
  $('parts').setAttribute('aria-label', t('parts'));
  partsButton.textContent = t('parts');
  buildButton.textContent = t('buildIt');
  canvas.drawList();
  canvas.render();
  for (const b of document.querySelectorAll('.tabs button')) b.textContent = t(b.dataset.go === 'circuit' ? 'circuitView' : b.dataset.go);
}

$('run').onclick = toggle;
$('send').onclick = send;
$('files').onclick = filesMenu;
$('undo').onclick = () => history_().undo();
$('redo').onclick = () => history_().redo();
for (const b of $('views').children) b.onclick = () => setView(b.dataset.view);
$('less').onclick = () => editor.zoom(editor.k / 1.25);
$('more').onclick = () => editor.zoom(editor.k * 1.25);
$('fit').onclick = () => editor.fit();
$('clear').onclick = () => out.replaceChildren();
$('name').oninput = save;
$('name').onkeydown = e => { if (e.key === 'Enter') $('name').blur(); };
$('file').onchange = () => { openFile($('file').files[0]); $('file').value = ''; };
$('lang').onclick = () => {
  lang = lang === 'es' ? 'en' : 'es';
  store.set('coki-lang', lang);
  words();
  editor.render();
  palette.render();
  compile();
};
for (const k of ['board', 'code']) {
  $('tab-' + k).onclick = () => showTab(k);
  $('tab-' + k).onkeydown = e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    showTab(k === 'board' ? 'code' : 'board');
    $('tab-' + document.body.dataset.tab).focus();
  };
}
for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => {
  document.body.classList.remove('palette-open', 'parts-open');
  const go = b.dataset.go;
  if (go === 'circuit') { setView('circuit'); showTab('blocks'); return; }
  if (go !== 'code' && view === 'circuit') setView('blocks');
  showTab(go);
};
$('space').addEventListener('pointerdown', () => document.body.classList.remove('palette-open'), true);
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); openFile(e.dataTransfer.files[0]); } });
addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); editor.typing?.close(); return toggle(); }
  if (e.target.closest?.('input, textarea, dialog, .pop') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); $('find').focus(); $('find').select(); }
  if (/^\d$/.test(e.key) && ORDER.includes(Number(e.key))) palette.show(Number(e.key));
});
addEventListener('pagehide', () => {
  if (typing) fromText();
  if (saving) saveNow();
  runner.stop();
  bench.stop();
  link.close();
});

// ---- Start / inicio ----

document.body.dataset.view = view;
showTab('board');
showTab('blocks');
words();
const mine = JSON.parse(store.get(KEY) ?? 'null');
if (!await fromLink()) {
  if (mine?.stacks?.length) {
    $('name').value = mine.name ?? t('noName');
    board.own = mine.parts ?? {};
    for (const s of mine.stacks) for (const b of blocksIn(s.blocks)) keepIds(Number(b.id.slice(1)) || 0);
    editor.stacks = mine.stacks;
    editor.vars = mine.vars ?? [];
    editor.saved = editor.snapshot();
    editor.render();
    canvas.load(mine.circuit);
    compile();
  } else if (mine?.circuit?.parts?.length) {
    canvas.load(mine.circuit);
  } else openExample(EXAMPLES[0], { quiet: true });
}
editor.undos = [];
// Only now: loading earlier would be overwritten by the saved project
window.mloopProject = Object.freeze({ format: FORMAT, version: VERSION, extension: EXT, export: exportProject, load: loadProject });
announced = stored();
dispatchEvent(new CustomEvent('mloopproject:ready'));
for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.view === view);
// Wide screens start with everything in view
const wide = matchMedia('(min-width: 861px)');
const first = store.get('mloop-view') ?? (wide.matches ? 'both' : 'blocks');
if (wide.matches && first !== view) setView(first);
wide.addEventListener('change', () => { if (!wide.matches && view === 'both') setView('blocks'); });
for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.view === view);
placeBench();
palette.render();
editor.fit();
document.fonts?.ready.then(() => { forgetWidths(); editor.render(); palette.render(); });
