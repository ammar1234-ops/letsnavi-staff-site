/* Board tab: tasks in four columns (To do, Doing, Submitted, Done), the review flow
   (pull, submit, approve, send back, reopen, share, edit), the new-task composer and, for Ammar and
   Sameer, the per-person overview. The server's `can` list decides which buttons appear.
   When the server has no board flow yet, it falls back to To do / Doing / Done and the old PATCH. */
import {api, actionId, settle} from './api.js';
import {state, loadTasks, nameOf, person, hasReports, seesEveryone, boardFlow, allowed, upsertTask, emit} from './store.js';
import {h, kids, icon, pill, dueInfo, dueThisWeek, fmtWhen, ago, segmented, empty, field, select, button, deptLabel, announce, ZONE} from './ui.js';
import {openSheet} from './sheet.js';

const COLUMNS = [['todo', 'To do'], ['in_progress', 'Doing'], ['submitted', 'Submitted'], ['done', 'Done']];
const ACTION_LABELS = {pull: 'Pull into Doing', submit: 'Submit', approve: 'Approve', send_back: 'Send back', reopen: 'Reopen', share: 'Share with my team', unshare: 'Stop sharing', edit: 'Edit'};
const STATE_LABELS = {todo: 'To do', in_progress: 'Doing', submitted: 'Submitted', done: 'Done'};
let panel = null, scope = 'mine', column = 'todo', overview = false, epoch = 0, cooldownUntil = 0;
// review 'me': only work submitted to you and waiting for your review (you are its reviewer), the
// list Today's "Needs your review" counts. The Mine list also holds your own submitted work.
const filters = {person: '', department: '', team: '', due: '', review: ''};
const NO_FILTERS = {person: '', department: '', team: '', due: '', review: ''};

function columns() { return boardFlow() ? COLUMNS : COLUMNS.filter(([s]) => s !== 'submitted'); }
function scopes() {
  const out = [{value: 'mine', label: 'Mine'}];
  // Team is for people with reports, or whose department has shared work to show.
  const me = state.me?.user_id;
  const shared = (state.tasks.team || []).some(t => t.assignee_id !== me && t.created_by !== me);
  if (boardFlow() && (hasReports() || shared)) out.push({value: 'team', label: 'Team'});
  if (boardFlow() && seesEveryone()) out.push({value: 'all', label: 'Everyone'});
  return out;
}
function campusOf(userId) {
  const title = person(userId)?.title || '';
  if (/\bUH\b|Houston/i.test(title)) return 'UH';
  if (/\bUTA?\b|Austin|Arlington/i.test(title)) return 'UT';
  return '';
}
function filtered(tasks) {
  return tasks.filter(t => (!filters.person || t.assignee_id === filters.person)
    && (!filters.department || t.department === filters.department)
    && (!filters.team || campusOf(t.assignee_id) === filters.team)
    && (!filters.due || (filters.due === 'none' ? !t.due_at : filters.due === 'overdue' ? t.status !== 'done' && dueInfo(t.due_at)?.level === 'overdue'
      : dueThisWeek(t)))
    && (!filters.review || (t.status === 'submitted' && t.reviewer_id === state.me?.user_id)));
}
function activeFilters() { return Object.values(filters).filter(Boolean).length; }

function taskCard(t) {
  const due = dueInfo(t.due_at, t.status === 'done');
  return h('li', {}, h('button', {type: 'button', class: `task-card${due ? ` due-${due.level}` : ''}`, dataset: {task: t.id}, onclick: () => openTask(t.id)},
    h('span', {class: 'task-title'}, t.title),
    h('span', {class: 'sub'}, `For ${t.assignee_name || nameOf(t.assignee_id)} · From ${t.creator_name || nameOf(t.created_by)}`),
    h('span', {class: 'tags'}, pill(STATE_LABELS[t.status] || t.status, `state-${t.status}`), due ? pill(due.text, `due ${due.level}`) : null,
      t.priority === 'high' ? pill('High priority', 'high') : null, t.shared ? pill('Shared', 'shared') : null)));
}

