/* Signed-in state shared by the tabs: who you are, what the server has switched on, the staff
   directory and your reporting line. Everything here is in memory only and is wiped on sign-out. */
import {api, optional} from './api.js';

const handlers = new Map();
export function on(event, fn) {
  if (!handlers.has(event)) handlers.set(event, new Set());
  handlers.get(event).add(fn);
}
export function emit(event, detail) { for (const fn of handlers.get(event) || []) fn(detail); }

export const state = {
  me: null,          // /api/staff/me
  caps: {},          // /api/staff/hq/capabilities
  directory: [],     // every current staff member (normalized)
  people: [],        // people you may assign to (/people)
  tasks: {mine: null, team: null, all: null},
  meetings: null,
  threads: null,
  epoch: 0,          // bumps on sign-out so late answers are dropped
};

export function reset() {
  state.epoch++;
  state.me = null; state.caps = {}; state.directory = []; state.people = [];
  state.tasks = {mine: null, team: null, all: null};
  state.meetings = null; state.threads = null;
}

/* The backend has had three directory shapes; read them all the same way. */
function normalizePerson(p) {
  return {
    user_id: p.user_id,
    name: p.display_name || p.staff_name || p.name || 'Staff member',
    title: p.title || p.job_title || p.seat_title || '',
    manager_id: p.manager_id ?? null,
    departments: p.departments || p.workspaces || [],
    seat: p.seat || null,
  };
}

export async function loadDirectory() {
  const epoch = state.epoch;
  let rows = null;
  if (state.caps.directory) rows = await optional('/api/staff/hq/directory');
  if (!rows && state.caps.organization) rows = await optional('/api/staff/hq/organization');
  if (!rows && state.caps.tasks) rows = await optional('/api/staff/hq/people');
  if (epoch !== state.epoch) return;
  const items = Array.isArray(rows) ? rows : rows?.items || [];
  state.directory = items.map(normalizePerson).sort((a, b) => a.name.localeCompare(b.name));
  if (state.me && !state.directory.some(p => p.user_id === state.me.user_id)) {
    state.directory.push({user_id: state.me.user_id, name: 'You', title: state.me.title, manager_id: null, departments: state.me.departments || state.me.workspaces, seat: state.me.seat});
  }
}

export async function loadPeople() {
  if (!state.caps.tasks) { state.people = []; return; }
  const epoch = state.epoch;
  const rows = await optional('/api/staff/hq/people');
  if (epoch !== state.epoch) return;
  state.people = (rows || []).map(normalizePerson);
}

export function person(id) { return state.directory.find(p => p.user_id === id) || null; }
export function nameOf(id) {
  if (!id) return 'Nobody';
  if (state.me && id === state.me.user_id) return 'You';
  return person(id)?.name || 'A teammate';
}
export function myName() {
  const mine = state.me && person(state.me.user_id);
  return mine && mine.name !== 'You' ? mine.name : '';
}

/* Everyone below a person in the manager chain, followed all the way down. */
export function below(id = state.me?.user_id) {
  const out = new Set(), queue = [id];
  while (queue.length) {
    const current = queue.shift();
    for (const p of state.directory) if (p.manager_id === current && !out.has(p.user_id) && p.user_id !== id) { out.add(p.user_id); queue.push(p.user_id); }
  }
  return out;
}
export function hasReports() { return below().size > 0; }
export function seesEveryone() { return ['owner', 'board_coo'].includes(state.me?.seat); }
export function isOwner() { return state.me?.seat === 'owner'; }

/* Board flow is the new review workflow. Without it the server only knows todo/in_progress/done. */
export function boardFlow() { return state.caps.board_flow === true; }

export async function loadTasks(scope = 'mine') {
  const epoch = state.epoch;
  if (!state.caps.tasks) return [];
  const items = [];
  let offset = 0;
  // Pages of 100 up to 500 tasks; the API caps offset at 10 000.
  for (let page = 0; page < 5; page++) {
    const query = boardFlow() ? `scope=${scope}&` : '';
    const data = await api(`/api/staff/hq/tasks?${query}offset=${offset}&limit=100`);
    items.push(...data.items);
    if (!data.has_more) break;
    offset += 100;
  }
  if (epoch !== state.epoch) return [];
  state.tasks[scope] = items;
  return items;
}

export function upsertTask(task) {
  for (const list of Object.values(state.tasks)) {
    if (!list) continue;
    const i = list.findIndex(t => t.id === task.id);
    if (i >= 0) list[i] = task;
  }
}

/* What a viewer may do now. The server sends `can`; the old API does not, so the assignee may move
   their own task and nobody else gets buttons. */
export function allowed(task) {
  if (Array.isArray(task.can)) return task.can;
  if (task.assignee_id !== state.me?.user_id) return [];
  return {todo: ['pull'], in_progress: ['submit'], done: ['reopen']}[task.status] || [];
}
