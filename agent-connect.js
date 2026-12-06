/* Connect up to two AI agents for this person's role. Tokens never go in browser storage. */
'use strict';
const NaviAgentConnect = (() => {
  const el = id => document.getElementById(id);
  const AGENTS_SITE = 'https://agents.letsnavi.com';
  const node = (tag, value, className) => {
    const item = document.createElement(tag);
    item.textContent = value;
    if (className) item.className = className;
    return item;
  };
  let person = null, enabled = false, page = null, epoch = 0, sequence = 0, visible = false, busy = false;
  let revealedToken = null;

  function ingestUrl() {
    return page?.ingest_url || `${location.origin}/api/staff/hq/preview-board/ingest`;
  }
  function agentsSiteUrl() {
    return page?.agents_site_url || AGENTS_SITE;
  }
  function mcpUrl() {
    return page?.mcp_url || 'https://hq.letsnavi.com/mcp';
  }

  function reset() {
    epoch++; sequence++; person = null; enabled = false; page = null; visible = false; busy = false; revealedToken = null;
    el('hqAgentConnectNav').hidden = true;
    el('hqAgentConnect').hidden = true;
    for (const id of ['agentConnectStatus', 'agentConnectCoverage', 'agentConnectList', 'agentConnectGuide']) el(id).replaceChildren();
    el('agentConnectForm')?.reset();
    el('agentConnectRefresh').disabled = false;
  }
  function configure(next, available) {
    if (person && person.user_id !== next.user_id) reset();
    person = next; enabled = available === true;
    el('hqAgentConnectNav').hidden = !enabled;
    if (!enabled) reset();
  }
  function leave() { visible = false; sequence++; busy = false; el('agentConnectRefresh').disabled = false; }
  function valid(ticket, id, seq) { return ticket === epoch && person?.user_id === id && seq === sequence && visible; }

  function copyButton(label, text) {
    const button = node('button', label);
    button.type = 'button';
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = 'Copied';
        setTimeout(() => { button.textContent = label; }, 1500);
      } catch {
        button.textContent = 'Select and copy manually';
      }
    });
    return button;
  }

  function agentsLink(label, href) {
    const anchor = node('a', label, 'nav-external toolbar-link');
    anchor.href = href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
  }

  /** Same three links for every employee and every provider — no special-case people. */
  function uniformLinks(target, row) {
    const mcp = row?.mcp_url || mcpUrl();
    const ingest = row?.ingest_url || ingestUrl();
    const agents = row?.agents_site_url || agentsSiteUrl();
    target.append(
      agentsLink('Open agents site', agents),
      copyButton('Copy MCP URL', mcp),
      copyButton('Copy ingest URL', ingest),
    );
  }

  function renderForm() {
    const form = el('agentConnectForm');
    if (!form || !page) return;
    const provider = form.elements.provider;
    const department = form.elements.department;
    const session = form.elements.session_name;
    const selectedProvider = provider.value;
    const selectedDepartment = department.value;
    provider.replaceChildren(...page.providers.map(row => {
      const option = node('option', row.label);
      option.value = row.id;
      return option;
    }));
    if (page.providers.some(row => row.id === selectedProvider)) provider.value = selectedProvider;
    department.replaceChildren(...page.departments.map(key => {
      const labels = {board: 'Leadership', development: 'Engineering', marketing: 'Marketing', data: 'Data'};
      const option = node('option', labels[key] || key);
      option.value = key;
      return option;
    }));
    if (page.departments.includes(selectedDepartment)) department.value = selectedDepartment;
    else if (page.departments[0]) department.value = page.departments[0];
    if (!session.value || session.value === page.required_session_name || page.items.length === 0) {
      session.value = page.required_session_name;
    }
    form.elements.primary.checked = page.items.length === 0 || !page.items.some(row => row.primary);
    el('agentConnectLimit').textContent = `${page.items.length} of ${page.max_connections} connected · Role: ${page.role_title}`;
    form.querySelector('button[type="submit"]').disabled = busy || page.items.length >= page.max_connections;
  }

  function renderGuide() {
    const root = el('agentConnectGuide');
    root.replaceChildren();
    if (!page) return;
    const agents = agentsSiteUrl();
    const mcp = mcpUrl();
    const ingest = ingestUrl();
    root.append(
      node('h3', 'How to connect'),
      node('p', `Your main session must be named "${page.required_session_name}". Up to two agents. Each is bound only to your role.`),
      node('p', `Agents site (same for every employee): ${agents}`),
      node('p', `HQ connector URL: ${mcp}`),
      node('p', `Preview ingest URL: ${ingest}`),
    );
    const links = node('div', '', 'toolbar agent-uniform-links');
    uniformLinks(links);
    root.append(links);
    const list = node('ul', '');
    for (const line of [
      'Every provider uses the same three links above — Codex, Claude, ChatGPT, Muse, Cursor, or webhook.',
      'Claude: Settings → Connectors → Add custom connector → paste the MCP URL → sign in with LetsNavi.',
      'Codex: codex mcp add letsnavi-hq --url <MCP URL>, then sign in when asked.',
      'ChatGPT / Muse / Cursor / webhook: use the MCP URL and/or Bearer token with the ingest URL.',
      'Completed work lands on your department preview board until you approve publish.',
    ]) list.append(node('li', line));
    root.append(list);
    if (revealedToken) {
      const notice = node('aside', '', 'agent-token-reveal');
      notice.append(
        node('h4', 'API token — copy now'),
        node('p', 'Shown once. Agents send Authorization: Bearer <token> when posting completed work.'),
        node('code', revealedToken.token),
      );
      notice.append(copyButton('Copy token', revealedToken.token));
      notice.append(node('p', `Ingest URL: ${ingest}`));
      notice.append(copyButton('Copy ingest URL', ingest));
      notice.append(agentsLink('Open agents site', agents));
      root.prepend(notice);
    }
  }

  function renderList() {
    const root = el('agentConnectList');
    root.replaceChildren();
    if (!page) return;
    if (!page.items.length) {
      const empty = node('div', '', 'empty-state empty-state-guide');
      empty.append(
        node('p', 'No agents connected yet.'),
        node('p', `Pick a provider on the left. Your main session must be named “${page.required_session_name}”. After connect, copy the one-time API token. Every provider gets the same agents site, MCP, and ingest links.`),
      );
      const next = node('div', '', 'toolbar');
      next.append(agentsLink('Open agents site', agentsSiteUrl()));
      const board = node('button', 'Open dept preview board');
      board.type = 'button';
      board.addEventListener('click', () => el('hqPreviewBoardNav').click());
      next.append(board);
      empty.append(next);
      root.append(empty);
      return;
    }
    for (const row of page.items) {
      const article = node('article', '', 'task-card agent-connect-card');
      article.append(
        node('h3', `${row.label || row.provider_label}${row.primary ? ' · Main' : ''}`),
        node('p', `${row.provider_label} · ${row.session_name}`, 'task-meta'),
        node('p', `Role ${row.role_title} · Department ${({board:'Leadership',development:'Engineering',marketing:'Marketing',data:'Data'})[row.department] || row.department}`, 'task-meta'),
      );
      if (row.last_used_at) article.append(node('p', `Last used ${new Date(row.last_used_at).toLocaleString('en-US', {timeZone:'America/Chicago'})} Chicago`, 'task-meta'));
      const steps = node('ol', '', 'agent-setup');
      for (const step of row.setup) steps.append(node('li', step));
      article.append(steps);
      const actions = node('div', '', 'toolbar agent-uniform-links');
      uniformLinks(actions, row);
      const rotate = node('button', 'Rotate API token');
      rotate.type = 'button';
      rotate.disabled = busy;
      rotate.addEventListener('click', () => rotateToken(row.id));
      const remove = node('button', 'Disconnect');
      remove.type = 'button';
      remove.disabled = busy;
      remove.addEventListener('click', () => disconnect(row.id, row.session_name));
      actions.append(rotate, remove);
      article.append(actions);
      root.append(article);
    }
  }

  function render() {
    renderForm();
    renderList();
    renderGuide();
  }

  async function load() {
    if (!person || !enabled) return;
    visible = true;
    const ticket = epoch, id = person.user_id, seq = ++sequence;
    el('agentConnectRefresh').disabled = true;
    el('agentConnectStatus').textContent = 'Loading your agent connections…';
    try {
      const result = await request('/api/staff/hq/agent-connect');
      if (!valid(ticket, id, seq)) return;
      page = result;
      el('agentConnectCoverage').textContent = `${page.coverage} Read ${new Date(page.read_at).toLocaleString('en-US', {timeZone:'America/Chicago'})} Chicago.`;
      el('agentConnectStatus').textContent = 'Connections updated.';
      render();
    } catch (error) {
      if (!valid(ticket, id, seq)) return;
      page = null;
      el('agentConnectList').replaceChildren();
      el('agentConnectCoverage').replaceChildren();
      el('agentConnectStatus').textContent = error.message;
      if (error.status === 401 || error.status === 403) failed(error);
    } finally {
      if (valid(ticket, id, seq)) el('agentConnectRefresh').disabled = false;
    }
  }

  async function connect(event) {
    event.preventDefault();
    if (!person || !enabled || busy || !page) return;
    if (page.items.length >= page.max_connections) {
      el('agentConnectStatus').textContent = `You already have ${page.max_connections} agents.`;
      return;
    }
    const form = event.currentTarget;
    const body = {
      provider: form.elements.provider.value,
      label: String(form.elements.label.value || '').trim(),
      session_name: String(form.elements.session_name.value || '').trim(),
      department: form.elements.department.value,
      primary: form.elements.primary.checked || page.items.length === 0,
    };
    busy = true;
    const ticket = epoch, id = person.user_id;
    el('agentConnectStatus').textContent = 'Connecting…';
    try {
      const created = await request('/api/staff/hq/agent-connect', {
        method: 'POST',
        headers: {'X-Navi-HQ': '1'},
        body: JSON.stringify(body),
      });
      if (ticket !== epoch || person?.user_id !== id || !visible) return;
      revealedToken = {id: created.id, token: created.token};
      form.reset();
      el('agentConnectStatus').textContent = 'Connected. Copy the API token now — it is shown once.';
      busy = false;
      await load();
    } catch (error) {
      if (ticket === epoch && person?.user_id === id && visible) {
        el('agentConnectStatus').textContent = error.message;
        if (error.status === 401 || error.status === 403) failed(error);
      }
    } finally {
      if (ticket === epoch && person?.user_id === id) busy = false;
    }
  }

  async function rotateToken(connectionId) {
    if (busy || !confirm('Rotate this API token? The old token stops working immediately.')) return;
    busy = true;
    const ticket = epoch, id = person.user_id;
    try {
      const updated = await request(`/api/staff/hq/agent-connect/${encodeURIComponent(connectionId)}/rotate-token`, {
        method: 'POST',
        headers: {'X-Navi-HQ': '1'},
        body: '{}',
      });
      if (ticket !== epoch || person?.user_id !== id || !visible) return;
      revealedToken = {id: updated.id, token: updated.token};
      el('agentConnectStatus').textContent = 'New token ready. Copy it now.';
      busy = false;
      await load();
    } catch (error) {
      if (ticket === epoch && person?.user_id === id && visible) {
        el('agentConnectStatus').textContent = error.message;
        if (error.status === 401 || error.status === 403) failed(error);
      }
    } finally {
      if (ticket === epoch && person?.user_id === id) busy = false;
    }
  }

  async function disconnect(connectionId, sessionName) {
    if (busy || !confirm(`Disconnect "${sessionName}"?`)) return;
    busy = true;
    const ticket = epoch, id = person.user_id;
    try {
      await request(`/api/staff/hq/agent-connect/${encodeURIComponent(connectionId)}`, {
        method: 'DELETE',
        headers: {'X-Navi-HQ': '1'},
        body: '{}',
      });
      if (ticket !== epoch || person?.user_id !== id || !visible) return;
      if (revealedToken?.id === connectionId) revealedToken = null;
      el('agentConnectStatus').textContent = 'Disconnected.';
      busy = false;
      await load();
    } catch (error) {
      if (ticket === epoch && person?.user_id === id && visible) {
        el('agentConnectStatus').textContent = error.message;
        if (error.status === 401 || error.status === 403) failed(error);
      }
    } finally {
      if (ticket === epoch && person?.user_id === id) busy = false;
    }
  }

  el('agentConnectRefresh').addEventListener('click', () => { if (!busy) load(); });
  el('agentConnectOpenBoard').addEventListener('click', () => el('hqPreviewBoardNav').click());
  el('agentConnectForm').addEventListener('submit', connect);
  el('agentConnectForm').elements.primary.addEventListener('change', () => {
    if (!page) return;
    const session = el('agentConnectForm').elements.session_name;
    if (el('agentConnectForm').elements.primary.checked) session.value = page.required_session_name;
  });

  return {reset, configure, leave, load};
})();