function toolbar() {
  const bar = h('div', {class: 'toolbar'});
  const options = scopes();
  if (options.length > 1) bar.append(segmented('Whose tasks', options, scope, value => { scope = value; overview = false; filters.person = ''; render(); }));
  if (scope === 'all') bar.append(segmented('View', [{value: 'board', label: 'Board'}, {value: 'overview', label: 'Overview'}], overview ? 'overview' : 'board', value => { overview = value === 'overview'; draw(); }));
  const count = activeFilters();
  bar.append(h('button', {type: 'button', class: 'btn ghost', onclick: openFilters, 'aria-label': count ? `Filters, ${count} on` : 'Filters'}, icon('filter'), count ? `Filters (${count})` : 'Filters'));
  if (state.caps.tasks) bar.append(h('button', {type: 'button', class: 'btn primary', onclick: () => openComposer()}, icon('plus'), 'New task'));
  return bar;
}

function boardView(tasks) {
  const cols = columns();
  if (!cols.some(([s]) => s === column)) column = 'todo';
  const counts = Object.fromEntries(cols.map(([s]) => [s, tasks.filter(t => t.status === s).length]));
  const switcher = segmented('Show column', cols.map(([value, label]) => ({value, label, count: counts[value]})), column, value => {
    column = value;
    for (const c of panel.querySelectorAll('.col')) c.classList.toggle('active', c.dataset.state === value);
  }, {className: 'col-switch'});
  const grid = h('div', {class: `columns cols-${cols.length}`});
  for (const [s, label] of cols) {
    const items = tasks.filter(t => t.status === s).sort((a, b) => (a.due_at ? Date.parse(a.due_at) : Infinity) - (b.due_at ? Date.parse(b.due_at) : Infinity) || Date.parse(b.updated_at) - Date.parse(a.updated_at));
    grid.append(h('section', {class: `col${s === column ? ' active' : ''}`, dataset: {state: s}, 'aria-label': `${label}, ${items.length}`},
      h('h2', {class: 'col-head'}, label, h('span', {class: 'seg-count'}, String(items.length))),
      items.length ? h('ul', {class: 'card-list'}, items.map(taskCard)) : h('p', {class: 'muted col-empty'}, 'Nothing here.')));
  }
  return [switcher, grid];
}

function overviewView(tasks) {
  const rows = new Map();
  for (const p of state.directory) rows.set(p.user_id, {id: p.user_id, name: p.name, todo: 0, in_progress: 0, submitted: 0, done: 0, overdue: 0});
  for (const t of tasks) {
    if (!rows.has(t.assignee_id)) rows.set(t.assignee_id, {id: t.assignee_id, name: t.assignee_name || nameOf(t.assignee_id), todo: 0, in_progress: 0, submitted: 0, done: 0, overdue: 0});
    const r = rows.get(t.assignee_id);
    r[t.status] = (r[t.status] || 0) + 1;
    if (t.status !== 'done' && dueInfo(t.due_at)?.level === 'overdue') r.overdue++;
  }
  const list = [...rows.values()].sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name));
  return h('div', {class: 'table-wrap'}, h('table', {class: 'mastery'},
    h('caption', {class: 'sr-only'}, 'Tasks per person'),
    h('thead', {}, h('tr', {}, ['Person', 'Assigned', 'Doing', 'Submitted', 'Done', 'Overdue'].map(c => h('th', {scope: 'col'}, c)))),
    h('tbody', {}, list.map(r => h('tr', {},
      h('th', {scope: 'row'}, h('button', {type: 'button', class: 'link-btn', onclick: () => { filters.person = r.id; overview = false; render(); }, 'aria-label': `See ${r.name}'s board`}, r.name)),
      h('td', {}, String(r.todo + r.in_progress + r.submitted + r.done)), h('td', {}, String(r.in_progress)), h('td', {}, String(r.submitted)), h('td', {}, String(r.done)),
      h('td', {class: r.overdue ? 'overdue-cell' : ''}, String(r.overdue)))))));
}

