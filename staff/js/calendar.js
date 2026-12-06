/* Calendar tab: two weeks at a time as an agenda with a day strip and Previous / Next, meeting
   details with who is invited, Yes / No answers, the meeting composer for people allowed to host,
   onboarding booking for everyone, and .ics downloads for Google or Outlook. Chicago wall-clock
   maths comes from calendar-time.js (tested in check/calendar-time.test.mjs). */
import {api, actionId, settle} from './api.js';
import {state, nameOf, myName, emit} from './store.js';
import {h, icon, pill, fmtDay, fmtTime, chicagoDay, segmented, empty, field, select, button, announce, sectionHead, ZONE} from './ui.js';
import {openSheet} from './sheet.js';

const SCOPES = {team: 'Everyone at LetsNavi', restricted: 'Only invited people', board: 'Leadership', development: 'Development', marketing: 'Marketing', data: 'Data'};
/* The server knows accepted, declined and pending, and pending also means "not answered yet", so
   there is no Maybe: an unanswered invitation shows Yes and No with neither pressed. */
const ANSWERS = [{value: 'accepted', label: 'Yes'}, {value: 'declined', label: 'No'}];
const SHOWN_DAYS = 14;
let panel = null, day = '', epoch = 0, onboardingCache = null, viewFrom = '';
const taken = new Set(); // onboarding starts the server said someone else just booked

const time = () => NaviCalendarTime;
function weekStartOf(d) {
  const weekday = new Date(`${d}T12:00:00Z`).getUTCDay(); // 0 Sunday
  return time().addDays(d, -((weekday + 6) % 7));
}
function weekStart() { return weekStartOf(chicagoDay(Date.now())); }
function shownFrom() { return viewFrom || weekStart(); }
function range(startDay, days) {
  return {start: time().instant(`${startDay}T00:00`, ZONE), end: time().instant(`${time().addDays(startDay, days)}T00:00`, ZONE)};
}
const startOf = m => m.occurs_at || m.starts_at;
const endOf = m => m.occurs_until || m.ends_at;
const isHost = m => m.created_by === state.me?.user_id;

/* Your meetings from startDay for `days` days (the API allows at most 62 days per read), earliest first. */
async function meetingsFrom(startDay, days) {
  const e = state.epoch;
  const {start, end} = range(startDay, days);
  const page = await api(`/api/staff/hq/meetings?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`);
  if (e !== state.epoch) return null;
  return (page.items || []).sort((a, b) => new Date(startOf(a)) - new Date(startOf(b)));
}

/* The two weeks the Calendar tab is showing. */
export async function loadMeetings() {
  if (!state.caps.calendar) return [];
  const items = await meetingsFrom(shownFrom(), SHOWN_DAYS);
  if (!items) return [];
  state.meetings = items;
  return state.meetings;
}

/* Today's meetings for the Today tab, whatever weeks the Calendar tab is showing. */
export async function meetingsToday() {
  if (!state.caps.calendar) return [];
  return (await meetingsFrom(chicagoDay(Date.now()), 1)) || [];
}

/* There is no meeting "kind" yet, so an onboarding meeting is one whose title says onboarding.
   It counts as yours only if you booked it, or it was booked for you ("Onboarding with Ammar — <your
   name>"): Adan is invited to marketers' onboardings, and theirs must not hide his own card.
   An onboarding stays "done" after it has happened: onboardingBooked() looks from 60 days ahead back
   to when onboarding started, 60 days per read (the API allows at most 62). */
