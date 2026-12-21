// Mini-ayudas para armar la interfaz sin frameworks.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value' || k === 'checked' || k === 'selected' || k === 'disabled') el[k] = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const ICONS = {
  power: '<path d="M12 3v8"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.9 1.2-1.8-.5-1-.1-2.2 1.1-2.2H17a4 4 0 0 0 4-4c0-5-4-10-9-10Z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  sparkles: '<path d="M12 3l1.8 4.6L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.9Z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8Z"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-8 8a2.8 2.8 0 0 1-4-4l8-8-1.3-1.3a4 4 0 0 0-5-5l3 3-2 2-3-3"/>',
  strip: '<rect x="2" y="9" width="20" height="6" rx="3"/><circle cx="7" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="17" cy="12" r="1"/>',
  usb: '<circle cx="12" cy="20" r="2"/><path d="M12 18V3M9 6l3-3 3 3M8 11l4 4 4-4M8 11V9M16 11V8"/>',
  bluetooth: '<path d="M7 7l10 10-5 4V3l5 4L7 17"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v4"/>',
  ghost: '<path d="M5 21V11a7 7 0 0 1 14 0v10l-2.3-2-2.4 2-2.3-2-2.3 2-2.4-2Z"/><circle cx="9.5" cy="11" r="1"/><circle cx="14.5" cy="11" r="1"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  import: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
  layout: '<path d="M12 2.5l4 2.3v4.6l-4 2.3-4-2.3V4.8z"/><path d="M16 11.7l4 2.3v4.6l-4 2.3-4-2.3V14z"/><path d="M8 11.7l4 2.3v4.6l-4 2.3-4-2.3V14z"/>',
  rotate: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  bolt: '<path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
};

export function icon(name, size = 18) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  return span;
}

let uid = 0;
const nextId = () => `f${++uid}`;

export function slider({ label, value, min = 0, max = 100, step = 1, format = (v) => v, onInput, onChange, hint }) {
  const id = nextId();
  const out = h('output', { class: 'slider-value', for: id }, format(value));
  const input = h('input', {
    type: 'range', id, min, max, step, value,
    onInput: (e) => {
      const v = Number(e.target.value);
      out.textContent = format(v);
      onInput?.(v);
    },
    onChange: (e) => onChange?.(Number(e.target.value)),
  });
  const fill = () => input.style.setProperty('--fill', `${((input.value - min) / (max - min)) * 100}%`);
  input.addEventListener('input', fill);
  fill();
  return h('div', { class: 'field slider' },
    h('div', { class: 'field-head' }, h('label', { for: id }, label), out),
    input,
    hint ? h('p', { class: 'hint' }, hint) : null);
}

export function toggle({ label, checked, onChange, hint }) {
  const id = nextId();
  return h('div', { class: 'field toggle-field' },
    h('div', { class: 'toggle-row' },
      h('label', { for: id }, label),
      h('label', { class: 'switch' },
        h('input', { type: 'checkbox', id, checked: Boolean(checked), onChange: (e) => onChange(e.target.checked) }),
        h('span', { class: 'switch-track' }))),
    hint ? h('p', { class: 'hint' }, hint) : null);
}

export function select({ label, value, options, onChange, hint }) {
  const id = nextId();
  return h('div', { class: 'field' },
    label ? h('label', { for: id }, label) : null,
    h('select', { id, onChange: (e) => onChange(e.target.value) },
      options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value) }, o.label))),
    hint ? h('p', { class: 'hint' }, hint) : null);
}

export function segmented({ value, options, onChange, label, small }) {
  return h('div', { class: 'field' },
    label ? h('span', { class: 'label' }, label) : null,
    h('div', { class: `segmented${small ? ' small' : ''}`, role: 'radiogroup' },
      options.map((o) =>
        h('button', {
          type: 'button',
          role: 'radio',
          'aria-checked': String(String(o.value) === String(value)),
          class: String(o.value) === String(value) ? 'active' : '',
          title: o.title || null,
          onClick: () => onChange(o.value),
        }, o.icon ? icon(o.icon, 16) : null, h('span', {}, o.label)))));
}

export function colorField({ label, value, onInput }) {
  const id = nextId();
  const swatch = h('span', { class: 'color-swatch', style: { background: value } });
  const input = h('input', {
    type: 'color', id, value,
    onInput: (e) => {
      swatch.style.background = e.target.value;
      onInput(e.target.value);
    },
  });
  return h('div', { class: 'field color-field' }, h('label', { for: id }, label), h('label', { class: 'color-input', for: id }, swatch, input));
}

export function numberField({ label, value, min, max, onChange, suffix }) {
  const id = nextId();
  return h('div', { class: 'field number-field' },
    h('label', { for: id }, label),
    h('div', { class: 'number-wrap' },
      h('input', { type: 'number', id, value, min, max, onChange: (e) => onChange(Number(e.target.value)) }),
      suffix ? h('span', { class: 'suffix' }, suffix) : null));
}

export function button(label, onClick, { kind = 'secondary', iconName, title, disabled } = {}) {
  return h('button', { type: 'button', class: `btn btn-${kind}`, onClick, title, disabled },
    iconName ? icon(iconName, 16) : null, label ? h('span', {}, label) : null);
}

let toastTimer;
export function toast(text) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = h('div', { class: 'toast', role: 'status' });
    document.body.append(el);
  }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}
