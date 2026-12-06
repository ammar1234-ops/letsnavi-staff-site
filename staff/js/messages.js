/* Messages tab: direct and group conversations between staff, laid out like the LetsNavi app's
   inbox (list, then the conversation with bubbles and a composer). Enter sends, Shift+Enter starts a
   new line. An open conversation refreshes every 15 seconds; the list and the unread count refresh
   every 60 seconds in the background, and "Earlier messages" pages back through older history. On a
   phone an open conversation is a history entry, so the back gesture returns to the list. Team
   channels and SOPs appear only when they are switched on. */
import {api, actionId, settle} from './api.js';
import {state, nameOf, on, emit} from './store.js';
import {h, kids, icon, avatar, ago, fmtWhen, capped, segmented, empty, button, announce, field} from './ui.js';
import {openSheet} from './sheet.js';

let panel = null, visible = false, segment = 'people', openId = null, threads = [], messages = [], fast = null, slow = null, epoch = 0, channel = 'TEAM';
let hasMore = false; // the server has messages older than the first one shown
const drafts = new Map();
const sending = new Set(); // conversations with a message on its way
const PAGE = 50;
const narrow = () => matchMedia('(max-width: 819px)').matches;
const byTime = list => list.slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
const itemsOf = data => Array.isArray(data) ? data : data?.items || [];

function members(t) { return (t.members || []).filter(m => m.user_id !== state.me?.user_id); }
/* A direct (two-person) conversation. The server says so in `direct`; without it, an untitled
   thread with one other member is direct. */
function isDirect(t) { return typeof t.direct === 'boolean' ? t.direct : !t.title && members(t).length === 1; }
function threadName(t) {
  if (t.title) return t.title;
  const names = members(t).map(m => m.display_name || nameOf(m.user_id));
  return names.length ? names.join(', ') : 'Just you';
}
function unreadTotal() { return threads.reduce((n, t) => n + (t.unread || 0), 0); }

async function loadThreads() {
  if (!state.caps.threads) return;
  const e = state.epoch;
  const data = await api('/api/staff/hq/threads');
  if (e !== state.epoch) return;
  threads = (Array.isArray(data) ? data : data.items || []).sort((a, b) => new Date(b.last_message?.created_at || b.updated_at) - new Date(a.last_message?.created_at || a.updated_at));
  state.threads = threads;
  emit('unread', unreadTotal());
}

function threadRow(t) {
  const last = t.last_message;
  const label = `${threadName(t)}${t.unread ? `, ${t.unread} unread` : ''}`;
  return h('li', {}, h('button', {type: 'button', class: `list-row thread-row${t.unread ? ' unread' : ''}`, 'aria-current': t.id === openId ? 'true' : undefined, 'aria-label': label, dataset: {thread: t.id}, onclick: () => openThread(t.id)},
    avatar(threadName(t)),
    h('span', {class: 't'}, h('b', {}, threadName(t)), h('span', {class: 'sub'}, last ? `${last.author_id === state.me.user_id ? 'You: ' : ''}${last.body}` : 'No messages yet'),
      last ? h('small', {}, ago(last.created_at)) : null),
    t.unread ? h('span', {class: 'count inline', 'aria-hidden': 'true'}, capped(t.unread)) : null));
}

function listView() {
  return h('div', {class: 'thread-list'},
    h('div', {class: 'toolbar'}, h('button', {type: 'button', class: 'btn primary', onclick: openNew}, icon('plus'), 'New message')),
    threads.length ? h('ul', {class: 'plain-list'}, threads.map(threadRow))
      : empty('No conversations yet', 'Start one with anyone at LetsNavi — one person or a group.'));
}

function bubble(m) {
  const mine = m.author_id === state.me.user_id;
  return h('li', {class: `bubble${mine ? ' me' : ''}`, dataset: {id: m.id}},
    mine ? null : h('span', {class: 'who'}, m.author_name || nameOf(m.author_id)),
    h('span', {class: 'body'}, m.body),
    h('time', {datetime: m.created_at}, fmtWhen(m.created_at)),
    m.pending ? h('span', {class: 'failed'}, 'Sending…') : null);
}

