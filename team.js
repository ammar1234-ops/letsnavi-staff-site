/* Staff inbox combines authorized assignments, channels and HQ result links. */
'use strict';
const NaviTeam = (() => {
  const el = id => document.getElementById(id);
  const node = (tag, value, className) => {
    const item = document.createElement(tag);
    item.textContent = value;
    if (className) item.className = className;
    return item;
  };
  let person = null, caps = {}, epoch = 0, sequence = 0;
  function reset() {
    epoch++; sequence++; person = null; caps = {};
    el('hqTeam').hidden = true; el('hqTeamNav').hidden = true;
    for (const id of ['teamStatus', 'teamAssigned', 'teamMessages', 'teamReviews', 'teamAgents']) el(id).replaceChildren();
  }
  function configure(next, available, staffSite) {
    if (person && (person.user_id !== next.user_id || person.seat !== next.seat)) reset();
    person = next; caps = available; el('hqTeamNav').hidden = !staffSite;
  }
  function leave() { sequence++; }
  function action(label, target) {
    const button = node('button', label);
    button.type = 'button'; button.addEventListener('click', () => el(target).click());
    return button;
  }
  function link(label, kind, id) {
    const anchor = node('a', label);
    anchor.href = `https://agents.letsnavi.com/#${kind}/${encodeURIComponent(String(id))}`;
    anchor.target = '_blank'; anchor.rel = 'noopener noreferrer';
    return anchor;
  }
  function item(title, detail) {
    const article = node('article', '', 'team-row');
    article.append(node('strong', title), node('p', detail));
    return article;
  }
  function agentLinkFrom(body) {
    const found = body.match(/https:\/\/agents\.letsnavi\.com\/#(?:job|agent|watch)\/[A-Za-z0-9_-]+/);
    if (!found) return null;
    const url = new URL(found[0]);
    if (url.hostname !== 'agents.letsnavi.com' || !/^#(?:job|agent|watch)\/[A-Za-z0-9_-]+$/.test(url.hash)) return null;
    const anchor = node('a', 'Open saved agent result');
    anchor.href = url.href; anchor.target = '_blank'; anchor.rel = 'noopener noreferrer';
    return anchor;
  }
  function assignments(result) {
    const root = el('teamAssigned'); root.replaceChildren();
    if (!caps.tasks) { root.append(node('p', 'Tasks are not enabled on this workspace.')); return; }
    if (result.status === 'rejected') { root.append(node('p', 'Assignments are unavailable. Try Refresh.')); return; }
    const page = result.value, rows = page.items.filter(row => row.assignee_id === person.user_id && row.created_by !== person.user_id && row.status !== 'done');
    if (!rows.length) root.append(node('p', page.has_more ? 'No teammate assignment in the latest 50 tasks. More may exist.' : 'No open tasks assigned by teammates.'));
    for (const row of rows.slice(0, 5)) root.append(item(row.title, `${row.department} · ${row.priority === 'high' ? 'High priority · ' : ''}${row.due_at ? `Due ${new Date(row.due_at).toLocaleDateString('en-US', {timeZone:'America/Chicago'})}` : 'No deadline'}`));
    root.append(action('Open my work', 'hqHome'));
  }
  function messages(result) {
    const root = el('teamMessages'); root.replaceChildren();
    if (!caps.collaboration) { root.append(node('p', 'Team messages are not enabled on this workspace.')); return; }
    if (result.status === 'rejected') { root.append(node('p', 'Team messages are unavailable. Try Refresh.')); return; }
    const rows = result.value.flatMap(({channel, page}) => page.status === 'fulfilled' ? page.value.items.map(row => ({...row, channel})) : []);
    rows.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    if (!rows.length) root.append(node('p', result.value.some(row => row.page.status === 'rejected') ? 'Messages are unavailable in your channels.' : 'No recent team messages in your channels.'));
    for (const row of rows.slice(0, 5)) {
      const article = item(`${row.channel} · ${row.author_name || 'Name not set'}`, row.body.length > 180 ? `${row.body.slice(0, 180)}…` : row.body);
      const saved = agentLinkFrom(row.body); if (saved) article.append(saved);
      root.append(article);
    }
    root.append(action('Open team chat', 'hqCollaborationNav'));
  }
  function reviews(result) {
    const root = el('teamReviews'); root.replaceChildren();
    if (!caps.engineering) { root.append(node('p', 'Agent PR decisions are handled by authorized staff in HQ.')); return; }
    if (result.status === 'rejected') { root.append(node('p', 'Agent PR reviews are unavailable. Try Refresh.')); return; }
    const rows = result.value.filter(row => !['merged', 'closed'].includes(row.state));
    if (!rows.length) root.append(node('p', 'No open agent PR reviews.'));
    for (const row of rows.slice(0, 5)) {
      const detail = row.can_approve ? 'Ready for Ammar’s decision in HQ.' : row.state === 'approved' ? 'Already approved in HQ. No decision is needed here.' : `Review state: ${row.state}.`;
      const article = item(`PR #${row.pr} · ${row.author_agent}`, detail);
      article.append(row.author_run_id ? link('Open saved job in HQ', 'job', row.author_run_id) : link('Open agent in HQ', 'agent', row.author_agent));
      root.append(article);
    }
  }
  function agents(result) {
    const root = el('teamAgents'); root.replaceChildren();
    if (!caps.engineering) { root.append(node('p', 'Agent handoffs are available to authorized HQ staff.')); return; }
    if (result.status === 'rejected') { root.append(node('p', 'Agent handoffs are unavailable. Try Refresh.')); return; }
    const rows = result.value.items.filter(row => row.needs_you || row.status === 'failed');
    if (!rows.length) root.append(node('p', 'No recent agent jobs need attention.'));
    for (const row of rows.slice(0, 5)) {
      const article = item(`${row.agent} · ${row.status}`, row.needs_you ? 'Needs a person to review the saved result.' : 'Job failed; the saved result explains what happened.');
      article.append(link('Open saved job in HQ', 'job', row.id)); root.append(article);
    }
  }
  async function channelMessages() {
    const channels = await request('/api/staff/hq/channels');
    return Promise.all(channels.map(async channel => {
      const page = await request(`/api/staff/hq/channels/${encodeURIComponent(channel.name)}/messages?offset=0`).then(
        value => ({status:'fulfilled', value}),
        reason => { if (reason.status === 401 || reason.status === 403) throw reason; return {status:'rejected', reason}; },
      );
      return {channel:channel.name, page};
    }));
  }
  async function open() {
    if (!person) return;
    const ticket = epoch, current = ++sequence;
    el('teamStatus').textContent = 'Loading team work…';
    for (const id of ['teamAssigned', 'teamMessages', 'teamReviews', 'teamAgents']) el(id).replaceChildren();
    const [tasks, channels, agentReviews, agentRuns] = await Promise.allSettled([
      caps.tasks ? request('/api/staff/hq/tasks?offset=0&limit=50') : Promise.resolve(null),
      caps.collaboration ? channelMessages() : Promise.resolve([]),
      caps.engineering ? request('/api/staff/hq/engineering/reviews') : Promise.resolve([]),
      caps.engineering ? request('/api/staff/hq/engineering/runs?offset=0&limit=30') : Promise.resolve({items:[]}),
    ]);
    if (ticket !== epoch || current !== sequence || !person) return;
    const denied = [tasks, channels, agentReviews, agentRuns].find(result => result.status === 'rejected' && [401, 403].includes(result.reason.status));
    if (denied) { failed(denied.reason); return; }
    assignments(tasks); messages(channels); reviews(agentReviews); agents(agentRuns);
    el('teamStatus').textContent = 'Team updated · Recent authorized records. Message lists are not unread counts.';
  }
  el('teamRefresh').addEventListener('click', open);
  return {configure, reset, leave, open};
})();