function draw() {
  if (!panel) return;
  const tasks = filtered(state.tasks[scope] || []);
  const notice = !boardFlow() && state.caps.tasks ? h('p', {class: 'note'}, 'Reviews are not switched on yet, so tasks go straight from Doing to Done.') : null;
  const who = filters.person ? h('p', {class: 'note'}, filters.person === state.me?.user_id ? 'Showing your tasks. ' : `Showing ${nameOf(filters.person)}'s tasks. `, h('button', {type: 'button', class: 'link-btn', onclick: () => { filters.person = ''; draw(); }}, 'Show everyone')) : null;
  const reviews = filters.review ? h('p', {class: 'note'}, 'Showing work waiting for your review. ', h('button', {type: 'button', class: 'link-btn', onclick: () => { filters.review = ''; draw(); }}, 'Show all submitted work')) : null;
  panel.replaceChildren(...kids(toolbar(), notice, who, reviews,scope === 'all' && overview ? overviewView(tasks) : boardView(tasks)));
}

async function render() {
  if (!panel) return;
  const mine = ++epoch;
  if (!state.caps.tasks) { panel.replaceChildren(empty('Tasks are not switched on', 'Your tasks will appear here once the task board is turned on for your account.')); return; }
  if (!state.tasks[scope]) panel.replaceChildren(h('p', {class: 'muted'}, 'Loading tasks…'));
  try {
    await Promise.all([loadTasks(scope), boardFlow() && scope !== 'team' && !state.tasks.team ? loadTasks('team') : null]);
    if (!scopes().some(s => s.value === scope)) { scope = 'mine'; await loadTasks(scope); }
  } catch (error) {
    if (mine !== epoch) return;
    panel.replaceChildren(empty('Tasks did not load', error.message, button('Try again', render)));
    return;
  }
  if (mine === epoch) draw();
}

/* ---------- Filters ---------- */
function openFilters() {
  const tasks = state.tasks[scope] || [];
  const ids = [...new Set(tasks.map(t => t.assignee_id))].filter(Boolean);
  const form = h('form', {class: 'form'});
  const personSel = select('person', [['', 'Everyone'], ...ids.map(id => [id, nameOf(id)]).sort((a, b) => a[1].localeCompare(b[1]))], filters.person);
  const deptSel = select('department', [['', 'All departments'], ...['board', 'development', 'marketing', 'data'].map(d => [d, deptLabel(d)])], filters.department);
  const teamSel = select('team', [['', 'All campuses'], ['UT', 'UT (Austin and Arlington)'], ['UH', 'UH (Houston)']], filters.team);
  const dueSel = select('due', [['', 'Any due date'], ['overdue', 'Overdue'], ['week', boardFlow() ? 'Due in the next 7 days, not yet submitted' : 'Due in the next 7 days'], ['none', 'No due date']], filters.due);
  const reviewSel = boardFlow() ? select('review', [['', 'Any'], ['me', 'Waiting for my review']], filters.review) : null;
  form.append(field('Person', personSel), field('Department', deptSel), field('Campus team', teamSel), field('Due', dueSel), reviewSel ? field('Review', reviewSel) : '',
    h('div', {class: 'row-actions'}, h('button', {type: 'button', class: 'btn', onclick: () => { Object.assign(filters, NO_FILTERS); sheet.close(); draw(); }}, 'Clear'),
      h('button', {type: 'submit', class: 'btn primary'}, 'Show tasks')));
  form.addEventListener('submit', event => {
    event.preventDefault();
    Object.assign(filters, {person: personSel.value, department: deptSel.value, team: teamSel.value, due: dueSel.value, review: reviewSel ? reviewSel.value : ''});
    sheet.close(); draw();
    announce(`${filtered(state.tasks[scope] || []).length} tasks shown.`);
  });
  const sheet = openSheet({title: 'Filter tasks', content: form});
}

/* ---------- Task detail ---------- */
function findTask(id) {
  for (const list of Object.values(state.tasks)) { const t = (list || []).find(x => x.id === id); if (t) return t; }
  return null;
}