function threadView() {
  const t = threads.find(x => x.id === openId);
  if (!t) return h('div', {class: 'thread-pane empty-pane'}, empty('Pick a conversation', 'Or start a new message.'));
  const log = h('ol', {class: 'bubbles', role: 'log', 'aria-live': 'polite', 'aria-label': `Messages with ${threadName(t)}`, tabindex: '-1'}, messages.map(bubble));
  const earlier = hasMore ? h('div', {class: 'earlier'}, h('button', {type: 'button', class: 'btn ghost', onclick: event => loadEarlier(event.currentTarget)}, 'Earlier messages')) : null;
  const box = h('textarea', {rows: 1, maxlength: 4000, 'aria-label': `Message ${threadName(t)}`, placeholder: 'Message…'});
  box.value = drafts.get(t.id) || '';
  const send = h('button', {type: 'submit', class: 'btn primary send', 'aria-label': 'Send'}, icon('send'), h('span', {class: 'send-word'}, 'Send'));
  const note = h('p', {class: 'form-message', 'aria-live': 'polite'});
  const form = h('form', {class: 'composer'}, box, send);
  const grow = () => { box.style.height = 'auto'; box.style.height = `${Math.min(box.scrollHeight, 160)}px`; };
  box.addEventListener('input', () => { drafts.set(t.id, box.value); grow(); });
  box.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    // Enter submits even while Send is disabled, so one message at a time per conversation.
    if (sending.has(t.id)) return;
    const body = box.value.trim();
    if (!body) return;
    const key = `msg:${t.id}:${body}`;
    const requestId = actionId(key);
    sending.add(t.id);
    send.disabled = true; note.textContent = 'Sending…';
    // The text moves out of the box into a "Sending…" bubble until the server has it.
    const pending = bubble({id: requestId, author_id: state.me.user_id, body, created_at: new Date().toISOString(), pending: true});
    log.append(pending);
    pending.scrollIntoView({block: 'end'});
    box.value = ''; drafts.delete(t.id); grow();
    try {
      const saved = await api(`/api/staff/hq/threads/${encodeURIComponent(t.id)}/messages`, {method: 'POST', body: {request_id: requestId, body}});
      settle(key);
      const real = saved && saved.body ? saved : {id: requestId, author_id: state.me.user_id, body, created_at: new Date().toISOString()};
      if (t.id === openId && !messages.some(m => String(m.id) === String(real.id))) messages.push(real);
      // The 15-second refresh may already have shown it; never show it twice.
      const shown = pending.parentElement?.querySelector(`[data-id="${CSS.escape(String(real.id))}"]`);
      if (shown || !pending.isConnected) pending.remove(); else pending.replaceWith(bubble(real));
      note.textContent = '';
      announce('Message sent.');
      loadThreads().then(() => { const list = panel?.querySelector('.thread-list ul'); if (list) list.replaceWith(h('ul', {class: 'plain-list'}, threads.map(threadRow))); }).catch(() => {});
    } catch (error) {
      // The text goes back in the box and the same request id is reused, so Send again never doubles it.
      pending.remove();
      const current = panel?.querySelector('.composer textarea') || box;
      if (!current.value.trim()) { current.value = body; drafts.set(t.id, body); }
      note.textContent = `Not sent. ${error.message}`;
    } finally { sending.delete(t.id); send.disabled = false; box.focus(); }
  });
  const head = h('div', {class: 'thread-head'},
    h('button', {type: 'button', class: 'icon-btn back', 'aria-label': 'Back to conversations', onclick: () => { if (history.state?.thread) history.back(); else closeThread(); }}, icon('back')),
    avatar(threadName(t)), h('div', {class: 't'}, h('h2', {}, threadName(t)), h('span', {class: 'sub'}, isDirect(t) ? 'Direct message' : `${members(t).length + 1} people`)));
  requestAnimationFrame(() => { grow(); log.lastElementChild?.scrollIntoView({block: 'end'}); });
  return h('div', {class: 'thread-pane'}, head, earlier, log, note, form);
}

function closeThread() {
  openId = null;
  draw();
  panel?.querySelector('.thread-row')?.focus();
}

