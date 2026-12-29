// The list of blocks on the left. The rail is a resistor: each band is a category.
// La lista de bloques; el riel es una resistencia y cada franja una categoría.

import { View, svg } from './view.js';
import { CATEGORIES, DEFS, PALETTE, argsOf, create, isSocket, kindOf } from './defs.js';
import { copy, describe } from './editor.js';
import { functionsOf, programsOf } from './convert.js';
import { el } from './popup.js';

export const ORDER = [4, 3, 6, 7, 5, 1, 9, 2, 8, 0];
// Shown under "more" / quedan bajo "más"
const MORE = new Set(`on_pin every_call every_id pin_off cancel for_step times each continue try throw
  pin_mode pwm_hz pwm_fine pwm_stop pin_drive pins_write micros pins_read yes_no round_n math minmax pick pi atan2 bits bit_not
  list_n range insert remove clear pop list_fn contains index_of slice
  write case split join_list replace ends convert code_value
  i2c_write i2c_read spi_open spi_write spi_transfer spi_read uart_ready watchdog feed reboot bootsel cpu_clock chip reg_write reg_read
  pio pio_set pio_out pio_in pio_mov pio_jmp pio_label pio_wait pio_pull pio_push pio_irq pio_nop pio_wrap pio_side
  pio_start pio_put pio_get pio_ready pio_exec pio_stop`.split(/\s+/));
