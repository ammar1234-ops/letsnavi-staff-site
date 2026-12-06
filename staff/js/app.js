/* Starts the staff workspace: sign-in, the header (search, bell, messages), the five tabs and the
   first-run tour. Tabs live in their own modules; this file only routes between them. */
import {api, optional, onAuthLost, ApiError} from './api.js';
import {state, reset as resetStore, loadDirectory, loadPeople, loadTasks, nameOf, on, emit, boardFlow} from './store.js';
import {h, icon, announce, setCount, ago, avatar, empty} from './ui.js';
import {openSheet, closeAllSheets} from './sheet.js';
import today from './today.js';
import board from './board.js';
import messages from './messages.js';
import calendar from './calendar.js';
import more from './more.js';

const TABS = [
  {id: 'today', label: 'Today', icon: 'today', module: today},
  {id: 'board', label: 'Board', icon: 'board', module: board},
  {id: 'messages', label: 'Messages', icon: 'messages', module: messages},
  {id: 'calendar', label: 'Calendar', icon: 'calendar', module: calendar},
  {id: 'more', label: 'More', icon: 'more', module: more},
];
const $ = id => document.getElementById(id);
let current = null, noticeTimer = null, notices = [];

function buildTabs() {
  const nav = $('tabs');
  nav.replaceChildren(...TABS.map(tab => h('button', {type: 'button', dataset: {tab: tab.id}, onclick: () => go(tab.id)},
    icon(tab.icon, 22), h('span', {}, tab.label), tab.id === 'messages' ? h('span', {class: 'count', id: 'tabMessagesCount', hidden: true}) : null)));
  $('searchButton').prepend(icon('search', 22));
  $('bellButton').prepend(icon('bell', 22));
  $('planeButton').prepend(icon('plane', 22));
}

export function go(id, args = {}) {
  const tab = TABS.find(t => t.id === id) || TABS[0];
  if (current && current !== tab) current.module.hide?.();
  for (const t of TABS) $(`tab-${t.id}`).hidden = t !== tab;
  for (const b of $('tabs').querySelectorAll('button')) {
    if (b.dataset.tab === tab.id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  $('pageTitle').textContent = tab.label;
  document.title = `${tab.label} · LetsNavi Staff`;
  const changed = current !== tab;
  current = tab;
  // Each tab you open is a history entry, so the phone's back gesture moves between tabs instead of
  // leaving the site. Start-up, the tour and history moves replace the entry instead.
  if (location.hash !== `#${tab.id}`) {
    if (args.replace) history.replaceState({tab: tab.id}, '', `#${tab.id}`);
    else history.pushState({tab: tab.id}, '', `#${tab.id}`);
  }
  tab.module.show($(`tab-${tab.id}`), args);
  if (changed && !args.keepFocus) $('pageTitle').focus({preventScroll: true});
}
on('go', ({tab, ...args}) => go(tab, args));

function showSignin(message = '') {
  $('shell').hidden = true;
  $('bootMessage').hidden = true;
  $('signin').hidden = false;
  $('signinMessage').textContent = message;
  document.title = 'Sign in · LetsNavi Staff';
}

function wipe() {
  clearInterval(noticeTimer);
  closeAllSheets();
  for (const t of TABS) { t.module.reset?.(); $(`tab-${t.id}`).replaceChildren(); }
  resetStore();
  notices = [];
  current = null;
}

async function start() {
  $('bootMessage').hidden = false;
  let me;
  try {
    me = await api('/api/staff/me');
  } catch (error) {
    $('bootMessage').hidden = true;
    if (error.status === 401) return showSignin('');
    if (error.status === 403) return showSignin('You are signed in, but this account is not on the staff list. Ask Ammar to add you, or sign in with your staff account.');
    return showSignin(error.message);
  }
  state.me = me;
  try {
    state.caps = (await optional('/api/staff/hq/capabilities')) || {};
    await Promise.all([loadDirectory(), loadPeople()]);
  } catch (error) {
    if (error.status === 401) return showSignin('Your session ended. Please sign in again.');
    return showStartError(error);
  }
  $('signin').hidden = true;
  $('bootMessage').hidden = true;
  $('shell').hidden = false;
  const wanted = location.hash.replace('#', '');
  go(TABS.some(t => t.id === wanted) ? wanted : 'today', {replace: true});
  refreshNotices();
  clearInterval(noticeTimer);
  noticeTimer = setInterval(() => { if (!document.hidden) refreshNotices(); }, 60000);
  emit('signedin');
  firstRunTour();
}

/* A brief server or network failure while loading your workspace: say so and offer a retry,
   instead of leaving "Loading" on screen. */
function showStartError(error) {
  resetStore();
  $('signin').hidden = true;
  $('shell').hidden = true;
  const boot = $('bootMessage');
  boot.hidden = false;
  boot.replaceChildren(h('span', {}, `Your workspace did not load. ${error?.message || ''}`.trim()), ' ',
    h('button', {type: 'button', class: 'btn primary', onclick: () => { boot.textContent = 'Loading LetsNavi Staff…'; start().catch(showStartError); }}, 'Try again'));
  boot.querySelector('button').focus();
}

/* ---------- Sign-in ---------- */
function bindSignin() {
  const form = $('signinForm'), buttonNode = $('signinButton');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (buttonNode.disabled) return;
    const identifier = form.elements.identifier.value.trim(), password = form.elements.password.value;
    if (!identifier || !password) { $('signinMessage').textContent = 'Enter your email or phone and your password.'; return; }
    buttonNode.disabled = true;
    $('signinMessage').textContent = 'Signing in…';
    let waiting = false;
    try {
      await api('/api/auth/login', {method: 'POST', body: {identifier, password}});
      form.elements.password.value = '';
      $('signinMessage').textContent = '';
      await start();
    } catch (error) {
      form.elements.password.value = '';
      if (error.status === 429) {
        waiting = true;
        const until = Date.now() + error.retryAfter * 1000;
        const tick = () => {
          const left = Math.ceil((until - Date.now()) / 1000);
          if (left > 0) { $('signinMessage').textContent = `Too many sign-in attempts. Please wait ${left} seconds, then try again.`; setTimeout(tick, 500); }
          else { $('signinMessage').textContent = 'You can try again now.'; buttonNode.disabled = false; }
        };
        tick();
      } else $('signinMessage').textContent = error.message;
    } finally {
      if (!waiting) buttonNode.disabled = false;
    }
  });
}