/* After a 409 or 404, reload every task list already on screen (a task opened from Today lives in
   the Team list even when the board shows Mine), so the retry carries the server's latest version. */
async function reloadLoaded() {
  const scopes = new Set([scope, ...Object.keys(state.tasks).filter(s => state.tasks[s])]);
  await Promise.allSettled([...scopes].map(loadTasks));
}

async function history(task, list) {
  // The history route is new; when the server does not have it yet, show what the task itself records.
  let items = null;
  try { const data = await api(`/api/staff/hq/tasks/${encodeURIComponent(task.id)}/history`); items = data?.items || data; } catch { items = null; }
  const verbs = {created: 'created this task', assigned: 'assigned it', pulled: 'started it', submitted: 'submitted it', approved: 'approved it', sent_back: 'sent it back', reopened: 'reopened it',
    shared: 'shared it with the team', unshared: 'stopped sharing it', edited: 'edited it', status_changed: 'changed its state', completed: 'marked it done'};
  if (Array.isArray(items) && items.length) {
    // The server records Pull and Reopen as `status_changed` with the new state in `to_status`,
    // and a Submit that needs no review as `submitted` straight to done.
    const verb = e => e.action === 'status_changed' && STATE_LABELS[e.to_status] ? `moved it to ${STATE_LABELS[e.to_status]}`
      : e.action === 'submitted' && e.to_status === 'done' ? 'marked it done' : verbs[e.action] || e.action.replace(/_/g, ' ');
    list.replaceChildren(...items.map(e => h('li', {}, h('b', {}, e.actor_name || 'Someone'), ` ${verb(e)}`, e.note ? h('q', {}, e.note) : null, h('small', {}, ago(e.at)))));
  } else {
    list.replaceChildren(...kids(h('li', {}, h('b', {}, task.creator_name || nameOf(task.created_by)), ' created this task', h('small', {}, ago(task.created_at))),
      task.submitted_at ? h('li', {}, h('b', {}, task.assignee_name || nameOf(task.assignee_id)), ' submitted it', h('small', {}, ago(task.submitted_at))) : null,
      h('li', {}, 'Last change', h('small', {}, ago(task.updated_at)))));
  }
}

export function openTask(id) {
  const task = findTask(id);
  const sheet = openSheet({title: task ? task.title : 'Task'});
  if (!task) {
    sheet.set(h('p', {class: 'muted'}, 'Loading…'));
    Promise.allSettled(['mine', boardFlow() ? 'team' : null, boardFlow() && seesEveryone() ? 'all' : null].filter(Boolean).map(loadTasks)).then(() => {
      const found = findTask(id);
      if (found) { sheet.setTitle(found.title); fill(sheet, found); } else sheet.set(empty('This task is not on your board', 'It may have been moved, or it belongs to someone whose work you cannot see.'));
    });
    return sheet;
  }
  fill(sheet, task);
  return sheet;
}

function meta(label, value) { return [h('dt', {}, label), h('dd', {}, value)]; }