export const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export class Palette {
  constructor({ rail, list, search, editor, t, lang }) {
    Object.assign(this, { rail, list, search, editor, t, lang, view: new View(), open: new Set() });
    search.addEventListener('input', () => this.render());
    search.addEventListener('keydown', e => {
      if (e.key === 'Escape') { search.value = ''; this.render(); editor.svg.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        const first = list.querySelector('.piece');
        if (e.key === 'Enter' && search.value) first?.click();
        else first?.focus();
        e.preventDefault();
      }
    });
    list.addEventListener('scroll', () => this.spy(), { passive: true });
    list.addEventListener('keydown', e => {
      const all = [...list.querySelectorAll('.piece,.make,.moreless')], i = all.indexOf(document.activeElement);
      const to = { ArrowDown: i + 1, ArrowUp: i - 1 }[e.key];
      if (i < 0 || to === undefined) return;
      e.preventDefault();
      if (to < 0) search.focus();
      else all[to]?.focus();
    });
    this.drawRail();
  }

  drawRail() {
    this.rail.replaceChildren(...ORDER.map(n => {
      const c = CATEGORIES[n];
      const b = el('button', { type: 'button', className: 'band c' + n, 'data-cat': n }, el('i'), el('span', {}, c[this.lang()]));
      b.onclick = () => this.show(n);
      return b;
    }));
    this.spy();
  }

  show(n) {
    if (this.search.value) { this.search.value = ''; this.render(); }
    document.body.classList.add('palette-open');
    const head = this.list.querySelector(`[data-head="${n}"]`);
    if (head) this.list.scrollTo({ top: head.offsetTop - this.list.offsetTop, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  spy() {
    const y = this.list.scrollTop + 60;
    let now = ORDER[0];
    for (const h of this.list.querySelectorAll('[data-head]')) if (h.offsetTop - this.list.offsetTop <= y) now = Number(h.dataset.head);
    if (this.list.scrollTop + this.list.clientHeight >= this.list.scrollHeight - 4 && this.list.scrollTop > 0) now = ORDER.at(-1);
    for (const b of this.rail.children) b.toggleAttribute('data-on', Number(b.dataset.cat) === now);
  }

  // What each category offers right now / lo que ofrece cada categoría ahora
  pieces(n) {
    const { stacks } = this.editor, vars = this.editor.variables(), fns = functionsOf(stacks), pios = programsOf(stacks);
    const v = vars.at(-1), fn = [...fns.keys()].at(-1);
    const out = [];
    if (n === 1) {
      for (const name of vars) out.push(['var', { v: name }]);
      if (v) out.push(['set', { v }], ['add', { v }], ['change', { v }, true]);
    }
    for (const { type, args, other } of PALETTE[n]) {
      const specs = DEFS.get(type).args, mine = { ...args }, need = Object.values(specs);
      if (need.some(s => s.k === 'fn') && !fn) continue;
      if (type === 'pio_start' && !pios.length) continue;
      for (const [k, s] of Object.entries(specs)) if (s.k === 'fn') mine[k] = fn;
      if (type === 'pio_start') mine.prog = pios.at(-1);
      out.push([type, mine, MORE.has(type), other]);
    }
    if (n === 1) out.push(['let', {}, true]);
    if (n === 2) {
      for (const [name, f] of fns) out.push(['call', { fn: name }, false, null, f.params.length], ['call_value', { fn: name }, false, null, f.params.length]);
    }
    return out;
  }

  render() {
    const lang = this.view.lang = this.lang();
    const ctx = this.view.ctx = { fns: functionsOf(this.editor.stacks) };
    const words = plain(this.search.value).split(/\s+/).filter(Boolean);
    const top = this.list.scrollTop, nodes = [];
    for (const n of ORDER) {
      const pieces = this.pieces(n).map(([type, args, more, other, params]) => {
        const b = create(type, args, { ...other && { other }, ...params !== undefined && { n: params } });
        return { b, more, text: describe(b, lang, ctx) };
      }).filter(p => {
        if (!words.length) return true;
        const def = DEFS.get(p.b.type), code = typeof def.code === 'string' ? def.code : Object.values(def.code ?? {}).join(' ');
        const all = plain([p.text, describe(p.b, lang === 'es' ? 'en' : 'es', ctx), code, def.type, CATEGORIES[n].es, CATEGORIES[n].en].join(' '));
        return words.every(w => all.includes(w));
      });
      if (!pieces.length) continue;
      nodes.push(el('h2', { 'data-head': n }, CATEGORIES[n][lang]));
      if (n === 1 && !words.length) nodes.push(this.make(this.t('newVar'), () => this.editor.newVariable()));
      const base = pieces.filter(p => !p.more || words.length), rest = pieces.filter(p => p.more && !words.length);
      for (const p of base) nodes.push(this.piece(p));
      if (!rest.length) continue;
      const on = this.open.has(n);
      const b = el('button', { type: 'button', className: 'moreless', 'aria-expanded': String(on) }, this.t(on ? 'less' : 'more'));
      b.onclick = () => { on ? this.open.delete(n) : this.open.add(n); this.render(); this.list.querySelector(`[data-more="${n}"]`)?.focus({ preventScroll: true }); };
      b.dataset.more = n;
      if (on) for (const p of rest) nodes.push(this.piece(p));
      nodes.push(b);
    }
    if (!nodes.length) nodes.push(el('p', { className: 'empty' }, this.t('noBlocks')));
    this.list.replaceChildren(...nodes);
    this.list.scrollTop = top;
    this.spy();
  }

  make(text, run) {
    const b = el('button', { type: 'button', className: 'make' }, text);
    b.onclick = run;
    return b;
  }

  piece({ b, text }) {
    const L = this.view.layout(b), node = el('button', { type: 'button', className: 'piece', 'aria-label': text });
    const s = svg('svg', { width: L.w + 2, height: L.h + 6, viewBox: `-1 -1 ${L.w + 2} ${L.h + 6}` }, node);
    this.view.draw(L, s, 0, 0, 0, 0, null, {});
    let dragged = false;
    node.addEventListener('pointerdown', e => {
      if (e.button) return;
      dragged = false;
      const r = s.getBoundingClientRect(), k = L.w / (r.width - 2);
      this.editor.gesture(e, {
        scrolls: true,
        drag: () => {
          dragged = true;
          document.body.classList.remove('palette-open');
          return this.editor.bring(this.fresh(b), { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }, e);
        },
      });
    });
    node.addEventListener('click', () => {
      if (dragged) return;
      this.editor.insert(this.fresh(b));
      document.body.classList.remove('palette-open');
    });
    return node;
  }
  // Some blocks come with something useful inside / algunos traen algo útil dentro
  fresh(b) {
    const [mine] = copy([b]);
    if (mine.type === 'fn') {
      const taken = functionsOf(this.editor.stacks), base = mine.args.name;
      for (let i = 2; taken.has(mine.args.name); i++) mine.args.name = base + i;
    }
    if (mine.type === 'pio') {
      const taken = programsOf(this.editor.stacks), base = mine.args.name;
      for (let i = 2; taken.includes(mine.args.name); i++) mine.args.name = base + i;
    }
    return [mine];
  }
}
export { argsOf, isSocket, kindOf };