/* ---------- Forgot password: the LetsNavi reset, right here ----------
   POST /api/auth/password/forgot emails a code (202 whether or not the email has an account), then
   POST /api/auth/password/reset spends it on a new password and signs every device out. */
function bindReset() {
  const panel = $('resetPanel'), ask = $('resetAsk'), set = $('resetSet'), message = $('resetMessage');
  let email = '';
  const backToSignin = () => {
    panel.hidden = true; $('signinForm').hidden = false; $('forgotRow').hidden = false;
  };
  $('forgotButton').addEventListener('click', () => {
    $('signinForm').hidden = true; $('forgotRow').hidden = true; $('signinMessage').textContent = '';
    panel.hidden = false; ask.hidden = false; set.hidden = true; message.textContent = '';
    const typed = $('identifier').value.trim();
    if (typed.includes('@')) ask.elements.email.value = typed;
    ask.elements.email.focus();
  });
  $('resetBack').addEventListener('click', () => { backToSignin(); $('identifier').focus(); });
  const busy = (form, on) => { for (const b of form.querySelectorAll('button')) b.disabled = on; };
  ask.addEventListener('submit', async event => {
    event.preventDefault();
    const value = ask.elements.email.value.trim();
    if (!value.includes('@')) { message.textContent = 'Enter the email on your LetsNavi account. Passwords are reset by email only.'; return; }
    busy(ask, true); message.textContent = 'Sending a code…';
    try {
      await api('/api/auth/password/forgot', {method: 'POST', body: {identifier: value}});
      email = value;
      ask.hidden = true; set.hidden = false;
      message.textContent = `If ${value} has a LetsNavi account, a code is on its way. Check your inbox.`;
      set.elements.code.focus();
    } catch (error) {
      message.textContent = error.detail || error.message;
    } finally { busy(ask, false); }
  });
  set.addEventListener('submit', async event => {
    event.preventDefault();
    const code = set.elements.code.value.trim(), password = set.elements.new_password.value;
    if (!code) { message.textContent = 'Enter the code from the email.'; return; }
    if (password.length < 8) { message.textContent = 'Choose a password of at least 8 characters.'; return; }
    busy(set, true); message.textContent = 'Saving your new password…';
    try {
      await api('/api/auth/password/reset', {method: 'POST', body: {identifier: email, code, new_password: password}});
      set.reset(); ask.reset();
      backToSignin();
      $('identifier').value = email;
      $('signinMessage').textContent = 'Password changed. Sign in with your new password.';
      $('password').focus();
    } catch (error) {
      set.elements.new_password.value = '';
      message.textContent = error.detail || error.message;
    } finally { busy(set, false); }
  });
}

