/* Role agent — same UI for every employee.
 * Toggle → navigate to answer page + bottom popup (expands briefly, then
 * auto-compacts; user can open/close fully). Display name = role title.
 * Marketing binds Content / Copy / Outreach under CMO (Venn). Agents may
 * message other dept agents; on login those show as from that employee’s agent.
 * Connect path matches agents.letsnavi.com / role matrix. Official Brain/App/
 * Review/Money/CEO stay Ammar-only. */
'use strict';
const NaviRoleQa = (() => {
  const el = id => document.getElementById(id);
  const AGENTS_SITE = 'https://agents.letsnavi.com';
  const POPUP_MS = 4500;
  const node = (tag, value, className) => {
    const item = document.createElement(tag);
    item.textContent = value;
    if (className) item.className = className;
    return item;
  };
  let person = null, acl = null, enabled = false, epoch = 0, sequence = 0, busy = false;
  let dockMode = 'hidden'; // hidden | peek | open
  let compactTimer = null;
  let navigateHandler = null;
  let loginInboxShownFor = null;
  /** @type {{role: 'user'|'agent'|'peer', text: string, at: string, meta?: string, from_agent?: string, from_employee?: string}[]} */
  let turns = [];
  /** @type {{from_agent: string, from_employee: string, text: string, at: string}[]} */
  let inbox = [];

  function agentRole() {
    if (typeof NaviMarketingOrg !== 'undefined' && person?.seat) {
      return NaviMarketingOrg.agentRoleForSeat(person.seat) || NaviMarketingOrg.roleForSeat(person.seat);
    }
    return null;
  }

  function displayName() {
    if (typeof NaviMarketingOrg !== 'undefined' && person) {
      const named = NaviMarketingOrg.agentDisplayName(person);
      if (named) return named;
    }
    return acl?.role_agent_title || person?.title || 'Role agent';
  }

  function sessionName() {
    if (typeof NaviMarketingOrg !== 'undefined' && person) {
      const session = NaviMarketingOrg.agentSessionName(person);
      if (session) return session;
    }
    return acl?.role_agent_session || NaviDashboardAcl.session(person?.title || acl?.title);
  }

  function clearCompactTimer() {
    if (compactTimer) { clearTimeout(compactTimer); compactTimer = null; }
  }

  function setDock(mode) {
    const dock = el('roleAgentDock');
    if (!dock) return;
    dockMode = mode;
    dock.hidden = mode === 'hidden';
    dock.dataset.mode = mode;
    dock.setAttribute('aria-expanded', String(mode === 'open'));
    const toggle = el('roleAgentDockToggle');
    if (toggle) toggle.setAttribute('aria-expanded', String(mode === 'open'));
  }

  function scheduleCompact() {
    clearCompactTimer();
    compactTimer = setTimeout(() => {
      compactTimer = null;
      if (dockMode === 'open' || dockMode === 'peek') setDock('peek');
      paintDock();
    }, POPUP_MS);
  }

  function reset() {
    epoch++; sequence++; person = null; acl = null; enabled = false; busy = false;
    turns = []; inbox = []; loginInboxShownFor = null;
    clearCompactTimer();
    setDock('hidden');
    el('hqRoleQa').hidden = true;
    el('hqRoleQaNav').hidden = true;
    for (const id of ['roleQaStatus', 'roleQaAnswer', 'roleQaMeta']) el(id)?.replaceChildren();
    el('roleQaForm')?.reset();
    const dash = el('todayRoleChat');
    if (dash) { dash.hidden = true; dash.replaceChildren(); }
    const dock = el('roleAgentDock');
    if (dock) dock.replaceChildren();
  }

  function configure(next, nextAcl) {
    if (person && person.user_id !== next.user_id) reset();
    person = next;
    acl = nextAcl || NaviDashboardAcl.defaults(next);
    if (acl && !acl.role_agent_title) {
      acl = {...acl, role_agent_title: displayName(), role_agent_session: sessionName()};
    }
    enabled = NaviDashboardAcl.allowed(acl, 'role_qa');
    el('hqRoleQaNav').hidden = !enabled;
    if (!enabled) {
      el('hqRoleQa').hidden = true;
      setDock('hidden');
      const dash = el('todayRoleChat');
      if (dash) { dash.hidden = true; dash.replaceChildren(); }
    } else {
      el('hqRoleQaNav').textContent = displayName();
    }
  }

  function leave() { sequence++; }

  function valid(ticket, id, seq) {
    return ticket === epoch && person?.user_id === id && seq === sequence && enabled;
  }

  function stamp(iso) {
    const when = iso ? new Date(iso) : new Date();
    return when.toLocaleString('en-US', {
      timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit',
    }) + ' CT';
  }

  function chatTurn(row) {
    const isUser = row.role === 'user';
    const turn = node('div', '', `chat-turn ${isUser ? 'chat-ask' : 'chat-answer chat-peer'}`);
    if (isUser) {
      const bubble = node('div', '', 'chat-bubble');
      bubble.append(node('p', row.text));
      bubble.append(node('span', stamp(row.at), 'chat-time'));
      turn.append(bubble);
    } else {
      const label = row.from_agent || row.meta || displayName();
      const mark = node('span', label.slice(0, 2).toUpperCase(), 'chat-mark');
      mark.setAttribute('aria-hidden', 'true');
      const body = node('div', '', 'chat-body');
      const who = row.from_employee ? `${label} · ${row.from_employee}` : label;
      body.append(node('h5', who, 'chat-label'));
      body.append(node('p', row.text));
      body.append(node('span', stamp(row.at), 'chat-time'));
      turn.append(mark, body);
    }
    return turn;
  }

  function drawPage(result) {
    const root = el('roleQaAnswer');
    root.replaceChildren();
    root.append(node('h3', displayName()), node('p', result.answer));
    if (result.next_steps?.length) {
      const list = document.createElement('ul');
      for (const step of result.next_steps) list.append(node('li', step));
      root.append(node('h4', 'Next'), list);
    }
    el('roleQaMeta').textContent = [
      `Role: ${result.role_title || person?.title}`,
      `Agent: ${displayName()}`,
      `Session: ${result.role_agent_session || sessionName()}`,
      `Intent: ${result.intent}`,
      result.coverage,
    ].filter(Boolean).join(' · ');
  }

  function paintPageChrome() {
    const title = el('roleQaTitle');
    if (title) title.textContent = displayName();
    const eyebrow = el('hqRoleQa')?.querySelector('.eyebrow');
    if (eyebrow) eyebrow.textContent = 'YOUR ROLE AGENT';
  }

  function paintDock() {
    const dock = el('roleAgentDock');
    if (!dock || !person || !enabled) return;
    if (dockMode === 'hidden') { dock.hidden = true; return; }
    dock.hidden = false;
    dock.replaceChildren();
    dock.dataset.mode = dockMode;

    const bar = node('div', '', 'role-agent-dock-bar');
    const nameBtn = node('button', displayName(), 'role-agent-dock-name');
    nameBtn.type = 'button';
    nameBtn.id = 'roleAgentDockToggle';
    nameBtn.setAttribute('aria-expanded', String(dockMode === 'open'));
    nameBtn.addEventListener('click', () => {
      clearCompactTimer();
      setDock(dockMode === 'open' ? 'peek' : 'open');
      paintDock();
    });
    bar.append(nameBtn);
    if (inbox.length) bar.append(node('span', String(inbox.length), 'role-agent-dock-badge'));
    const openFull = node('button', dockMode === 'open' ? 'Compact' : 'Open', 'role-agent-dock-action');
    openFull.type = 'button';
    openFull.addEventListener('click', () => {
      clearCompactTimer();
      setDock(dockMode === 'open' ? 'peek' : 'open');
      paintDock();
    });
    const goAnswer = node('button', 'Answer page', 'role-agent-dock-action');
    goAnswer.type = 'button';
    goAnswer.addEventListener('click', () => {
      if (typeof navigateHandler === 'function') navigateHandler();
      else el('hqRoleQaNav')?.click();
    });
    bar.append(openFull, goAnswer);
    dock.append(bar);

    if (dockMode === 'peek') {
      const peek = node('p', inbox[0]?.text || turns.at(-1)?.text || `Talk with ${displayName()}.`, 'role-agent-dock-peek');
      dock.append(peek);
      return;
    }

    const thread = node('div', '', 'role-agent-dock-thread');
    thread.setAttribute('role', 'log');
    thread.setAttribute('aria-live', 'polite');
    const rows = [
      ...inbox.map(row => ({
        role: 'peer',
        text: row.text,
        at: row.at,
        from_agent: row.from_agent,
        from_employee: row.from_employee,
      })),
      ...turns,
    ];
    if (!rows.length) {
      thread.append(chatTurn({
        role: 'agent',
        text: `I’m ${displayName()}. Ask what you need to do — answers use authorized staff data only. I can also relay messages from other department agents.`,
        at: new Date().toISOString(),
        meta: displayName(),
      }));
    } else {
      for (const row of rows.slice(-12)) thread.append(chatTurn(row));
    }
    dock.append(thread);

    const form = document.createElement('form');
    form.className = 'role-agent-dock-form';
    form.setAttribute('aria-label', `Ask ${displayName()}`);
    const input = document.createElement('input');
    input.name = 'question';
    input.required = true;
    input.maxLength = 500;
    input.placeholder = 'What do I need to do?';
    input.autocomplete = 'off';
    const submit = node('button', busy ? '…' : 'Ask');
    submit.type = 'submit';
    submit.disabled = busy;
    form.append(input, submit);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const question = String(new FormData(event.currentTarget).get('question') || '').trim();
      if (question) ask(question, {dashboard: true});
    });
    dock.append(form);
    thread.scrollTop = thread.scrollHeight;
  }

  function paintDashboardCard() {
    const root = el('todayRoleChat');
    if (!root || !person || !enabled) return;
    root.hidden = false;
    root.replaceChildren();
    root.setAttribute('aria-label', `${displayName()} role agent`);

    const head = node('div', '', 'today-role-chat-head');
    head.append(node('p', 'YOUR ROLE AGENT', 'eyebrow'));
    head.append(node('h3', displayName()));
    const bind = agentRole();
    const note = bind
      ? `Bound to ${bind.title} under CMO Venn (Content / Copy / Outreach). Session “${sessionName()}”.`
      : `Session “${sessionName()}”. Same connect path as agents.letsnavi.com.`;
    head.append(node('p', note, 'today-empty'));

    const toggle = node('button', 'Open role agent');
    toggle.type = 'button';
    toggle.className = 'today-role-agent-toggle';
    toggle.addEventListener('click', () => toggleAgent({navigate: true}));
    head.append(toggle);

    const links = node('div', '', 'today-role-chat-links');
    const agents = node('a', 'Open agents.letsnavi.com', 'nav-external toolbar-link');
    agents.href = AGENTS_SITE;
    agents.target = '_blank';
    agents.rel = 'noopener noreferrer';
    links.append(agents);
    if (NaviDashboardAcl.allowed(acl, 'agent_connect')) {
      const connect = node('button', 'Connect agent');
      connect.type = 'button';
      connect.addEventListener('click', () => el('hqAgentConnectNav')?.click());
      links.append(connect);
    }
    head.append(links);
    root.append(head);
  }

  function localAnswer(question) {
    const session = sessionName();
    const name = displayName();
    const q = question.toLowerCase();
    let answer = `You are ${person.title}. Your role agent is ${name}. Connect as “${session}”.`;
    const next_steps = ['Open Connect your agent', 'Open Dashboard'];
    let intent = 'other';
    if (q.includes('what do i need') || q.includes('to do')) {
      intent = 'what_do_i_need_to_do';
      answer = `As ${person.title} (${name}): connect your role agent, check Dashboard, and publish from the dept preview board when ready.`;
      if (NaviDashboardAcl.allowed(acl, 'marketing_own_marketing')) {
        answer += ' Marketing: your own marketing and money lane only.';
        next_steps.push('Open Marketing');
      }
      if (NaviDashboardAcl.allowed(acl, 'budgeter_full_financials')) {
        answer += ' CFO: open Budgeter for full financials.';
        next_steps.push('Open CFO Budgeter');
      }
    } else if (NaviDashboardAcl.allowed(acl, 'admin_agents_status') === false && (q.includes('brain') || q.includes('ceo agent') || q.includes('admin'))) {
      intent = 'admin_agents';
      answer = 'Official Brain/App/Review/Money/CEO agents are Ammar-only. This seat uses a role agent instead.';
    }
    return {
      question,
      intent,
      answer,
      role_title: person.title,
      role_agent_session: session,
      next_steps,
      coverage: acl?.coverage || 'Local ACL defaults.',
    };
  }

  async function ask(question, options = {}) {
    if (!person || !enabled || busy) return;
    const ticket = epoch, id = person.user_id, seq = ++sequence;
    const dashboard = options.dashboard === true;
    busy = true;
    if (dashboard) {
      turns.push({role: 'user', text: question, at: new Date().toISOString()});
      paintDock();
    } else {
      el('roleQaStatus').textContent = 'Asking the staff server…';
      el('roleQaForm').querySelector('button').disabled = true;
    }
    try {
      const result = await request('/api/staff/hq/role-qa', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-Navi-HQ': '1'},
        body: JSON.stringify({question}),
      });
      if (!valid(ticket, id, seq)) return;
      if (dashboard) {
        const steps = result.next_steps?.length ? `\n\nNext: ${result.next_steps.join(' · ')}` : '';
        turns.push({
          role: 'agent',
          text: `${result.answer}${steps}`,
          at: new Date().toISOString(),
          meta: displayName(),
        });
        paintDock();
      } else {
        drawPage(result);
        el('roleQaStatus').textContent = 'Answer updated from authorized staff data.';
      }
    } catch (error) {
      if (!valid(ticket, id, seq)) return;
      if (error.status === 404 || error.status === 503) {
        const local = localAnswer(question);
        if (dashboard) {
          const steps = local.next_steps?.length ? `\n\nNext: ${local.next_steps.join(' · ')}` : '';
          turns.push({
            role: 'agent',
            text: `${local.answer}${steps}`,
            at: new Date().toISOString(),
            meta: displayName(),
          });
          paintDock();
        } else {
          drawPage(local);
          el('roleQaStatus').textContent = 'Answered from local ACL defaults (HQ role-qa route not enabled yet).';
        }
      } else if (dashboard) {
        turns.push({
          role: 'agent',
          text: error.message || 'Could not reach the staff server.',
          at: new Date().toISOString(),
          meta: displayName(),
        });
        paintDock();
      } else {
        el('roleQaStatus').textContent = error.message;
        el('roleQaAnswer').replaceChildren();
        el('roleQaMeta').replaceChildren();
      }
    } finally {
      if (valid(ticket, id, seq) || ticket === epoch) {
        busy = false;
        if (dashboard) paintDock();
        else {
          const button = el('roleQaForm')?.querySelector('button');
          if (button) button.disabled = false;
        }
      }
    }
  }

  function open() {
    if (!enabled || !person) return;
    paintPageChrome();
    el('roleQaStatus').textContent = `Ask ${displayName()} — answers use your role and authorized slices only.`;
    el('roleQaMeta').textContent = `${person.title} · ${displayName()} · ${sessionName()}`;
  }

  function mountDashboard() {
    if (!enabled || !person) {
      const dash = el('todayRoleChat');
      if (dash) { dash.hidden = true; dash.replaceChildren(); }
      return;
    }
    paintDashboardCard();
  }

  /** Toggle role agent: navigate to answer page + bottom popup, then auto-compact. */
  function toggleAgent(options = {}) {
    if (!enabled || !person) return;
    const shouldNavigate = options.navigate !== false;
    if (shouldNavigate && typeof navigateHandler === 'function') navigateHandler();
    else if (shouldNavigate) el('hqRoleQaNav')?.click();
    setDock('open');
    paintDock();
    scheduleCompact();
  }

  function onNavigate(handler) {
    navigateHandler = typeof handler === 'function' ? handler : null;
  }

  async function showLoginInbox() {
    if (!enabled || !person) return;
    if (loginInboxShownFor === person.user_id) return;
    loginInboxShownFor = person.user_id;
    const ticket = epoch, id = person.user_id;
    try {
      const remote = await request('/api/staff/hq/role-agent-inbox').catch(err => {
        if (err?.status === 404 || err?.status === 503) return null;
        throw err;
      });
      if (ticket !== epoch || person?.user_id !== id) return;
      if (remote?.items?.length) {
        inbox = remote.items.map(row => ({
          from_agent: row.from_agent || row.from_role_title || 'Role agent',
          from_employee: row.from_employee || row.from_display_name || 'Teammate',
          text: row.text || row.body || '',
          at: row.at || row.created_at || new Date().toISOString(),
        }));
      }
    } catch (error) {
      if (ticket !== epoch || person?.user_id !== id) return;
      if (error?.status === 401 || error?.status === 403) return;
    }
    if (ticket !== epoch || person?.user_id !== id || !enabled) return;
    // No invented peer traffic — empty inbox still opens the dock with own agent greeting.
    if (!turns.length) {
      turns = [{
        role: 'agent',
        text: inbox.length
          ? `${inbox.length} message${inbox.length === 1 ? '' : 's'} from other department agents.`
          : `I’m ${displayName()}. Cross-department agent messages appear here on login when teammates’ agents write you.`,
        at: new Date().toISOString(),
        meta: displayName(),
      }];
    }
    setDock('open');
    paintDock();
    scheduleCompact();
  }

  el('roleQaForm')?.addEventListener('submit', event => {
    event.preventDefault();
    const question = String(new FormData(event.currentTarget).get('question') || '').trim();
    if (question) ask(question, {dashboard: false});
  });

  return {
    configure, reset, leave, open, ask, mountDashboard, toggleAgent, onNavigate,
    showLoginInbox, displayName, sessionName, agentRole,
  };
})();
