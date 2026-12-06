/* Today tab: a greeting, work waiting for your review, what is due soon, today's meetings, your
   onboarding until it is booked, a team pulse for leads and a few numbers for your department. */
import {optional} from './api.js';
import {state, loadTasks, nameOf, myName, person, below, hasReports, seesEveryone, emit, boardFlow} from './store.js';
import {h, dueInfo, dueThisWeek, fmtTime, chicagoDay, sectionHead, empty, button, ZONE} from './ui.js';
import {meetingsToday, onboardingBooked, onboardingDates, answerLine} from './calendar.js';

let panel = null, epoch = 0;
// Today stays short on a phone: each task list shows its most urgent few and links to the rest.
const SHORT = 5;

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-US', {timeZone: ZONE, hour: 'numeric', hourCycle: 'h23'}).format(new Date()));
  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const name = myName();
  // /api/staff/me gives the seat's company title ("UH Marketing Execution & Campus Lead"); the
  // directory gives the working job title Ammar set ("CMO") when there is one, as the People list does.
  const title = person(state.me.user_id)?.title || state.me.title;
  return h('div', {class: 'hello'}, h('p', {class: 'hello-line'}, name ? `${part}, ${name.split(' ')[0]}` : part), h('p', {class: 'muted'}, title));
}

function taskRow(t, extra) {
  const due = dueInfo(t.due_at, t.status === 'done');
  return h('li', {}, h('button', {type: 'button', class: `list-row task-row${due ? ` due-${due.level}` : ''}`, onclick: () => emit('go', {tab: 'board', taskId: t.id})},
    h('span', {class: 't'}, h('b', {}, t.title), h('span', {class: 'sub'}, extra(t))),
    due ? h('span', {class: `due ${due.level}`}, due.text) : null));
}

/* The first SHORT tasks (already most urgent first) and, when there are more, a button to all of them. */
function shortList(tasks, row, seeAll) {
  return [h('ul', {class: 'plain-list'}, tasks.slice(0, SHORT).map(row)),
    tasks.length > SHORT ? h('div', {class: 'row-actions'}, button(`See all ${tasks.length} on the Board`, seeAll, 'ghost')) : null];
}

function card(title, body, ...actions) {
  return h('section', {class: 'card'}, sectionHead(title, ...actions), body);
}

function numberCard(label, value, note) {
  return h('div', {class: 'metric'}, h('strong', {}, value), h('span', {}, label), note ? h('small', {}, note) : null);
}

async function departmentNumbers() {
  const me = state.me, out = [];
  const jobs = [];
  if (me.workspaces.includes('marketing')) jobs.push(optional('/api/staff/marketing').then(d => {
    if (!d) return;
    const rows = d.campaigns || [];
    const signups = rows.reduce((n, c) => n + (c.confirmed_signups || 0) + (c.link_signups || 0), 0);
    out.push(numberCard(d.scope === 'own' ? 'Signups from your campaign' : 'Signups from all campaigns', signups.toLocaleString('en-US'), rows.length === 1 ? `Code ${rows[0].code}` : `${rows.length} campaigns`));
  }));
  // Company-wide money stays with Ammar and the CFO, as on the old dashboard.
  if (['owner', 'board_cfo'].includes(me.seat)) jobs.push(optional('/api/staff/revenue').then(d => {
    if (!d) return;
    for (const row of (d.currencies || []).slice(0, 2)) out.push(numberCard(`Ticket sales (${row.currency.toUpperCase()})`,
      new Intl.NumberFormat('en-US', {style: 'currency', currency: row.currency.toUpperCase()}).format(row.customer_spend_cents / 100), `${row.paid_orders} paid orders`));
    if (!(d.currencies || []).length) out.push(numberCard('Ticket sales', '—', 'No paid orders yet'));
  }));
  if (me.workspaces.includes('data')) jobs.push(optional('/api/staff/data/overview').then(d => {
    if (!d) return;
    out.push(numberCard('LetsNavi accounts', d.accounts.toLocaleString('en-US'), `${d.accounts_created_today} new today`));
  }));
  await Promise.allSettled(jobs);
  return out;
}