export async function signOut() {
  try { await api('/api/auth/logout', {method: 'POST'}); } catch { /* the local wipe still happens */ }
  wipe();
  showSignin('You are signed out.');
  history.replaceState(null, '', location.pathname);
}
on('signout', signOut);

onAuthLost(() => {
  if ($('shell').hidden) return;
  wipe();
  showSignin('Your session ended. Please sign in again.');
});

/* ---------- Notifications ---------- */
async function derivedNotices() {
  // Without the notices service, show what can be worked out from your tasks.
  const tasks = state.tasks.team || state.tasks.mine || await loadTasks(boardFlow() ? 'team' : 'mine').catch(() => []);
  const me = state.me?.user_id;
  return tasks.filter(t => (t.status === 'submitted' && t.reviewer_id === me) || (t.assignee_id === me && t.created_by !== me && t.status === 'todo'))
    .map(t => ({kind: t.status === 'submitted' ? 'task_review' : 'task_assigned', at: t.submitted_at || t.created_at,
      title: t.status === 'submitted' ? 'Waiting for your review' : 'New task for you', body: t.title, task_id: t.id,
      actor_name: t.status === 'submitted' ? t.assignee_name || nameOf(t.assignee_id) : t.creator_name || nameOf(t.created_by)}))
    .sort((a, b) => new Date(b.at) - new Date(a.at));
}

async function refreshNotices() {
  const epoch = state.epoch;
  try {
    if (state.caps.notices) {
      const data = await api('/api/staff/hq/notices?limit=30');
      if (epoch !== state.epoch) return;
      notices = data.items || [];
      setCount($('bellCount'), data.unread || 0, 'Notifications');
    } else {
      notices = await derivedNotices();
      if (epoch !== state.epoch) return;
      setCount($('bellCount'), notices.length, 'Notifications');
    }
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) setCount($('bellCount'), 0, 'Notifications');
  }
}
on('notices:refresh', refreshNotices);

function noticeRow(n) {
  const target = n.task_id ? {tab: 'board', taskId: n.task_id} : n.thread_id ? {tab: 'messages', threadId: n.thread_id} : n.meeting_id ? {tab: 'calendar', meetingId: n.meeting_id} : null;
  return h('li', {}, h('button', {type: 'button', class: 'list-row', onclick: () => { closeAllSheets(); if (target) emit('go', target); }},
    avatar(n.actor_name || 'LetsNavi'),
    // The server's title is the kind of event ("New task for you") and the body names the task or
    // quotes the message, so who did it is shown beside the time.
    h('span', {class: 't'}, h('b', {}, n.title), h('span', {class: 'sub'}, n.body || ''), h('small', {}, n.actor_name ? `${n.actor_name} · ${ago(n.at)}` : ago(n.at)))));
}

async function openNotices() {
  const sheet = openSheet({title: 'Notifications'});
  sheet.set(h('p', {class: 'muted'}, 'Loading…'));
  await refreshNotices();
  sheet.set(notices.length ? h('ul', {class: 'plain-list'}, notices.map(noticeRow))
    : empty('You are all caught up', 'New tasks, reviews, messages and meeting invitations will show up here.'));
  if (state.caps.notices) {
    try { await api('/api/staff/hq/notices/read', {method: 'POST', body: {}}); setCount($('bellCount'), 0, 'Notifications'); } catch { /* the count stays until next time */ }
  }
}

/* ---------- Search (people and tasks you can already see) ---------- */
function openSearch() {
  const input = h('input', {type: 'search', placeholder: 'Search people and tasks', 'aria-label': 'Search people and tasks', autocomplete: 'off'});
  const results = h('div', {class: 'search-results', 'aria-live': 'polite'});
  const sheet = openSheet({title: 'Search'});
  sheet.set(input, results);
  input.focus();
  const tasks = () => {
    const seen = new Map();
    for (const list of Object.values(state.tasks)) for (const t of list || []) seen.set(t.id, t);
    return [...seen.values()];
  };
  if (!state.tasks.mine && state.caps.tasks) loadTasks('mine').then(() => input.dispatchEvent(new Event('input'))).catch(() => {});
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    if (!q) { results.replaceChildren(h('p', {class: 'muted'}, 'Type a name, title or task.')); return; }
    const people = state.directory.filter(p => `${p.name} ${p.title}`.toLowerCase().includes(q)).slice(0, 8);
    const found = tasks().filter(t => `${t.title} ${t.details || ''}`.toLowerCase().includes(q)).slice(0, 12);
    results.replaceChildren(
      h('h3', {}, 'People'), people.length ? h('ul', {class: 'plain-list'}, people.map(p => h('li', {}, h('button', {type: 'button', class: 'list-row', onclick: () => { sheet.close(); emit('person', p.user_id); }}, avatar(p.name), h('span', {class: 't'}, h('b', {}, p.name), h('span', {class: 'sub'}, p.title))))))
        : h('p', {class: 'muted'}, 'No people match.'),
      h('h3', {}, 'Tasks'), found.length ? h('ul', {class: 'plain-list'}, found.map(t => h('li', {}, h('button', {type: 'button', class: 'list-row', onclick: () => { sheet.close(); emit('go', {tab: 'board', taskId: t.id}); }}, h('span', {class: 't'}, h('b', {}, t.title), h('span', {class: 'sub'}, `For ${t.assignee_name || nameOf(t.assignee_id)}`))))))
        : h('p', {class: 'muted'}, 'No tasks match.'));
  });
  input.dispatchEvent(new Event('input'));
}