const ONBOARDING_FROM = '2026-11-01'; // no onboarding meeting is older than this
const ONBOARDING_READS = 12;
export function isMyOnboarding(m, me = state.me?.user_id, name = myName()) {
  if (m.status !== 'active' || !/onboarding/i.test(m.title || '')) return false;
  if (m.created_by === me) return true;
  if (!name) return false;
  const title = m.title.trim().toLowerCase(), who = name.trim().toLowerCase();
  if (!title.endsWith(who)) return false;
  return /[—–-]\s*$/.test(title.slice(0, title.length - who.length));
}
export async function onboardingBooked() {
  if (onboardingCache !== null) return onboardingCache;
  const today = chicagoDay(Date.now());
  // Onboarding can be booked up to 60 days ahead: read from yesterday to 60 days on, then step back.
  let from = time().addDays(today, -1), days = 61, found = false;
  for (let i = 0; i < ONBOARDING_READS && !found; i++) {
    const items = await meetingsFrom(from, days);
    if (!items) return false;
    found = items.some(m => isMyOnboarding(m));
    if (from <= ONBOARDING_FROM) break;
    days = 60;
    from = time().addDays(from, -days);
  }
  onboardingCache = found;
  return onboardingCache;
}

function canBook() { return state.caps.meeting_permissions?.can_schedule_onboarding === true && state.me.seat !== 'owner'; }
function canHost() { const p = state.caps.meeting_permissions || {}; return p.can_host_meetings === true && p.can_edit_calendars === true; }

function answerLabel(r) { return r === 'accepted' ? 'Going' : r === 'declined' ? 'Not going' : 'Not answered'; }
export function answerLine(m) {
  if (isHost(m)) return 'You are hosting';
  return m.response === 'accepted' ? 'You said yes' : m.response === 'declined' ? 'You said no' : 'You have not answered';
}

function meetingRow(m) {
  return h('li', {}, h('button', {type: 'button', class: `list-row meeting${m.status === 'cancelled' ? ' cancelled' : ''}`, onclick: () => openMeeting(m.id)},
    h('span', {class: 'time'}, fmtTime(startOf(m)), h('small', {}, fmtTime(endOf(m)))),
    h('span', {class: 't'}, h('b', {}, m.title), h('span', {class: 'sub'}, SCOPES[m.scope] || m.scope)),
    m.status === 'cancelled' ? pill('Cancelled', 'muted-tag') : isHost(m) ? pill('Hosting')
      : pill(answerLabel(m.response), m.response === 'accepted' ? 'yes' : m.response === 'declined' ? 'no' : '')));
}

/* "Dec 7 – Dec 20" for the dates on screen. */
function rangeLabel(first, days) {
  const f = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', {timeZone: 'UTC', month: 'short', day: 'numeric'});
  return `${f(first)} – ${f(time().addDays(first, days - 1))}`;
}
async function showWeeks(from) {
  viewFrom = from === weekStart() ? '' : from;
  day = '';
  await render();
}
function rangeNav() {
  const first = shownFrom();
  return h('div', {class: 'range-nav', role: 'group', 'aria-label': 'Change the dates shown'},
    h('button', {type: 'button', class: 'icon-btn', 'aria-label': 'Previous two weeks', onclick: () => showWeeks(time().addDays(first, -SHOWN_DAYS))}, icon('back')),
    h('span', {class: 'range-label', 'aria-live': 'polite'}, rangeLabel(first, SHOWN_DAYS)),
    h('button', {type: 'button', class: 'icon-btn', 'aria-label': 'Next two weeks', onclick: () => showWeeks(time().addDays(first, SHOWN_DAYS))}, icon('chevron')),
    viewFrom ? button('This week', () => showWeeks(weekStart()), 'ghost') : null);
}

