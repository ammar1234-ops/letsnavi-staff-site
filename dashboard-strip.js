/* LIVE role-gated update strip at the top of every staff account.
 * Employee vitals chips — not vague ACL labels or empty cards. */
'use strict';
const NaviDashboardStrip = (() => {
  const el = id => document.getElementById(id);
  const node = (tag, value, className) => {
    const item = document.createElement(tag);
    item.textContent = value;
    if (className) item.className = className;
    return item;
  };
  let person = null, acl = null, caps = {}, epoch = 0, sequence = 0, timer = null, lastVitals = null, companyToday = null;

  function reset() {
    epoch++; sequence++; person = null; acl = null; caps = {}; lastVitals = null; companyToday = null;
    clearInterval(timer); timer = null;
    const strip = el('hqUpdateStrip');
    if (!strip) return;
    strip.hidden = true;
    strip.replaceChildren();
    strip.removeAttribute('data-seat');
    strip.removeAttribute('data-live');
  }

  function setCompanyToday(events) {
    companyToday = Array.isArray(events) ? events : [];
    if (person && lastVitals) draw(lastVitals);
  }

  function configure(next, nextAcl, available) {
    if (person && person.user_id !== next.user_id) reset();
    person = next;
    acl = nextAcl || NaviDashboardAcl.defaults(next);
    caps = available || {};
    clearInterval(timer);
    timer = setInterval(() => { if (person) refresh(); }, 60000);
    refresh();
  }

  function leave() { sequence++; }

  function chip(label, value, tone) {
    const item = node('div', '', `update-chip${tone ? ` update-chip-${tone}` : ''}`);
    item.append(node('span', label, 'update-chip-label'), node('strong', value));
    return item;
  }

  function action(label, target) {
    const button = node('button', label);
    button.type = 'button';
    button.addEventListener('click', () => el(target)?.click());
    return button;
  }

  function money(map) {
    if (typeof NaviEmployeeVitals !== 'undefined') {
      const formatted = NaviEmployeeVitals.moneyFormat(map);
      return formatted || 'None recorded';
    }
    const rows = Object.entries(map || {});
    if (!rows.length) return 'None recorded';
    return rows.map(([currency, value]) => {
      const amount = Number(value);
      if (!Number.isFinite(amount)) return String(value);
      const code = currency.startsWith('USD') ? 'USD' : currency;
      return amount.toLocaleString(undefined, {style: 'currency', currency: code, maximumFractionDigits: amount < 1 ? 4 : 2});
    }).join(' + ');
  }

  function skeleton() {
    const strip = el('hqUpdateStrip');
    if (!strip || !person || !acl || !NaviDashboardAcl.allowed(acl, 'update_strip')) {
      if (strip) strip.hidden = true;
      return null;
    }
    strip.hidden = false;
    strip.dataset.seat = person.seat;
    strip.dataset.live = 'loading';
    strip.replaceChildren();

    const lead = node('div', '', 'update-strip-lead');
    lead.append(
      node('span', 'LIVE', 'update-live-badge'),
      node('p', 'UPDATES', 'eyebrow'),
      node('p', `${acl.title || person.title}`, 'update-strip-role'),
    );
    strip.append(lead);
    const chips = node('div', '', 'update-strip-chips');
    chips.append(chip('Status', 'Loading…', 'muted'));
    strip.append(chips);
    return strip;
  }

  async function refresh(prefetched) {
    if (!person || !acl || !NaviDashboardAcl.allowed(acl, 'update_strip')) {
      const strip = el('hqUpdateStrip');
      if (strip) strip.hidden = true;
      return;
    }
    const ticket = epoch, current = ++sequence;
    if (!prefetched) skeleton();
    let vitals = prefetched || lastVitals;
    try {
      const loads = [];
      if (!prefetched && typeof NaviEmployeeVitals !== 'undefined') {
        loads.push(NaviEmployeeVitals.load(person, acl, caps).then(value => { vitals = value; }));
      }
      if (typeof NaviCompanyCalendar !== 'undefined') {
        loads.push(NaviCompanyCalendar.todayEvents().then(events => { companyToday = events; }).catch(() => { companyToday = companyToday || []; }));
      }
      if (loads.length) await Promise.all(loads);
    } catch (error) {
      if (epoch !== ticket || sequence !== current || !person) return;
      if (error.status === 401 || error.status === 403) return;
      vitals = lastVitals || (typeof NaviEmployeeVitals !== 'undefined' ? NaviEmployeeVitals.empty(person, acl) : null);
    }
    if (epoch !== ticket || sequence !== current || !person) return;
    if (vitals) lastVitals = vitals;
    draw(vitals || NaviEmployeeVitals.empty(person, acl));
  }

  function draw(vitals) {
    const strip = el('hqUpdateStrip');
    if (!strip || !person || !acl) return;
    strip.hidden = false;
    strip.dataset.seat = person.seat;
    strip.dataset.live = vitals.source === 'live' ? 'ok' : vitals.source === 'partial' ? 'partial' : 'stub';
    strip.replaceChildren();

    const lead = node('div', '', 'update-strip-lead');
    lead.append(
      node('span', 'LIVE', 'update-live-badge'),
      node('p', 'UPDATES', 'eyebrow'),
      node('p', `${acl.title || person.title}`, 'update-strip-role'),
      node('p', new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}).format(new Date()) + ' CT', 'update-strip-clock'),
    );
    strip.append(lead);

    const chips = node('div', '', 'update-strip-chips');

    const companyEvents = companyToday || [];
    const companyLabel = companyEvents.length
      ? (companyEvents[0].title.length > 36 ? `${companyEvents[0].title.slice(0, 34)}…` : companyEvents[0].title)
      : 'None today';
    chips.append(chip('Company calendar', companyEvents.length ? companyLabel : 'None today', companyEvents.length ? 'hot' : 'muted'));

    if (NaviDashboardAcl.allowed(acl, 'tasks') && caps.tasks === true) {
      chips.append(chip('Open tasks', String(vitals.current_tasks_open ?? 0), vitals.current_tasks_open ? 'hot' : 'ok'));
    }

    if (vitals.last_work) {
      chips.append(chip('Last work', vitals.last_work.title.slice(0, 42), 'ok'));
    } else if (caps.tasks === true) {
      chips.append(chip('Last work', vitals.source === 'stub' ? 'Waiting' : 'None yet', 'muted'));
    }

    if (vitals.progress) {
      const pct = vitals.progress.percent;
      chips.append(chip('Progress', pct == null ? '—' : `${pct}%`, pct == null ? 'muted' : pct >= 70 ? 'ok' : 'hot'));
    }

    if (caps.calendar === true) {
      const n = vitals.upcoming_meetings?.length || 0;
      chips.append(chip('Meetings · 7d', String(n), n ? 'hot' : 'ok'));
    }

    if (NaviDashboardAcl.allowed(acl, 'team_inbox') || caps.tasks === true) {
      const n = vitals.teammate_requests?.length || 0;
      chips.append(chip('Teammate asks', String(n), n ? 'hot' : 'ok'));
    }

    if (vitals.money?.visible) {
      const formatted = money(vitals.money.amounts);
      chips.append(chip(vitals.money.label, formatted === 'None recorded' ? '—' : formatted, formatted === 'None recorded' ? 'muted' : 'ok'));
    }

    if (vitals.users) {
      chips.append(chip('Live users', vitals.users.live_count == null ? '—' : String(vitals.users.live_count), vitals.users.live_count ? 'ok' : 'muted'));
      if (vitals.users.brought_by_me != null || NaviDashboardAcl.allowed(acl, 'marketing_own_marketing') || NaviDashboardAcl.allowed(acl, 'marketing_combined_money')) {
        chips.append(chip(vitals.users.brought_label || 'Users brought', vitals.users.brought_by_me == null ? '—' : String(vitals.users.brought_by_me), vitals.users.brought_by_me ? 'ok' : 'muted'));
      }
    }

    if (NaviDashboardAcl.allowed(acl, 'agent_connect') && caps.agent_connect === true) {
      // Agents linked still useful; keep a light presence without a second fetch when vitals just loaded.
      chips.append(chip('Agents', 'Connect', 'ok'));
    }

    if (NaviDashboardAcl.allowed(acl, 'admin_agents_status')) {
      chips.append(chip('Admin agents', 'Ammar only · Brain/App/Review/Money/CEO', 'hot'));
    }
    if (NaviDashboardAcl.allowed(acl, 'progression_proposals')) {
      chips.append(chip('Progression', 'Lead proposals open', 'ok'));
    }
    if (NaviDashboardAcl.allowed(acl, 'crawl_status') || NaviDashboardAcl.allowed(acl, 'data_fetch_status')) {
      chips.append(chip('Data crawl', 'Brain/Data lane', 'ok'));
    }
    if (!NaviDashboardAcl.allowed(acl, 'transactional_email_spend')) {
      chips.append(chip('Email spend', 'Report pending', 'muted'));
    }

    if (!chips.childElementCount) chips.append(chip('Live', 'No metrics for this seat yet', 'muted'));
    strip.append(chips);

    const actions = node('div', '', 'update-strip-actions');
    actions.append(action('Company calendar', 'hqCompanyCalendarNav'));
    if (NaviDashboardAcl.allowed(acl, 'role_qa')) {
      const ask = node('button', 'What do I need to do?');
      ask.type = 'button';
      ask.addEventListener('click', () => {
        if (el('roleQaForm')?.elements.question) el('roleQaForm').elements.question.value = 'What do I need to do?';
        el('hqRoleQaNav')?.click();
      });
      actions.append(ask);
    }
    if (NaviDashboardAcl.allowed(acl, 'agent_connect')) actions.append(action('Connect agent', 'hqAgentConnectNav'));
    if (NaviDashboardAcl.allowed(acl, 'budgeter_full_financials')) actions.append(action('CFO Budgeter', 'hqBudgeterNav'));
    if (NaviDashboardAcl.allowed(acl, 'marketing_own_marketing')) actions.append(action('Marketing', 'hqMarketingNav'));
    const refreshBtn = node('button', 'Refresh');
    refreshBtn.type = 'button';
    refreshBtn.addEventListener('click', () => refresh());
    actions.append(refreshBtn);
    strip.append(actions);
  }

  return {configure, reset, leave, refresh, draw, setCompanyToday, getAcl: () => acl};
})();