/* ---------- First-run tour (every role sees the same five stops) ---------- */
const TOUR = [
  ['today', 'Today', 'Your day at a glance: work waiting for your review, what is due soon, today\'s meetings and your onboarding.'],
  ['board', 'Board', 'Every task moves To do → Doing → Submitted → Done. Pull a task to start it, submit it when finished, and the person who asked approves it or sends it back with a note.'],
  ['messages', 'Messages', 'Message anyone at LetsNavi, one to one or in a group. Unread messages show a red count.'],
  ['calendar', 'Calendar', 'Your meetings, two weeks at a time. Answer invitations, book your onboarding with Ammar and add meetings to Google or Outlook.'],
  ['more', 'More', 'Your profile, the people directory, your department\'s tools, the theme and help.'],
];
export function tour() {
  let step = 0;
  // Not modal, and it sits above the tab bar: each stop points at a tab, which must stay visible.
  const sheet = openSheet({title: 'Welcome to LetsNavi Staff', modal: false, className: 'tour'});
  const render = () => {
    const [tab, title, text] = TOUR[step];
    go(tab, {keepFocus: true, replace: true});
    for (const b of $('tabs').querySelectorAll('button')) b.classList.toggle('tour-focus', b.dataset.tab === tab);
    sheet.setTitle(`${step + 1} of ${TOUR.length}: ${title}`);
    sheet.set(h('p', {}, text), h('div', {class: 'row-actions'},
      step > 0 ? h('button', {type: 'button', class: 'btn', onclick: () => { step--; render(); }}, 'Back') : null,
      step < TOUR.length - 1 ? h('button', {type: 'button', class: 'btn primary', onclick: () => { step++; render(); }}, 'Next')
        : h('button', {type: 'button', class: 'btn primary', onclick: () => sheet.close()}, 'Start using it')));
    sheet.body.querySelector('.btn.primary')?.focus();
  };
  sheet.dialog.addEventListener('close', () => {
    for (const b of $('tabs').querySelectorAll('button')) b.classList.remove('tour-focus');
    try { localStorage.setItem('navi-staff-tour-v1', '1'); } catch { /* private mode */ }
    go('today', {replace: true});
  });
  render();
}
on('tour', tour);
function firstRunTour() {
  let done = false;
  try { done = localStorage.getItem('navi-staff-tour-v1') === '1'; } catch { done = true; }
  if (!done) tour();
}

/* ---------- Boot ---------- */
buildTabs();
bindSignin();
bindReset();
$('bellButton').addEventListener('click', openNotices);
$('planeButton').addEventListener('click', () => go('messages'));
$('searchButton').addEventListener('click', openSearch);
window.addEventListener('hashchange', () => {
  const id = location.hash.replace('#', '');
  if (!$('shell').hidden && TABS.some(t => t.id === id) && current?.id !== id) go(id, {replace: true});
});
/* Back and forward: close any sheet, show the tab in the address, and let the tab restore its
   own state (Messages closes or reopens a conversation). */
window.addEventListener('popstate', event => {
  if ($('shell').hidden) return;
  closeAllSheets();
  const id = location.hash.replace('#', '');
  const tab = TABS.some(t => t.id === id) ? id : 'today';
  if (current?.id !== tab) go(tab, {replace: true});
  emit('history', event.state || {});
});
on('unread', total => { setCount($('planeCount'), total, 'Messages'); const tabCount = $('tabMessagesCount'); if (tabCount) setCount(tabCount, total); });
on('announce', announce);
window.addEventListener('pagehide', event => { if (!event.persisted) wipe(); });
if (location.protocol === 'file:') {
  $('bootMessage').textContent = 'Open https://staff.letsnavi.com to use the staff workspace.';
} else start().catch(showStartError);