async function openThread(id, {focus = true, fromHistory = false} = {}) {
  // On a phone the conversation replaces the list, so it gets its own history entry.
  if (narrow() && !fromHistory && history.state?.thread !== id) history.pushState({tab: 'messages', thread: id}, '', '#messages');
  openId = id;
  messages = [];
  hasMore = false;
  draw();
  try {
    await loadMessages();
    draw();
    if (focus) panel?.querySelector('.composer textarea')?.focus();
    await api(`/api/staff/hq/threads/${encodeURIComponent(id)}/read`, {method: 'POST', body: {}}).catch(() => {});
    const t = threads.find(x => x.id === id);
    if (t) { t.unread = 0; emit('unread', unreadTotal()); }
  } catch (error) {
    const pane = panel?.querySelector('.thread-pane');
    // The server answers 404 to anyone who is not a member (it does not say whether the
    // conversation exists); older servers answered 403.
    const outsider = error.status === 403 || error.status === 404;
    if (pane) pane.replaceChildren(empty(outsider ? 'You are not in this conversation' : 'Messages did not load', outsider ? 'Only the people in a conversation can read it.' : error.message));
  }
}

/* The newest page of the open conversation, merged by id into what is already shown, so earlier
   pages stay and nothing appears twice. Returns true when something new arrived. */
async function loadMessages() {
  const id = openId, e = state.epoch;
  const data = await api(`/api/staff/hq/threads/${encodeURIComponent(id)}/messages?limit=${PAGE}`);
  if (id !== openId || e !== state.epoch) return false;
  if (!messages.length) hasMore = Boolean(data?.has_more);
  const known = new Set(messages.map(m => String(m.id)));
  const fresh = itemsOf(data).filter(m => !known.has(String(m.id)));
  if (!fresh.length) return false;
  messages = byTime([...messages, ...fresh]);
  return true;
}

/* One page older than the first message shown (`before` is a message id), added above it without
   moving what you are reading. */
async function loadEarlier(control) {
  const id = openId, e = state.epoch;
  if (!id || !messages.length) return;
  control.disabled = true; control.textContent = 'Loading…';
  try {
    const data = await api(`/api/staff/hq/threads/${encodeURIComponent(id)}/messages?before=${encodeURIComponent(messages[0].id)}&limit=${PAGE}`);
    if (id !== openId || e !== state.epoch) return;
    const known = new Set(messages.map(m => String(m.id)));
    const older = byTime(itemsOf(data).filter(m => !known.has(String(m.id))));
    hasMore = Boolean(data?.has_more) && older.length > 0;
    messages = [...older, ...messages];
    const log = panel?.querySelector('.bubbles');
    if (log && older.length) {
      const height = log.scrollHeight, top = log.scrollTop;
      // Older messages are history, not news: keep the live region quiet while they go in.
      log.setAttribute('aria-live', 'off');
      log.prepend(...older.map(bubble));
      log.scrollTop = top + (log.scrollHeight - height);
      requestAnimationFrame(() => log.setAttribute('aria-live', 'polite'));
    }
    announce(older.length ? `${older.length} earlier message${older.length === 1 ? '' : 's'} shown.` : 'This is the start of the conversation.');
    if (hasMore) { control.disabled = false; control.textContent = 'Earlier messages'; }
    else {
      // The button goes away at the start of the conversation; keep focus in the conversation.
      control.parentElement?.remove();
      log?.focus({preventScroll: true});
    }
  } catch (error) {
    control.disabled = false; control.textContent = 'Earlier messages';
    announce(`Earlier messages did not load. ${error.message}`);
  }
}