function fill(sheet, task) {
  const due = dueInfo(task.due_at, task.status === 'done');
  const message = h('p', {class: 'form-message', 'aria-live': 'polite'});
  const actions = h('div', {class: 'row-actions wrap'});
  const noteArea = h('div', {class: 'note-area'});
  const historyList = h('ul', {class: 'history'}, h('li', {class: 'muted'}, 'Loading history…'));
  const reviewer = task.reviewer_id ? (task.reviewer_name || nameOf(task.reviewer_id)) : null;
  sheet.set(
    h('div', {class: 'tags'}, pill(STATE_LABELS[task.status] || task.status, `state-${task.status}`), task.priority === 'high' ? pill('High priority', 'high') : null, task.shared ? pill('Shared with team', 'shared') : null),
    h('dl', {class: 'meta'}, meta('For', task.assignee_name || nameOf(task.assignee_id)), meta('Asked by', task.creator_name || nameOf(task.created_by)),
      boardFlow() ? meta('Approves it', reviewer || 'No review needed') : null, meta('Department', deptLabel(task.department)),
      meta('Due', due ? `${due.text}${task.due_at ? ` (${fmtWhen(task.due_at)})` : ''}` : 'No due date')),
    task.review_note ? h('div', {class: 'review-note'}, h('b', {}, task.status === 'done' ? 'Note from the review' : 'Sent back with this note'), h('p', {}, task.review_note)) : null,
    h('h3', {}, 'Details'), h('p', {class: 'details'}, task.details || 'No details were added.'),
    actions, noteArea, message,
    h('h3', {}, 'History'), historyList);
  history(task, historyList);
  const can = allowed(task);
  for (const action of can) {
    if (action === 'edit') { actions.append(button('Edit', () => openEditor(task, sheet), 'ghost', {dataset: {action: 'edit'}})); continue; }
    const label = !boardFlow() && action === 'submit' ? 'Mark done' : action === 'submit' && !task.reviewer_id ? 'Mark done' : ACTION_LABELS[action] || action;
    const kind = ['approve', 'pull', 'submit'].includes(action) ? 'primary' : '';
    actions.append(button(label, () => {
      if (action === 'send_back' || (action === 'submit' && boardFlow())) askNote(action, label);
      else run(action);
    }, kind, {dataset: {action}}));
  }
  if (task.status === 'submitted' && !can.includes('approve')) actions.prepend(h('p', {class: 'muted wide-note'}, `Waiting for ${reviewer || 'a review'} to approve it or send it back.`));
  else if (!can.length) actions.append(h('p', {class: 'muted'}, 'There is nothing for you to do on this task right now.'));

  function askNote(action, label) {
    const required = action === 'send_back';
    const area = h('textarea', {rows: 3, maxlength: 1000, required: required || undefined});
    const form = h('form', {class: 'form', novalidate: true}, field(required ? 'What needs to change? (required)' : 'Add a note for the reviewer (optional)', area),
      h('div', {class: 'row-actions'}, h('button', {type: 'button', class: 'btn', onclick: () => { noteArea.replaceChildren(); actions.querySelector(`[data-action="${action}"]`)?.focus(); }}, 'Cancel'),
        h('button', {type: 'submit', class: 'btn primary'}, label)));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const note = area.value.trim();
      if (required && !note) { message.textContent = 'Write a short note so they know what to change.'; area.focus(); return; }
      run(action, note || undefined);
    });
    noteArea.replaceChildren(form);
    area.focus();
  }

  async function run(action, note) {
    if (Date.now() < cooldownUntil) { message.textContent = `Please wait ${Math.ceil((cooldownUntil - Date.now()) / 1000)} seconds.`; return; }
    for (const b of sheet.body.querySelectorAll('button')) b.disabled = true;
    message.textContent = 'Saving…';
    try {
      let updated;
      if (boardFlow()) updated = await api(`/api/staff/hq/tasks/${encodeURIComponent(task.id)}/actions`, {method: 'POST', body: {action, version: task.version, ...(note ? {note} : {})}});
      else updated = await api(`/api/staff/hq/tasks/${encodeURIComponent(task.id)}`, {method: 'PATCH', body: {status: {pull: 'in_progress', submit: 'done', reopen: 'todo'}[action], version: task.version}});
      upsertTask(updated);
      const words = {pull: 'Moved to Doing.', submit: updated.status === 'submitted' ? `Sent to ${reviewer || 'your reviewer'} for review.` : 'Marked done.', approve: 'Approved. The task is done.',
        send_back: 'Sent back with your note.', reopen: 'Reopened.', share: 'Shared with your team.', unshare: 'No longer shared.'};
      announce(words[action] || 'Saved.');
      emit('notices:refresh');
      sheet.setTitle(updated.title);
      fill(sheet, updated);
      // On phones the board shows one column: follow the task to its new column, so closing the
      // sheet returns focus to its card.
      if (columns().some(([s]) => s === updated.status)) column = updated.status;
      draw();
      // The pressed button was replaced; keep keyboard and screen reader users inside the sheet.
      sheet.focus();
    } catch (error) {
      if (error.status === 429) cooldownUntil = Date.now() + error.retryAfter * 1000;
      if (error.status === 409 || error.status === 404) {
        // The buttons stay off until the latest version is in: a tap meanwhile would send the old
        // version and get a second 409.
        message.textContent = 'Loading the latest version…';
        await reloadLoaded();
        const fresh = findTask(task.id);
        if (fresh) { sheet.setTitle(fresh.title); fill(sheet, fresh); sheet.body.querySelector('.form-message').textContent = error.message; sheet.focus(); }
        else { for (const b of sheet.body.querySelectorAll('button')) b.disabled = false; message.textContent = error.message; }
        draw();
        return;
      }
      for (const b of sheet.body.querySelectorAll('button')) b.disabled = false;
      message.textContent = error.message;
    }
  }
}