async function render() {
  const mine = ++epoch;
  const me = state.me;
  panel.replaceChildren(greeting(), h('p', {class: 'muted'}, 'Loading your day…'));
  // With the board flow, "team" is your own work plus reviews owed to you and shared work.
  const scope = boardFlow() ? 'team' : 'mine';
  const [tasksResult, meetingsResult, onboardingResult, numbersResult] = await Promise.allSettled([
    state.caps.tasks ? loadTasks(scope) : Promise.resolve([]),
    state.caps.calendar ? meetingsToday() : Promise.resolve([]),
    state.caps.calendar ? onboardingBooked() : Promise.resolve(true),
    departmentNumbers(),
  ]);
  if (mine !== epoch || !state.me) return;
  const tasks = tasksResult.status === 'fulfilled' ? tasksResult.value : [];
  const meetings = meetingsResult.status === 'fulfilled' ? meetingsResult.value : [];
  const blocks = [greeting()];

  const canBook = state.caps.meeting_permissions?.can_schedule_onboarding === true && me.seat !== 'owner';
  if (canBook && onboardingResult.status === 'fulfilled' && !onboardingResult.value) {
    blocks.push(h('section', {class: 'card accent-card'}, sectionHead('Your onboarding'),
      h('p', {}, `Book a short call with Ammar to get set up. Pick any open time from ${onboardingDates()}.`),
      h('div', {class: 'row-actions'}, button('Book onboarding', () => emit('go', {tab: 'calendar', book: true}), 'primary'))));
  }

  if (tasksResult.status === 'rejected') blocks.push(card('Tasks', empty('Tasks did not load', tasksResult.reason.message, button('Try again', render))));
  // Only work submitted to you (you are its reviewer), the same rule the bell uses. Managers higher up
  // may also approve, but that work shows on the team board, not here. Longest waiting first.
  const waiting = t => Date.parse(t.submitted_at || t.updated_at) || 0;
  const review = tasks.filter(t => t.status === 'submitted' && t.reviewer_id === me.user_id).sort((a, b) => waiting(a) - waiting(b));
  if (boardFlow()) blocks.push(card('Needs your review', review.length
    ? shortList(review, t => taskRow(t, x => `From ${x.assignee_name || nameOf(x.assignee_id)}`), () => emit('go', {tab: 'board', scope: 'mine', column: 'submitted', due: '', review: 'me'}))
    : empty('Nothing to review', 'When someone submits work to you, it shows up here.')));

  // Your open work due within 7 Chicago days, the Board's "Due in the next 7 days" rule.
  // Overdue first, oldest first, then the soonest due.
  const due = tasks.filter(t => t.assignee_id === me.user_id && dueThisWeek(t))
    .sort((a, b) => new Date(a.due_at) - new Date(b.due_at));
  if (state.caps.tasks) blocks.push(card('Due soon', due.length
    ? shortList(due, t => taskRow(t, x => `Asked by ${x.creator_name || nameOf(x.created_by)}`), () => emit('go', {tab: 'board', scope: 'mine', person: me.user_id, due: 'week', column: due[0].status}))
    : empty('Nothing due this week', 'Tasks with a due date in the next 7 days appear here, overdue ones first.')));

  const day = chicagoDay(Date.now());
  const todays = meetings.filter(m => m.status === 'active' && chicagoDay(m.occurs_at || m.starts_at) === day);
  if (state.caps.calendar) blocks.push(card('Today', todays.length
    ? h('ul', {class: 'plain-list'}, todays.map(m => h('li', {}, h('button', {type: 'button', class: 'list-row', onclick: () => emit('go', {tab: 'calendar', meetingId: m.id})},
      h('span', {class: 'time'}, fmtTime(m.occurs_at || m.starts_at)), h('span', {class: 't'}, h('b', {}, m.title), h('span', {class: 'sub'}, answerLine(m)))))))
    : empty('No meetings today', null)));

  // Without the board flow the server lists only tasks you hold or created, so team numbers
  // would be wrong and "Open team board" would fall back to Mine: no team pulse then.
  if (hasReports() && state.caps.tasks && boardFlow()) {
    const team = below();
    const teamTasks = tasks.filter(t => team.has(t.assignee_id));
    const count = s => teamTasks.filter(t => t.status === s).length;
    const overdue = teamTasks.filter(t => t.status !== 'done' && dueInfo(t.due_at)?.level === 'overdue').length;
    blocks.push(card('Team pulse', h('div', {class: 'metrics'},
      numberCard('To do', String(count('todo'))), numberCard('Doing', String(count('in_progress'))),
      numberCard('Submitted', String(count('submitted'))), numberCard('Done', String(count('done'))),
      numberCard('Overdue', String(overdue))), button('Open team board', () => emit('go', {tab: 'board', scope: 'team'}), 'ghost')));
  }

  if (seesEveryone() && boardFlow()) {
    blocks.push(card('Company overview', h('p', {}, 'See every person\'s assigned, doing, submitted, done and overdue work in one table.'),
      button('Open the team overview', () => emit('go', {tab: 'board', scope: 'all', mastery: true}), 'ghost')));
  }

  const numbers = numbersResult.status === 'fulfilled' ? numbersResult.value : [];
  if (numbers.length) blocks.push(card('Your numbers', h('div', {class: 'metrics'}, numbers)));
  panel.replaceChildren(h('div', {class: 'today-grid'}, blocks));
}

export default {
  show(node) { panel = node; render(); },
  hide() { epoch++; },
  reset() { epoch++; panel = null; },
};