function draw() {
  if (!panel || !visible) return;
  if (segment === 'channels') return drawChannels();
  if (!state.caps.threads) {
    panel.replaceChildren(...kids(segBar()), h('div', {class: 'card'}, h('h2', {}, 'Messages are being switched on'),
      h('p', {}, 'Direct and group messages will appear here soon. Until then, reach your colleagues by email or phone. Here is everyone at LetsNavi:'),
      h('ul', {class: 'plain-list'}, state.directory.filter(p => p.user_id !== state.me.user_id).map(p => h('li', {class: 'list-row static'}, avatar(p.name), h('span', {class: 't'}, h('b', {}, p.name), h('span', {class: 'sub'}, p.title)))))));
    return;
  }
  const active = panel.ownerDocument.activeElement;
  const typing = active?.closest?.('.composer') ? active.value : null;
  panel.replaceChildren(...kids(segBar()), h('div', {class: `msg-layout${openId ? ' has-thread' : ''}`}, listView(), threadView()));
  if (typing !== null) { const box = panel.querySelector('.composer textarea'); if (box) { box.focus(); } }
}

function segBar() {
  if (!state.caps.collaboration) return null;
  return segmented('Message type', [{value: 'people', label: 'People'}, {value: 'channels', label: 'Team channels'}], segment, value => { segment = value; draw(); });
}

/* ---------- New conversation ---------- */
function openNew(preselect = []) {
  const chosen = new Set(Array.isArray(preselect) ? preselect : []);
  const search = h('input', {type: 'search', placeholder: 'Find a person', 'aria-label': 'Find a person'});
  const list = h('ul', {class: 'plain-list pick-list'});
  const titleInput = h('input', {maxlength: 100});
  const titleField = field('Group name (optional)', titleInput);
  const message = h('p', {class: 'form-message', 'aria-live': 'polite'});
  const start = h('button', {type: 'button', class: 'btn primary', disabled: !chosen.size || undefined}, 'Start conversation');
  const others = state.directory.filter(p => p.user_id !== state.me.user_id);
  const paint = () => {
    const q = search.value.trim().toLowerCase();
    list.replaceChildren(...others.filter(p => !q || `${p.name} ${p.title}`.toLowerCase().includes(q)).map(p => {
      const id = `pick-${p.user_id}`;
      const box = h('input', {type: 'checkbox', id, checked: chosen.has(p.user_id) || undefined, onchange: () => { box.checked ? chosen.add(p.user_id) : chosen.delete(p.user_id); start.disabled = !chosen.size; titleField.hidden = chosen.size < 2; }});
      return h('li', {class: 'check pick'}, box, h('label', {for: id}, avatar(p.name), h('span', {class: 't'}, h('b', {}, p.name), h('span', {class: 'sub'}, p.title))));
    }));
  };
  titleField.hidden = chosen.size < 2;
  search.addEventListener('input', paint);
  paint();
  const sheet = openSheet({title: 'New message', content: [search, list, titleField, message, h('div', {class: 'row-actions'}, start)]});
  search.focus();
  start.addEventListener('click', async () => {
    const ids = [...chosen].sort();
    const body = {member_ids: ids, ...(ids.length > 1 && titleInput.value.trim() ? {title: titleInput.value.trim()} : {})};
    const key = `thread:${JSON.stringify(body)}`;
    start.disabled = true; message.textContent = 'Starting…';
    try {
      const t = await api('/api/staff/hq/threads', {method: 'POST', body: {request_id: actionId(key), ...body}});
      settle(key);
      sheet.close();
      await loadThreads();
      if (!threads.some(x => x.id === t.id)) threads.unshift(t);
      openThread(t.id);
    } catch (error) { start.disabled = false; message.textContent = error.message; }
  });
}

/* Message a person from the directory: reuse a direct conversation if one exists. */
on('message', async userId => {
  emit('go', {tab: 'messages', keepFocus: true});
  if (!state.caps.threads) return;
  await loadThreads().catch(() => {});
  const direct = threads.find(t => isDirect(t) && members(t)[0]?.user_id === userId);
  if (direct) openThread(direct.id); else openNew([userId]);
});