/* ---------- New task and edit ---------- */
function dueInstant(day) {
  if (!day) return null;
  // End of the working day in Chicago, so "due Friday" means Friday in the office's time zone.
  return NaviCalendarTime.instant(`${day}T17:00`, ZONE);
}

function assignable() {
  const me = state.me;
  const mine = {user_id: me.user_id, name: 'Me', departments: me.departments?.length ? me.departments : me.workspaces};
  if (state.caps.can_assign_others === false) return [mine];
  const others = state.people.filter(p => p.user_id !== me.user_id).sort((a, b) => a.name.localeCompare(b.name));
  return [mine, ...others];
}

export function openComposer(preset = {}) {
  const people = assignable();
  const form = h('form', {class: 'form', novalidate: true});
  const title = h('input', {name: 'title', maxlength: 200, required: true, autocomplete: 'off'});
  const details = h('textarea', {name: 'details', rows: 4, maxlength: 4000});
  const who = select('assignee', people.map(p => [p.user_id, p.name === 'Me' ? 'Me' : `${p.name}${p.title ? ` — ${p.title}` : ''}`]), preset.assignee || state.me.user_id);
  const dept = h('select', {name: 'department'});
  const due = h('input', {name: 'due', type: 'date'});
  const priority = select('priority', [['normal', 'Normal'], ['high', 'High']], 'normal');
  const shared = h('input', {type: 'checkbox', name: 'shared', id: 'composerShared'});
  const message = h('p', {class: 'form-message', 'aria-live': 'polite'});
  // The server accepts only a department both you and the assignee hold.
  const myDepartments = me => (me.departments?.length ? me.departments : me.workspaces) || [];
  const fillDepartments = () => {
    const p = people.find(x => x.user_id === who.value);
    const theirs = (p?.departments || []).filter(Boolean), mine = myDepartments(state.me);
    const both = theirs.filter(d => mine.includes(d));
    const options = both.length ? both : theirs;
    dept.replaceChildren(...(options.length ? options : ['board', 'development', 'marketing', 'data']).map(d => h('option', {value: d}, deptLabel(d))));
  };
  who.addEventListener('change', fillDepartments);
  fillDepartments();
  form.append(field('Title', title), boardFlow() ? field('Details', details, 'What done looks like, links, anything they need.') : null,
    field('For', who, state.caps.can_assign_others === false ? 'You can add tasks for yourself. To ask someone else for something, send them a message.' : 'You can give tasks to yourself and the people who report to you.'),
    field('Department', dept), field('Due date', due, 'Due at 5 pm Chicago time on that day.'), field('Priority', priority),
    boardFlow() ? h('div', {class: 'check'}, shared, h('label', {for: 'composerShared'}, 'Share with my team (people in the same department can see it)')) : null,
    message, h('div', {class: 'row-actions'}, h('button', {type: 'submit', class: 'btn primary'}, 'Add task')));
  const sheet = openSheet({title: 'New task', content: form});
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!title.value.trim()) { message.textContent = 'Give the task a title.'; title.focus(); return; }
    let dueAt;
    try { dueAt = dueInstant(due.value); } catch (error) { message.textContent = error.message; return; }
    const body = {title: title.value.trim(), department: dept.value, assignee_id: who.value, priority: priority.value, due_at: dueAt};
    if (boardFlow()) { if (details.value.trim()) body.details = details.value.trim(); body.shared = shared.checked; }
    const key = `create:${JSON.stringify(body)}`;
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true; message.textContent = 'Adding…';
    try {
      const task = await api('/api/staff/hq/tasks', {method: 'POST', body: {request_id: actionId(key), ...body}});
      settle(key);
      sheet.close();
      announce(task.assignee_id === state.me.user_id ? 'Task added to your board.' : `Task sent to ${nameOf(task.assignee_id)}.`);
      for (const s of Object.keys(state.tasks)) state.tasks[s] = null;
      render();
    } catch (error) {
      submit.disabled = false;
      message.textContent = error.status === 403 ? 'You cannot give tasks to this person. Send them a message instead.' : error.message;
    }
  });
  title.focus();
  return sheet;
}

