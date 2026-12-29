// Small windows over the page: menus, pin picker, colors, piano, questions, notices.
// Ventanitas: menús, selector de pines, colores, piano, preguntas y avisos.

import { svg } from './view.js';
import { BOARD, PADS, drawPico } from './pico.js';
import { pinFits, pinNumber } from './defs.js';

export const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in n && k !== 'list' && k !== 'role') n[k] = v;
    else if (v !== undefined && v !== false) n.setAttribute(k, v);
  }
  n.append(...kids.filter(k => k !== null && k !== undefined));
  return n;
};

const COLORS = ['#ff3b30', '#ff7a00', '#ffcc00', '#34c759', '#00c7be', '#0a84ff', '#5e5ce6', '#bf5af2', '#ff2d92', '#ffb38a', '#ffffff', '#000000'];
const NOTES = ['do', 'do♯', 're', 're♯', 'mi', 'fa', 'fa♯', 'sol', 'sol♯', 'la', 'la♯', 'si'];
const NOTES_EN = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export class Popups {
  constructor(t, lang, sound) {
    Object.assign(this, { t, lang, sound });
    this.open = null;
    this.live = el('div', { className: 'sr', role: 'status', 'aria-live': 'polite' });
    this.notice = el('div', { className: 'notice', role: 'alert' });
    document.body.append(this.live, this.notice);
    addEventListener('pointerdown', e => { if (this.open && !this.open.contains(e.target)) this.close(); }, true);
    addEventListener('keydown', e => { if (this.open && e.key === 'Escape') { e.stopPropagation(); this.close(true); } }, true);
    addEventListener('resize', () => this.close());
  }

  // Next to what was pressed, always inside the screen / junto a lo que se tocó
  show(anchor, box, cls = '') {
    this.close();
    box.classList.add('pop', ...cls.split(' ').filter(Boolean));
    this.back = document.activeElement;
    document.body.append(box);
    const a = anchor.getBoundingClientRect(), r = box.getBoundingClientRect(), gap = 6;
    const below = a.bottom + gap + r.height <= innerHeight - 8 || a.top < innerHeight / 2;
    box.style.left = Math.max(8, Math.min(a.left, innerWidth - r.width - 8)) + 'px';
    box.style.top = Math.max(8, Math.min(below ? a.bottom + gap : a.top - gap - r.height, innerHeight - r.height - 8)) + 'px';
    this.open = box;
    return box;
  }
  close(back = false) {
    if (!this.open) return;
    this.open.remove();
    this.open = null;
    if (back) this.back?.focus?.({ preventScroll: true });
  }

  // items: { text, run, on, off, key } or null for a line
  menu(anchor, items) {
    const box = el('div', { role: 'menu' });
    for (const it of items) {
      if (!it) { box.append(el('hr')); continue; }
      const b = el('button', { type: 'button', role: it.on === undefined ? 'menuitem' : 'menuitemradio', disabled: !!it.off, 'aria-checked': it.on === undefined ? undefined : String(it.on) },
        el('span', {}, it.text), it.key ? el('kbd', {}, it.key) : null);
      b.onclick = () => { this.close(true); it.run(); };
      box.append(b);
    }
    this.show(anchor, box, 'menu');
    const all = [...box.querySelectorAll('button:not(:disabled)')];
    (all.find(b => b.getAttribute('aria-checked') === 'true') ?? all[0])?.focus({ preventScroll: false });
    box.addEventListener('keydown', e => {
      const i = all.indexOf(document.activeElement);
      const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
      if (to !== undefined) all[(to + all.length) % all.length]?.focus();
      else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
        const rest = [...all.slice(i + 1), ...all.slice(0, i + 1)];
        rest.find(b => b.textContent.toLowerCase().startsWith(e.key.toLowerCase()))?.focus();
      } else return;
      e.preventDefault();
    });
    return box;
  }

  // The real board, with the pins that work for this block / la placa de verdad
  pins(anchor, { role, bus, now }, set) {
    const pad = 46, box = el('div', { className: 'pins', role: 'group', 'aria-label': this.t('choosePin') });
    const s = svg('svg', { viewBox: `${-pad} -12 ${BOARD.w + pad * 2} ${BOARD.h + 18}` }, box);
    drawPico(s);
    s.querySelectorAll('.pad:not(.io)').forEach(p => p.classList.add('no'));
    const pick = value => { this.close(true); set(value); };
    const make = (value, x, y, w, label) => {
      const fits = pinFits(role, pinNumber(value), bus);
      const g = svg('g', { class: `pick${fits ? '' : ' no'}${value === now ? ' on' : ''} w${pinNumber(value) % 10}`, transform: `translate(${x} ${y})`, role: 'button', tabindex: fits ? 0 : -1, 'aria-label': label, 'aria-pressed': value === now, 'aria-disabled': !fits }, s);
      svg('rect', { x: 0, y: -6.5, width: w, height: 13, rx: 3 }, g);
      svg('text', { x: w / 2, y: 4, 'text-anchor': 'middle' }, g).textContent = label;
      if (!fits) return;
      g.addEventListener('click', () => pick(value));
      g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(value); } });
    };
    for (const p of PADS) {
      if (typeof p.pin === 'number') make(String(p.pin), p.left ? -pad + 4 : BOARD.w + 4, p.y, pad - 8, 'GP' + p.pin);
      else svg('text', { class: 'plain', x: p.left ? -6 : BOARD.w + 6, y: p.y + 3.5, 'text-anchor': p.left ? 'end' : 'start' }, s).textContent = p.pin;
    }
    if (pinFits(role, 25, bus)) make('LED', 14, 40, 34, 'LED');
    this.show(anchor, box);
    (box.querySelector('.pick.on') ?? box.querySelector('.pick:not(.no)'))?.focus();
  }

  color(anchor, now, set) {
    const box = el('div', { className: 'colors', role: 'group', 'aria-label': this.t('chooseColor') });
    for (const c of COLORS) {
      const b = el('button', { type: 'button', 'aria-label': c, 'aria-pressed': String(c === now) });
      b.style.background = c;
      b.onclick = () => { this.close(true); set(c); };
      box.append(b);
    }
    const any = el('input', { type: 'color', value: now, 'aria-label': this.t('otherColor') });
    any.onchange = () => { this.close(true); set(any.value); };
    box.append(el('label', {}, any, el('span', {}, this.t('otherColor'))));
    this.show(anchor, box);
    (box.querySelector('[aria-pressed="true"]') ?? box.firstChild).focus();
  }

  // Two octaves; the text box stays open to type any frequency
  piano(anchor, set) {
    const box = el('div', { className: 'piano', role: 'group', 'aria-label': this.t('chooseNote') });
    for (let i = 0; i < 24; i++) {
      const n = i % 12, hz = Math.round(261.63 * 2 ** (i / 12));
      const name = (this.lang() === 'es' ? NOTES : NOTES_EN)[n];
      const b = el('button', { type: 'button', className: NOTES[n].includes('♯') ? 'black' : '', 'aria-label': `${name} ${hz} Hz`, tabIndex: -1 }, name.includes('♯') ? '' : name);
      b.onpointerdown = e => { // keeps the text box open
        e.preventDefault();
        this.sound?.(hz);
        set(hz);
      };
      box.append(b);
    }
    this.show(anchor, box);
  }

  // A question with one text box / una pregunta con una caja de texto
  ask(title, value, done) {
    const input = el('input', { value, maxLength: 23, autocomplete: 'off', spellcheck: false, 'aria-label': title });
    const ok = el('button', { type: 'submit', className: 'main' }, this.t('ok'));
    const no = el('button', { type: 'button' }, this.t('cancel'));
    const box = el('dialog', { className: 'ask' }, el('form', { method: 'dialog' }, el('h2', {}, title), input, el('div', { className: 'row' }, no, ok)));
    document.body.append(box);
    no.onclick = () => box.close();
    box.querySelector('form').onsubmit = () => { box.returnValue = 'ok'; };
    box.onclose = () => {
      box.remove();
      if (box.returnValue === 'ok' && input.value.trim()) done(input.value.trim());
    };
    box.showModal();
    input.select();
  }

  say(text) {
    this.notice.textContent = text;
    this.notice.classList.add('on');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.notice.classList.remove('on'), 4200);
  }
  // Take a notice back once it no longer applies
  unsay(text) { if (this.notice.textContent === text) this.notice.classList.remove('on'); }
  speak(text) { this.live.textContent = text; }
}