/* ---------- Team channels and SOPs (only when collaboration is on) ---------- */
async function drawChannels() {
  const e = ++epoch;
  panel.replaceChildren(...kids(segBar()), h('p', {class: 'muted'}, 'Loading channels…'));
  try {
    const list = await api('/api/staff/hq/channels');
    if (!list.some(c => c.name === channel)) channel = list[0]?.name || 'TEAM';
    const [msgs, sops] = await Promise.all([api(`/api/staff/hq/channels/${channel}/messages`), api(`/api/staff/hq/channels/${channel}/sops`).catch(() => ({items: []}))]);
    if (e !== epoch || segment !== 'channels') return;
    const current = list.find(c => c.name === channel);
    const box = h('textarea', {rows: 2, maxlength: 4000, 'aria-label': `Message ${channel}`});
    const form = h('form', {class: 'composer'}, box, h('button', {type: 'submit', class: 'btn primary'}, 'Post'));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const body = box.value.trim(); if (!body) return;
      const key = `ch:${channel}:${body}`;
      try { await api(`/api/staff/hq/channels/${channel}/messages`, {method: 'POST', body: {request_id: actionId(key), body}}); settle(key); drawChannels(); }
      catch (error) { announce(error.message); }
    });
    box.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); } });
    panel.replaceChildren(...kids(segBar()),
      segmented('Channel', list.map(c => ({value: c.name, label: c.name})), channel, value => { channel = value; drawChannels(); }, {className: 'scroll'}),
      h('div', {class: 'card'}, h('ol', {class: 'bubbles', role: 'log'}, (msgs.items || []).slice().reverse().map(bubble)), current ? form : null),
      h('section', {class: 'card'}, h('h2', {}, 'How we do things (SOPs)'), (sops.items || []).length
        ? h('div', {}, sops.items.map(s => h('details', {class: 'sop'}, h('summary', {}, s.title), h('p', {class: 'details'}, s.body))))
        : h('p', {class: 'muted'}, 'No SOPs in this channel yet.')));
  } catch (error) {
    if (e === epoch) panel.replaceChildren(...kids(segBar()), empty('Channels did not load', error.message, button('Try again', drawChannels)));
  }
}

/* ---------- Polling ---------- */
function startPolling() {
  clearInterval(fast); clearInterval(slow);
  fast = setInterval(async () => {
    if (!visible || !openId || document.hidden || segment !== 'people') return;
    try {
      if (await loadMessages()) {
        const log = panel.querySelector('.bubbles');
        if (log) {
          // Append only what is new: the log is a polite live region, and re-adding every bubble
          // would make a screen reader read the whole conversation again.
          const shown = new Set([...log.children].map(n => n.dataset.id));
          const fresh = messages.filter(m => !shown.has(String(m.id)));
          if (fresh.length) { log.append(...fresh.map(bubble)); log.lastElementChild?.scrollIntoView({block: 'end'}); }
        }
        api(`/api/staff/hq/threads/${encodeURIComponent(openId)}/read`, {method: 'POST', body: {}}).catch(() => {});
      }
    } catch { /* the next tick tries again */ }
  }, 15000);
  slow = setInterval(async () => {
    try {
      await loadThreads();
      if (visible && segment === 'people') {
        const list = panel?.querySelector('.thread-list ul');
        if (list) list.replaceWith(h('ul', {class: 'plain-list'}, threads.map(threadRow)));
      }
    } catch { /* keep the old list */ }
  }, 60000);
}
on('signedin', () => { if (state.caps.threads) { loadThreads().catch(() => {}); startPolling(); } });
/* The phone's back gesture: a history entry without a conversation closes the open one. */
on('history', entry => {
  if (!visible || segment !== 'people' || !state.caps.threads) return;
  if (entry?.thread) { if (entry.thread !== openId) openThread(entry.thread, {focus: false, fromHistory: true}); }
  else if (openId && narrow()) closeThread();
});

export default {
  async show(node, args = {}) {
    panel = node; visible = true;
    if (!state.caps.threads) { draw(); return; }
    if (!threads.length) panel.replaceChildren(h('p', {class: 'muted'}, 'Loading conversations…'));
    try { await loadThreads(); } catch (error) { panel.replaceChildren(empty('Conversations did not load', error.message, button('Try again', () => this.show(node, args)))); return; }
    if (args.threadId) { openThread(args.threadId, {focus: false}); return; }
    draw();
  },
  hide() { visible = false; },
  reset() { clearInterval(fast); clearInterval(slow); visible = false; openId = null; threads = []; messages = []; hasMore = false; drafts.clear(); sending.clear(); panel = null; segment = 'people'; epoch++; },
};
