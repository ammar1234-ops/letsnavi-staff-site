/* Small DOM helpers shared by every tab: safe element building (text only, never HTML strings),
   Atlas icons, the polite status region, dates in Chicago time, pills, segmented controls and counts. */

export const ZONE = 'America/Chicago';

/* Children without the empty slots: replaceChildren() would print null as the word "null". */
export function kids(...items) { return items.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false); }

/* h('button', {class:'btn', onclick: fn, 'aria-label': 'x'}, 'text', childNode) */
export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const PATHS = {
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M20 20l-4-4'],
  bell: ['M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z', 'M10 20.5a2 2 0 0 0 4 0'],
  plane: ['M21 3L3 10.5l7 2.5 2.5 7z', 'M21 3L10 13'],
  today: ['M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  board: ['M4 4h4.5v16H4zM9.75 4h4.5v11h-4.5zM15.5 4H20v7h-4.5z'],
  messages: ['M4 5h16v11H9l-5 4z', 'M8 9.5h8M8 12.5h5'],
  calendar: ['M4 6h16v14H4z', 'M4 10h16M8 3v4M16 3v4'],
  more: ['M5 12h.01M12 12h.01M19 12h.01'],
  plus: ['M12 5v14M5 12h14'],
  close: ['M6 6l12 12M18 6L6 18'],
  back: ['M15 5l-7 7 7 7'],
  filter: ['M4 6h16M7 12h10M10 18h4'],
  people: ['M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M3 19c.8-3 2.8-4.5 5-4.5s4.2 1.5 5 4.5M11 19c.8-3 2.8-4.5 5-4.5s4.2 1.5 5 4.5'],
  chevron: ['M9 5l7 7-7 7'],
  send: ['M5 12h14M13 6l6 6-6 6'],
};

export function icon(name, size = 20) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  svg.classList.add('ico');
  for (const d of PATHS[name] || []) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

let announceTimer;
export function announce(message) {
  const region = document.getElementById('status');
  if (!region) return;
  region.textContent = '';
  clearTimeout(announceTimer);
  // A short gap makes screen readers read a repeated message again.
  announceTimer = setTimeout(() => { region.textContent = message; }, 60);
  toast(message);
}

let toastNode, toastTimer;
export function toast(message) {
  if (!toastNode) { toastNode = h('div', {class: 'toast', 'aria-hidden': 'true'}); document.body.append(toastNode); }
  toastNode.textContent = message;
  toastNode.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastNode.classList.remove('show'), 3200);
}

/* Counts on bells, tabs and threads: never more than "9+". */
export function capped(n) { return n > 9 ? '9+' : String(n); }
export function setCount(node, n, label) {
  node.hidden = !n;
  node.textContent = n ? capped(n) : '';
  if (label) node.parentElement?.setAttribute('aria-label', n ? `${label}, ${n} new` : label);
}

export function chicagoDay(value) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(value));
}
export function fmtDay(value) {
  return new Date(value).toLocaleDateString('en-US', {timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric'});
}
export function fmtTime(value) {
  return new Date(value).toLocaleTimeString('en-US', {timeZone: ZONE, hour: 'numeric', minute: '2-digit'});
}
export function fmtWhen(value) { return `${fmtDay(value)}, ${fmtTime(value)}`; }
export function ago(value) {
  const s = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return fmtDay(value);
}

/* Due dates read the way people say them: "Overdue 2 days", "Due today", "Due Fri, Dec 11". */
export function dueInfo(due, done = false) {
  if (!due) return null;
  const today = chicagoDay(Date.now()), day = chicagoDay(due);
  const days = Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
  if (done) return {text: `Due ${fmtDay(due)}`, level: 'none', days};
  if (days < 0) return {text: `Overdue ${-days} day${days === -1 ? '' : 's'}`, level: 'overdue', days};
  if (days === 0) return {text: 'Due today', level: 'today', days};
  if (days === 1) return {text: 'Due tomorrow', level: 'soon', days};
  return {text: `Due ${fmtDay(due)}`, level: days <= 7 ? 'week' : 'later', days};
}

/* Open work due within 7 Chicago calendar days, overdue included. Today's "Due soon" and the Board's
   "Due in the next 7 days" filter share this rule, so "See all N" opens exactly N tasks. Submitted
   work is handed in and waits on its reviewer, so it is left out, as is done work. */
export function dueThisWeek(t) {
  return Boolean(t.due_at) && t.status !== 'done' && t.status !== 'submitted' && dueInfo(t.due_at).days <= 7;
}

export function pill(text, kind = '') { return h('span', {class: `tag ${kind}`.trim()}, text); }

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
export function avatar(name) { return h('span', {class: 'avatar', 'aria-hidden': 'true'}, initials(name)); }

/* A row of toggle buttons (Atlas segmented control). Arrow keys move between options. */
export function segmented(label, options, value, onChange, {className = ''} = {}) {
  const group = h('div', {class: `seg ${className}`.trim(), role: 'group', 'aria-label': label});
  const buttons = options.map(opt => h('button', {
    type: 'button', 'aria-pressed': String(opt.value === value), dataset: {value: opt.value},
    onclick: () => { for (const b of buttons) b.setAttribute('aria-pressed', String(b === buttons[options.indexOf(opt)])); onChange(opt.value); },
  }, opt.label, opt.count !== undefined ? h('span', {class: 'seg-count'}, String(opt.count)) : null));
  group.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const i = buttons.indexOf(document.activeElement);
    if (i < 0) return;
    const next = buttons[(i + (event.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length];
    next.focus();
    event.preventDefault();
  });
  group.append(...buttons);
  return group;
}

export function empty(title, body, ...actions) {
  return h('div', {class: 'empty'}, h('b', {}, title), body ? h('p', {}, body) : null, actions.length ? h('div', {class: 'row-actions center'}, actions) : null);
}

export function sectionHead(title, ...extra) {
  return h('div', {class: 'section-head'}, h('h2', {}, title), ...extra);
}

export function field(labelText, control, hint) {
  const id = control.id || `f-${Math.random().toString(36).slice(2, 9)}`;
  control.id = id;
  const hintNode = hint ? h('p', {class: 'hint', id: `${id}-hint`}, hint) : null;
  if (hintNode) control.setAttribute('aria-describedby', hintNode.id);
  return h('div', {class: 'field'}, h('label', {for: id}, labelText), control, hintNode);
}

export function select(name, options, value) {
  const s = h('select', {name});
  for (const [v, label] of options) s.append(h('option', {value: v, selected: v === value}, label));
  return s;
}

export function button(label, onclick, kind = '', attrs = {}) {
  return h('button', {type: 'button', class: `btn ${kind}`.trim(), onclick, ...attrs}, label);
}

export function deptLabel(key) {
  return {board: 'Leadership', development: 'Development', marketing: 'Marketing', data: 'Data'}[key] || key;
}