function openEditor(task, detailSheet) {
  let current = task;
  const form = h('form', {class: 'form', novalidate: true});
  const title = h('input', {name: 'title', maxlength: 200, value: task.title, required: true});
  const details = h('textarea', {name: 'details', rows: 4, maxlength: 4000});
  details.value = task.details || '';
  const due = h('input', {name: 'due', type: 'date', value: task.due_at ? NaviCalendarTime.local(task.due_at, ZONE).slice(0, 10) : ''});
  const priority = select('priority', [['normal', 'Normal'], ['high', 'High']], task.priority);
  const message = h('p', {class: 'form-message', 'aria-live': 'polite'});
  const save = h('button', {type: 'submit', class: 'btn primary'}, 'Save changes');
  form.append(field('Title', title), field('Details', details), field('Due date', due), field('Priority', priority), message,
    h('div', {class: 'row-actions'}, save));
  const sheet = openSheet({title: 'Edit task', content: form});
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (save.disabled) return;
    if (!title.value.trim()) { message.textContent = 'Give the task a title.'; title.focus(); return; }
    let dueAt;
    try { dueAt = dueInstant(due.value); } catch (error) { message.textContent = error.message; return; }
    save.disabled = true; message.textContent = 'Saving…';
    try {
      const updated = await api(`/api/staff/hq/tasks/${encodeURIComponent(current.id)}/actions`, {method: 'POST', body: {action: 'edit', version: current.version,
        title: title.value.trim(), details: details.value.trim() || null, due_at: dueAt, priority: priority.value}});
      upsertTask(updated);
      // Rebuild the task sheet first: closing the editor then returns focus to the new Edit button.
      detailSheet.setTitle(updated.title);
      fill(detailSheet, updated);
      sheet.close();
      draw();
      announce('Task updated.');
    } catch (error) {
      if (error.status === 429) cooldownUntil = Date.now() + error.retryAfter * 1000;
      if (error.status !== 409 && error.status !== 404) { save.disabled = false; message.textContent = error.message; }
      else {
        // Your typed changes stay in the form; the next Save uses the latest version, so Save stays
        // off until that version is in.
        message.textContent = 'Loading the latest version…';
        await reloadLoaded();
        save.disabled = false;
        message.textContent = error.message;
        const fresh = findTask(current.id);
        if (fresh) { current = fresh; detailSheet.setTitle(fresh.title); fill(detailSheet, fresh); }
        draw();
      }
    }
  });
}

export default {
  show(node, args = {}) {
    panel = node;
    if (args.scope) scope = args.scope;
    if (args.mastery) overview = true;
    // "See all" from Today opens one column with just its filters.
    if ('due' in args) { Object.assign(filters, NO_FILTERS, {due: args.due || '', review: args.review || ''}); overview = false; }
    if (args.column) column = args.column;
    if (args.person) { filters.person = args.person; overview = false; }
    render().then(() => { if (args.taskId) openTask(args.taskId); });
  },
  hide() { epoch++; },
  reset() { epoch++; panel = null; scope = 'mine'; column = 'todo'; overview = false; Object.assign(filters, NO_FILTERS); },
};