function strip(meetings) {
  const first = shownFrom();
  const days = Array.from({length: SHOWN_DAYS}, (_, i) => time().addDays(first, i));
  const today = chicagoDay(Date.now());
  const nav = h('div', {class: 'day-strip', role: 'group', 'aria-label': 'Choose a day'});
  nav.append(h('button', {type: 'button', class: 'day all', 'aria-pressed': String(!day), onclick: () => { day = ''; draw(); }}, 'All'));
  for (const d of days) {
    const count = meetings.filter(m => m.status === 'active' && chicagoDay(startOf(m)) === d).length;
    const date = new Date(`${d}T12:00:00Z`);
    const label = date.toLocaleDateString('en-US', {timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric'});
    nav.append(h('button', {type: 'button', class: `day${d === today ? ' today' : ''}`, 'aria-pressed': String(day === d), 'aria-label': `${label}, ${count} meeting${count === 1 ? '' : 's'}`, onclick: () => { day = d; draw(); }},
      h('span', {class: 'wd', 'aria-hidden': 'true'}, date.toLocaleDateString('en-US', {timeZone: 'UTC', weekday: 'narrow'})),
      h('span', {class: 'dn', 'aria-hidden': 'true'}, String(date.getUTCDate())),
      h('span', {class: `dot${count ? ' on' : ''}`, 'aria-hidden': 'true'})));
  }
  return nav;
}

function draw() {
  if (!panel) return;
  const meetings = state.meetings || [];
  const bar = h('div', {class: 'toolbar'});
  if (canBook()) bar.append(button('Book onboarding', openBooking, 'primary'));
  if (canHost()) bar.append(h('button', {type: 'button', class: 'btn primary', onclick: () => openComposer()}, icon('plus'), 'New meeting'));
  bar.append(h('a', {class: 'btn ghost', href: '/company-calendar.ics', download: 'letsnavi-company.ics'}, 'Company calendar (.ics)'));
  const shown = meetings.filter(m => !day || chicagoDay(startOf(m)) === day);
  const groups = new Map();
  for (const m of shown) { const d = chicagoDay(startOf(m)); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(m); }
  const agenda = h('div', {class: 'agenda'});
  if (!shown.length) agenda.append(empty(day ? 'No meetings that day' : 'No meetings in these two weeks', canHost() ? 'Use New meeting to invite people.' : null));
  for (const [d, list] of groups) agenda.append(h('section', {class: 'card'}, sectionHead(fmtDay(`${d}T18:00:00Z`)), h('ul', {class: 'plain-list'}, list.map(meetingRow))));
  panel.replaceChildren(bar, h('p', {class: 'muted small'}, 'Times are Chicago time.'), rangeNav(), strip(meetings), agenda);
}

async function render(args = {}) {
  if (!panel) return;
  const mine = ++epoch;
  if (!state.caps.calendar) { panel.replaceChildren(empty('The calendar is not switched on', 'Meetings will appear here once the calendar is turned on for your account.')); return; }
  if (!state.meetings || !panel.querySelector('.range-nav')) panel.replaceChildren(h('p', {class: 'muted'}, 'Loading meetings…'));
  try { await loadMeetings(); } catch (error) {
    if (mine === epoch) panel.replaceChildren(empty('Meetings did not load', error.message, button('Try again', () => render())));
    return;
  }
  if (mine !== epoch) return;
  draw();
  if (args.meetingId) openMeeting(args.meetingId);
  if (args.book && canBook()) openBooking();
}

/* ---------- Meeting detail ---------- */
function download(m) {
  const url = URL.createObjectURL(new Blob([time().calendar([m])], {type: 'text/calendar;charset=utf-8'}));
  const a = h('a', {href: url, download: `letsnavi-${chicagoDay(startOf(m))}.ics`});
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce('Downloaded. Open the file to add it to Google Calendar or Outlook.');
}

/* A meeting outside the two weeks on screen (an invitation in the bell can be months away): look
   ahead about a year and back about four months, 56 days per read, and stop at the first match. */
async function findMeeting(id) {
  const base = weekStart(), STEP = 56;
  const starts = [...Array.from({length: 7}, (_, i) => time().addDays(base, i * STEP)), time().addDays(base, -STEP), time().addDays(base, -2 * STEP)];
  for (const from of starts) {
    const items = await meetingsFrom(from, STEP);
    if (!items) return null;
    const m = items.find(x => x.id === id);
    if (m) return m;
  }
  return null;
}

export function openMeeting(id) {
  const m = (state.meetings || []).find(x => x.id === id);
  const sheet = openSheet({title: m ? m.title : 'Meeting'});
  if (m) { fillMeeting(sheet, m); return sheet; }
  sheet.set(h('p', {class: 'muted'}, 'Finding this meeting…'));
  findMeeting(id).then(async found => {
    if (!sheet.dialog.open) return;
    if (!found) { sheet.set(empty('We could not find this meeting', 'It may have been cancelled, or it is more than a year away.')); return; }
    // Show the weeks it is in, so the calendar behind the sheet matches it.
    viewFrom = weekStartOf(chicagoDay(startOf(found)));
    if (viewFrom === weekStart()) viewFrom = '';
    day = '';
    await loadMeetings().catch(() => {});
    draw();
    if (!sheet.dialog.open) return;
    sheet.setTitle(found.title);
    fillMeeting(sheet, (state.meetings || []).find(x => x.id === id) || found);
  }).catch(error => { if (sheet.dialog.open) sheet.set(empty('This meeting did not load', error.message)); });
  return sheet;
}

function fillMeeting(sheet, m) {
  const message = h('p', {class: 'form-message', 'aria-live': 'polite'});
  // The host has their own row; "Invited" lists only the people asked to come.
  const invited = [...new Set((m.invited_ids || []).filter(x => x && x !== m.created_by))];
  let url = null;
  try { const u = new URL(m.join_url || m.outlook_join_url || ''); if (u.protocol === 'https:' && ['teams.microsoft.com', 'teams.live.com', 'meet.google.com'].includes(u.hostname)) url = u.href; } catch { /* no link */ }
  // A pending answer presses neither button. The host is not asked whether they are going.
  const rsvp = m.status === 'active' && !isHost(m) ? segmented('Are you going?', ANSWERS, m.response, async value => {
    message.textContent = 'Saving your answer…';
    try {
      const saved = await api(`/api/staff/hq/meetings/${encodeURIComponent(m.id)}/rsvp`, {method: 'PUT', body: {response: value, version: m.response_version, meeting_version: m.version}});
      Object.assign(m, saved);
      message.textContent = '';
      announce(value === 'accepted' ? 'You said yes.' : 'You said no.');
      draw();
    } catch (error) {
      message.textContent = error.message;
      if (error.status === 409) { await loadMeetings().catch(() => {}); draw(); }
    }
  }) : null;
  const everyone = m.scope === 'restricted' ? 'Only the host.' : `Everyone who can see it (${SCOPES[m.scope] || m.scope}).`;
  sheet.set(
    h('p', {class: 'when'}, `${fmtDay(startOf(m))}, ${fmtTime(startOf(m))} – ${fmtTime(endOf(m))} (Chicago time)`),
    m.status === 'cancelled' ? h('p', {class: 'review-note'}, 'This meeting was cancelled.') : null,
    h('dl', {class: 'meta'}, h('dt', {}, 'Who can see it'), h('dd', {}, SCOPES[m.scope] || m.scope), h('dt', {}, 'Host'), h('dd', {}, nameOf(m.created_by)),
      m.recurrence !== 'none' ? [h('dt', {}, 'Repeats'), h('dd', {}, m.recurrence === 'weekdays' ? 'Every weekday' : 'Every week')] : null),
    h('h3', {}, 'Invited'), invited.length ? h('ul', {class: 'chips'}, invited.map(id => h('li', {class: 'tag'}, nameOf(id)))) : h('p', {class: 'muted'}, everyone),
    rsvp ? [h('h3', {}, 'Your answer'), rsvp, m.recurrence !== 'none' ? h('p', {class: 'hint'}, 'Your answer covers the whole series.') : null] : null,
    isHost(m) && m.status === 'active' ? h('p', {class: 'hint'}, 'You are hosting this meeting.') : null,
    message,
    h('div', {class: 'row-actions wrap'}, url ? h('a', {class: 'btn primary', href: url, target: '_blank', rel: 'noopener noreferrer'}, 'Join the call') : null,
      button('Add to Google or Outlook', () => download(m), 'ghost'),
      canHost() && m.can_manage && m.status === 'active' ? button('Edit', () => { sheet.close(); openComposer(m); }, 'ghost') : null,
      canHost() && m.can_manage && m.status === 'active' ? button('Cancel meeting', async () => {
        if (!confirm('Cancel this meeting for everyone invited?')) return;
        try { await api(`/api/staff/hq/meetings/${encodeURIComponent(m.id)}/cancel`, {method: 'POST', body: {version: m.version}}); sheet.close(); announce('Meeting cancelled.'); await loadMeetings(); draw(); }
        catch (error) { message.textContent = error.message; }
      }, 'danger') : null));
}

/* ---------- Composer (hosts only; same rules as the old dashboard) ---------- */
async function openComposer(row = null) {
  const sheet = openSheet({title: row ? 'Edit meeting' : 'New meeting'});
  sheet.set(h('p', {class: 'muted'}, 'Loading people…'));
  let people = [];
  try { people = await api('/api/staff/hq/meetings/people'); } catch (error) { sheet.set(empty('Could not load the people list', error.message)); return; }
  const zone = row?.timezone || ZONE;
  const form = h('form', {class: 'form', novalidate: true});
  const title = h('input', {name: 'title', maxlength: 200, required: true});
  const link = h('input', {name: 'join_url', type: 'url', placeholder: 'https://meet.google.com/…'});
  const scopeKeys = ['team', ...(state.me.departments?.length ? state.me.departments : state.me.workspaces), 'restricted'];
  const scope = select('scope', [...new Set(scopeKeys)].map(k => [k, SCOPES[k] || k]), row?.scope || 'team');
  const starts = h('input', {name: 'starts_at', type: 'datetime-local', required: true});
  const ends = h('input', {name: 'ends_at', type: 'datetime-local', required: true});
  const repeat = select('recurrence', [['none', 'Does not repeat'], ['weekdays', 'Every weekday'], ['weekly', 'Every week']], row?.recurrence || 'none');
  const until = h('input', {name: 'until', type: 'date'});
  const invites = h('fieldset', {class: 'invites'}, h('legend', {}, 'Invite people'));
  for (const p of people) {
    const id = `inv-${p.user_id}`;
    invites.append(h('div', {class: 'check'}, h('input', {type: 'checkbox', id, value: p.user_id, checked: row?.invited_ids?.includes(p.user_id) || undefined}), h('label', {for: id}, p.display_name || 'Staff member')));
  }
  if (row) {
    title.value = row.title; link.value = row.join_url || '';
    starts.value = time().local(row.starts_at, zone); ends.value = time().local(row.ends_at, zone); until.value = row.until || '';
  }
  const message = h('p', {class: 'form-message', 'aria-live': 'polite'});
  form.append(field('Title', title), field('Teams or Google Meet link (optional)', link), field('Who can see it', scope),
    field(`Starts (${zone === ZONE ? 'Chicago time' : zone})`, starts), field('Ends', ends), field('Repeat', repeat), field('Last date (for repeating meetings)', until),
    invites, message, h('div', {class: 'row-actions'}, h('button', {type: 'submit', class: 'btn primary'}, row ? 'Save meeting' : 'Create meeting')));
  sheet.set(form);
  title.focus();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    let body;
    try {
      body = {title: title.value.trim(), scope: scope.value, starts_at: time().instant(starts.value, zone), ends_at: time().instant(ends.value, zone), timezone: zone,
        join_url: link.value.trim() || null, recurrence: repeat.value, until: repeat.value === 'none' ? null : (until.value || null),
        invited_ids: [...invites.querySelectorAll('input:checked')].map(i => i.value)};
    } catch (error) { message.textContent = error.message; return; }
    if (!body.title) { message.textContent = 'Give the meeting a title.'; return; }
    if (body.recurrence !== 'none' && !body.until) { message.textContent = 'Choose the last date for a repeating meeting.'; return; }
    if (new Date(body.ends_at) <= new Date(body.starts_at)) { message.textContent = 'End the meeting after it starts.'; return; }
    const key = `meeting:${JSON.stringify(body)}`;
    try {
      if (row) await api(`/api/staff/hq/meetings/${encodeURIComponent(row.id)}`, {method: 'PUT', body: {...body, version: row.version}});
      else { await api('/api/staff/hq/meetings', {method: 'POST', body: {...body, request_id: actionId(key)}}); settle(key); }
      sheet.close();
      announce(row ? 'Meeting saved.' : 'Meeting created and invitations sent.');
      await loadMeetings(); draw();
    } catch (error) { message.textContent = error.message; }
  });
}

