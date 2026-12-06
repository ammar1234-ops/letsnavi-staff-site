/* Dense personal staff Dashboard. Employee vitals + role-agent entry first. */
'use strict';
const NaviToday = (() => {
  const el = id => document.getElementById(id);
  const node = (tag, value, className) => {
    const item = document.createElement(tag);
    item.textContent = value;
    if (className) item.className = className;
    return item;
  };
  let person = null, caps = {}, acl = null, epoch = 0, sequence = 0;

  function reset() {
    epoch++; sequence++; person = null; caps = {}; acl = null;
    el('hqToday').hidden = true;
    el('hqTodayNav').hidden = true;
    el('hqToday').removeAttribute('data-role');
    el('todayHowto').hidden = true;
    for (const id of ['todayRole', 'todayDate', 'todayStatus', 'todayContent', 'todayActions', 'todayHowto']) el(id).replaceChildren();
    const chat = el('todayRoleChat');
    if (chat) { chat.hidden = true; chat.replaceChildren(); }
  }
  function configure(next, available, nextAcl) {
    if (person && (person.user_id !== next.user_id || person.seat !== next.seat)) reset();
    person = next; caps = available; acl = nextAcl || (typeof NaviDashboardAcl !== 'undefined' ? NaviDashboardAcl.defaults(next) : null);
    el('hqTodayNav').hidden = false;
  }
  function leave() { sequence++; }
  function action(label, target) {
    const button = node('button', label);
    button.type = 'button';
    button.addEventListener('click', () => el(target).click());
    return button;
  }
  function external(label, href) {
    const anchor = node('a', label, 'nav-external toolbar-link');
    anchor.href = href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
  }
  function module(title, className) {
    const article = node('article', '', `today-mod${className ? ` ${className}` : ''}`);
    article.append(node('h3', title));
    return article;
  }
  function row(title, meta) {
    const item = node('div', '', 'today-row');
    item.append(node('strong', title));
    if (meta) item.append(node('span', meta));
    return item;
  }
  function empty(article, text) {
    article.append(node('p', text, 'today-empty'));
  }
  function footer(article, target, label) {
    if (target && label) article.append(action(label, target));
    return article;
  }
  function ct(iso) {
    if (!iso) return '';
    return new Date(iso).toLocaleString('en-US', {timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) + ' CT';
  }

  function agentsSiteMod() {
    const article = module('Agents site', 'today-mod-accent');
    article.append(node('p', 'Same path for every employee: agents.letsnavi.com.', 'today-empty'));
    article.append(external('Open agents.letsnavi.com', 'https://agents.letsnavi.com'));
    if (caps.agent_connect) article.append(action('Connect on staff', 'hqAgentConnectNav'));
    return article;
  }

  function tasksMod(vitals) {
    const article = module('Current tasks');
    if (!caps.tasks) { empty(article, 'Tasks are not enabled on this workspace.'); return article; }
    article.append(node('p', `${vitals.current_tasks_open} open`, 'today-stat'));
    if (!vitals.current_tasks.length) empty(article, vitals.source === 'stub' ? 'Task feed waiting — nothing invented.' : 'No open tasks.');
    for (const item of vitals.current_tasks.slice(0, 6)) {
      const due = item.due_at ? `Due ${ct(item.due_at)}` : 'No deadline';
      article.append(row(item.title, `${due}${item.priority === 'high' ? ' · High' : ''}${item.status ? ` · ${item.status}` : ''}`));
    }
    return footer(article, 'hqHome', 'Open my work');
  }

  function lastWorkMod(vitals) {
    const article = module('Last work');
    if (!vitals.last_work) {
      empty(article, vitals.source === 'stub' ? 'Last-work feed waiting.' : 'No completed work in the latest records.');
      return footer(article, caps.tasks ? 'hqHome' : 'hqPreviewBoardNav', caps.tasks ? 'Open my work' : (caps.agent_connect ? 'Dept board' : null));
    }
    const when = vitals.last_work.updated_at ? ct(vitals.last_work.updated_at) : (vitals.last_work.status || 'Done');
    article.append(node('p', when, 'today-stat'));
    article.append(row(vitals.last_work.title, vitals.last_work.status || 'done'));
    if (vitals.last_work.priority) article.append(row('Priority', vitals.last_work.priority));
    return footer(article, 'hqHome', 'Open my work');
  }

  function progressMod(vitals) {
    const article = module('Progress');
    const pct = vitals.progress?.percent;
    article.append(node('p', pct == null ? '—' : `${pct}%`, 'today-stat'));
    empty(article, vitals.progress?.detail || 'Progress feed waiting.');
    if (vitals.progress?.label) article.append(row(vitals.progress.label, vitals.progress.source || ''));
    if (person.campaign && caps.reporting) return footer(article, 'hqReportingNav', 'Open updates');
    if (caps.tasks) return footer(article, 'hqHome', 'Open my work');
    return article;
  }

  function eventsMod(vitals, companyEvents) {
    const article = module('Events');
    const meetings = vitals.upcoming_meetings || [];
    const total = meetings.length + companyEvents.length;
    article.append(node('p', `${total} upcoming`, 'today-stat'));
    if (!total) empty(article, 'No company dates or meetings in the next window.');
    for (const item of companyEvents.slice(0, 3)) {
      article.append(row(item.title, 'Company · all day · America/Chicago'));
    }
    for (const item of meetings.slice(0, 4)) {
      article.append(row(item.title, item.starts_at ? ct(item.starts_at) : 'Meeting'));
    }
    if (caps.calendar) article.append(action('Open calendar', 'hqCalendarNav'));
    article.append(action('Company calendar', 'hqCompanyCalendarNav'));
    return article;
  }

  function requestsMod(vitals) {
    const article = module('Teammate requests');
    if (!caps.tasks) { empty(article, 'Tasks are not enabled on this workspace.'); return article; }
    article.append(node('p', `${vitals.teammate_requests.length} open from others`, 'today-stat'));
    if (!vitals.teammate_requests.length) empty(article, 'No open tasks assigned by teammates.');
    for (const item of vitals.teammate_requests.slice(0, 5)) {
      article.append(row(item.title, `${item.from_label || 'Teammate'}${item.priority === 'high' ? ' · High' : ''}${item.due_at ? ` · Due ${ct(item.due_at)}` : ''}`));
    }
    return footer(article, 'hqTeamNav', 'Open team');
  }

  function moneyMod(vitals) {
    if (!vitals.money?.visible) return null;
    const article = module('Money');
    const formatted = typeof NaviEmployeeVitals !== 'undefined' ? NaviEmployeeVitals.moneyFormat(vitals.money.amounts) : null;
    article.append(node('p', formatted || '—', 'today-stat'));
    empty(article, `${vitals.money.label}. ${vitals.money.note}`);
    article.append(row('ACL scope', vitals.money.scope || vitals.money_scope || '—'));
    if (typeof NaviDashboardAcl !== 'undefined' && NaviDashboardAcl.allowed(acl, 'budgeter_full_financials')) {
      return footer(article, 'hqBudgeterNav', 'Open Budgeter');
    }
    if (person.workspaces?.includes('marketing')) return footer(article, 'hqMarketingNav', 'Open Marketing');
    return article;
  }

  function usersMod(vitals) {
    const article = module('Live users');
    const live = vitals.users?.live_count;
    const created = vitals.users?.created_today;
    article.append(node('p', live == null ? '—' : String(live), 'today-stat'));
    empty(article, created == null ? (vitals.users?.note || 'Live counter waiting.') : `${created} created today · ${vitals.users.note || ''}`.trim());
    const brought = vitals.users?.brought_by_me;
    if (brought != null || (typeof NaviDashboardAcl !== 'undefined' && NaviDashboardAcl.allowed(acl, 'marketing_own_marketing'))) {
      article.append(row(vitals.users.brought_label || 'Users I brought', brought == null ? 'Feed waiting' : String(brought)));
    }
    if (person.workspaces?.includes('marketing')) return footer(article, 'hqMarketingNav', 'Open campaign');
    if (person.workspaces?.includes('data') || person.seat === 'owner') return footer(article, 'hqAnalytics', 'Open data');
    return article;
  }

  function agentMod() {
    if (!caps.agent_connect) return null;
    const article = module('Connect agent');
    empty(article, 'Codex / Claude / ChatGPT / Muse / Cursor / webhook — up to two, role-bound.');
    return footer(article, 'hqAgentConnectNav', 'Connect agent');
  }
  function boardMod() {
    if (!caps.agent_connect) return null;
    const article = module('Dept board');
    empty(article, 'Preview → approve publish. Nothing goes live without you.');
    return footer(article, 'hqPreviewBoardNav', 'Open board');
  }

  function howto(marketingRole) {
    const strip = el('todayHowto');
    strip.replaceChildren();
    const bits = ['agents.letsnavi.com'];
    if (caps.agent_connect) bits.push('connect agent', 'preview → publish');
    if (person.workspaces.includes('marketing')) bits.push('Marketing + People');
    if (person.seat === 'owner' || person.seat === 'board_cfo') bits.push('CFO Budgeter');
    const agentName = typeof NaviRoleQa !== 'undefined' ? NaviRoleQa.displayName() : marketingRole?.title;
    if (agentName) bits.push(`agent “${agentName}”`);
    if (!bits.length) { strip.hidden = true; return; }
    strip.hidden = false;
    strip.append(node('strong', 'START'));
    strip.append(node('span', bits.join(' · ')));
  }

  async function open() {
    if (!person) return;
    const ticket = epoch, current = ++sequence;
    el('hqToday').dataset.role = person.seat;
    const lane = NaviMarketingOrg.personForSeat(person.seat) || NaviMarketingOrg.personForCampaign(person.campaign);
    const marketingRole = NaviMarketingOrg.agentRoleForSeat(person.seat)
      || NaviMarketingOrg.roleForSeat(person.seat)
      || (lane?.role_id ? NaviMarketingOrg.role(lane.role_id) : null);
    const agentTitle = typeof NaviRoleQa !== 'undefined' ? NaviRoleQa.displayName() : (marketingRole?.title || person.title);
    el('todayRole').textContent = marketingRole
      ? `${agentTitle}${lane?.display_name ? ` · ${lane.display_name}` : ''}`
      : person.title;
    el('todayRole').title = `Role agent: ${agentTitle}`;
    el('todayDate').textContent = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric'}).format(new Date());
    howto(marketingRole);
    el('todayStatus').textContent = 'Loading…';
    el('todayContent').replaceChildren(); el('todayActions').replaceChildren();
    if (typeof NaviRoleQa !== 'undefined') NaviRoleQa.mountDashboard();

    let vitals;
    let companyEvents = [];
    try {
      const [vitalsResult, companyResult] = await Promise.allSettled([
        typeof NaviEmployeeVitals !== 'undefined'
          ? NaviEmployeeVitals.load(person, acl || NaviDashboardAcl.defaults(person), caps)
          : Promise.resolve({current_tasks: [], current_tasks_open: 0, last_work: null, progress: {}, upcoming_meetings: [], teammate_requests: [], money: {visible: false}, users: {}, source: 'stub'}),
        typeof NaviCompanyCalendar !== 'undefined' ? NaviCompanyCalendar.todayEvents() : Promise.resolve([]),
      ]);
      if (vitalsResult.status === 'rejected') throw vitalsResult.reason;
      vitals = vitalsResult.value;
      companyEvents = companyResult.status === 'fulfilled' ? companyResult.value : [];
    } catch (error) {
      if (epoch !== ticket || sequence !== current || !person) return;
      if (error.status === 401 || error.status === 403) { failed(error); return; }
      el('todayStatus').textContent = error.message || 'Vitals unavailable.';
      return;
    }
    if (epoch !== ticket || sequence !== current || !person) return;

    const mods = [
      agentsSiteMod(),
      tasksMod(vitals),
      lastWorkMod(vitals),
      progressMod(vitals),
      eventsMod(vitals, companyEvents),
      requestsMod(vitals),
      moneyMod(vitals),
      usersMod(vitals),
      agentMod(),
      boardMod(),
    ].filter(Boolean);
    el('todayContent').replaceChildren(...mods);
    el('todayActions').append(action('Refresh', 'hqTodayNav'));
    el('todayActions').append(external('Agents site', 'https://agents.letsnavi.com'));
    if (typeof NaviRoleQa !== 'undefined' && NaviDashboardAcl.allowed(acl, 'role_qa')) {
      const openAgent = node('button', `Open ${NaviRoleQa.displayName()}`);
      openAgent.type = 'button';
      openAgent.addEventListener('click', () => NaviRoleQa.toggleAgent({navigate: true}));
      el('todayActions').append(openAgent);
    }
    if (caps.agent_connect) el('todayActions').append(action('Connect', 'hqAgentConnectNav'), action('Board', 'hqPreviewBoardNav'));
    el('todayStatus').textContent = vitals.source === 'stub'
      ? 'Vitals schema ready · feeds waiting · America/Chicago.'
      : vitals.source === 'partial'
        ? 'Some vitals unavailable · authorized slices only.'
        : 'Live employee vitals · America/Chicago.';
    if (typeof NaviDashboardStrip !== 'undefined') NaviDashboardStrip.refresh?.(vitals);
  }
  return {configure, reset, leave, open};
})();