/* ---------- Onboarding booking ---------- */
const SLOT_TIMES = ['10:00', '11:00', '13:00', '14:00', '15:00', '16:00'];
export function slotDays() {
  // Ammar set onboarding for Monday 7 to Friday 11 December 2026. Once that week has passed,
  // offer the next five weekdays so the card never shows an empty list.
  const fixed = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
  const today = chicagoDay(Date.now());
  if (fixed.some(d => d >= today)) return fixed;
  const out = [];
  for (let i = 1; out.length < 5; i++) { const d = time().addDays(today, i); const wd = new Date(`${d}T12:00:00Z`).getUTCDay(); if (wd > 0 && wd < 6) out.push(d); }
  return out;
}

/* "Monday 7 to Friday 11 December", or "Monday 28 December to Friday 1 January" across a month. */
export function onboardingDates() {
  const days = slotDays(), first = days[0], last = days[days.length - 1];
  const words = (d, month) => {
    const date = new Date(`${d}T12:00:00Z`);
    const weekday = date.toLocaleDateString('en-US', {timeZone: 'UTC', weekday: 'long'});
    return `${weekday} ${date.getUTCDate()}${month ? ` ${date.toLocaleDateString('en-US', {timeZone: 'UTC', month: 'long'})}` : ''}`;
  };
  return `${words(first, first.slice(0, 7) !== last.slice(0, 7))} to ${words(last, true)}`;
}

/* Ammar's calendar is private, but the server lists when he is taken (start and end only, no titles
   or people), so those times are greyed out before you pick. An older backend without that read, or
   a failed read, falls back quietly to finding out when the server refuses the time. A refused time
   is remembered and greyed out for the rest of the visit. */
function isTakenError(error) {
  return error.status === 409 || (error.status === 422 && /taken/i.test(error.detail || ''));
}

async function openBooking() {
  const sheet = openSheet({title: 'Book your onboarding'});
  const marketer = String(state.me.seat || '').startsWith('marketing_') && state.me.seat !== 'marketing_uh-adan';
  const adan = h('input', {type: 'checkbox', id: 'bookAdan'});
  const message = h('p', {class: 'form-message', 'aria-live': 'polite'});
  const slots = h('div', {class: 'slots'});
  const confirmButton = h('button', {type: 'button', class: 'btn primary', disabled: true, onclick: book}, 'Book this time');
  let chosen = null, busy = [], ammarBusy = [];
  const days = slotDays();
  const span = Math.round((Date.parse(`${days[days.length - 1]}T12:00:00Z`) - Date.parse(`${days[0]}T12:00:00Z`)) / 86400000) + 1;
  const offered = range(days[0], span);

  // Your own meetings on those days, so you are not offered a time you are already busy, and the
  // times Ammar is taken. A read that fails leaves the slots as they were.
  async function loadBusy() {
    await Promise.all([
      (async () => {
        try { busy = ((await meetingsFrom(days[0], span)) || []).filter(m => m.status === 'active'); }
        catch { busy = (state.meetings || []).filter(m => m.status === 'active'); }
      })(),
      (async () => {
        try {
          const page = await api(`/api/staff/hq/meetings/onboarding/busy?start=${encodeURIComponent(offered.start)}&end=${encodeURIComponent(offered.end)}`);
          ammarBusy = (page?.items || []).filter(b => b && Number.isFinite(Date.parse(b.starts_at)) && Number.isFinite(Date.parse(b.ends_at)));
        } catch { /* an older backend (404) or a failed read: keep what we knew */ }
      })(),
    ]);
  }
  // Half-open times: a meeting that ends at 10:00 leaves a 10:00 start free.
  const overlaps = (aStart, aEnd, bStart, bEnd) => Date.parse(aStart) < Date.parse(bEnd) && Date.parse(aEnd) > Date.parse(bStart);
  function paint() {
    chosen = null; confirmButton.disabled = true;
    const groups = [];
    for (const d of days) {
      const buttons = [];
      for (const t of SLOT_TIMES) {
        const start = time().instant(`${d}T${t}`, ZONE), end = new Date(Date.parse(start) + 30 * 60000).toISOString();
        const past = Date.parse(start) < Date.now() + 3600000;
        const clash = busy.some(m => overlaps(startOf(m), endOf(m), start, end));
        const ammar = ammarBusy.some(x => overlaps(x.starts_at, x.ends_at, start, end));
        const gone = taken.has(start);
        const b = h('button', {type: 'button', class: 'slot', 'aria-pressed': 'false', disabled: past || clash || ammar || gone || undefined, dataset: {start},
          'aria-label': `${fmtDay(start)} at ${fmtTime(start)}${gone ? ', just taken' : clash ? ', you already have a meeting' : ammar ? ', taken' : past ? ', too soon' : ''}`,
          onclick: () => { chosen = {start, end}; for (const s of slots.querySelectorAll('.slot')) s.setAttribute('aria-pressed', String(s === b)); confirmButton.disabled = false; message.textContent = `${fmtDay(start)} at ${fmtTime(start)} selected.`; }}, fmtTime(start));
        buttons.push(b);
      }
      groups.push(h('div', {class: 'slot-day'}, h('h3', {}, fmtDay(`${d}T18:00:00Z`)), h('div', {class: 'slot-row'}, buttons)));
    }
    slots.replaceChildren(...groups);
  }

  sheet.set(h('p', {class: 'muted'}, 'Loading open times…'));
  await loadBusy();
  if (!sheet.dialog.open) return;
  paint();
  sheet.set(h('p', {}, 'Pick a 30-minute time. Ammar is always invited. Times are Chicago time.'), slots,
    marketer ? h('div', {class: 'check'}, adan, h('label', {for: 'bookAdan'}, 'Also invite Adan (Marketing lead)')) : null,
    message, h('div', {class: 'row-actions'}, confirmButton));

  async function book() {
    if (!chosen) return;
    const name = myName();
    const body = {title: `Onboarding with Ammar${name ? ` — ${name}` : ''}`, starts_at: chosen.start, ends_at: chosen.end, timezone: ZONE, recurrence: 'none', until: null, join_url: null, include_adan: marketer && adan.checked};
    const key = `onboarding:${JSON.stringify(body)}`;
    confirmButton.disabled = true; message.textContent = 'Booking…';
    try {
      await api('/api/staff/hq/meetings/onboarding', {method: 'POST', body: {...body, request_id: actionId(key)}});
      settle(key);
      onboardingCache = true;
      sheet.close();
      announce(`Onboarding booked for ${fmtDay(chosen.start)} at ${fmtTime(chosen.start)}. Ammar is invited.`);
      emit('notices:refresh');
      await loadMeetings(); draw();
    } catch (error) {
      if (!isTakenError(error)) { confirmButton.disabled = false; message.textContent = error.message; return; }
      // Nothing was booked, so the next try at this time gets a fresh request id. Read Ammar's
      // taken times again: more than this one may have gone.
      settle(key);
      taken.add(chosen.start);
      await loadBusy();
      if (!sheet.dialog.open) return;
      paint();
      message.textContent = error.detail || 'That time was just taken. Pick another.';
      slots.querySelector('.slot:not([disabled])')?.focus();
    }
  }
}

export default {
  show(node, args = {}) { panel = node; render(args); },
  hide() { epoch++; },
  reset() { epoch++; panel = null; day = ''; viewFrom = ''; onboardingCache = null; taken.clear(); },
};
