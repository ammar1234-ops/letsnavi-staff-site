/* Ammar-only People & teams role ACL preview.
 * Applies nav / update-strip / role Q&A as another closed seat. Signed-in identity stays owner. */
'use strict';
const NaviRolePreview = (() => {
  const el = id => document.getElementById(id);
  const node = (tag, value, cls) => {
    const n = document.createElement(tag);
    n.textContent = value;
    if (cls) n.className = cls;
    return n;
  };
  // Client fallback mirrors api staff.SEATS when the catalog route is offline.
  const FALLBACK = [
    {seat: 'owner', title: 'CEO', workspaces: ['board', 'development', 'marketing', 'data'], campaign: null},
    {seat: 'board_cfo', title: 'CFO & CLO', workspaces: ['board'], campaign: null},
    {seat: 'board_coo', title: 'COO', workspaces: ['board'], campaign: null},
    {seat: 'developer_1', title: 'Developer', workspaces: ['development'], campaign: null},
    {seat: 'developer_2', title: 'Developer', workspaces: ['development'], campaign: null},
    {seat: 'developer_3', title: 'CTO', workspaces: ['development'], campaign: null},
    {seat: 'data_engineer', title: 'Data Engineer', workspaces: ['data'], campaign: null},
    {seat: 'marketing_uh-adan', title: 'CMO & Operating Officer', workspaces: ['marketing'], campaign: 'uh-adan'},
    {seat: 'marketing_individual-hassan', title: 'Creative & Content Production Lead', workspaces: ['marketing'], campaign: null},
    {seat: 'marketing_uta-jophil', title: 'UTA Marketing · Content Production', workspaces: ['marketing'], campaign: 'uta-jophil'},
    {seat: 'marketing_uta-aaryan', title: 'UTA Marketing · Publishing & Campus Promotion', workspaces: ['marketing'], campaign: 'uta-aaryan'},
    {seat: 'marketing_uh-allan', title: 'UH Marketing · Editing & Captions', workspaces: ['marketing'], campaign: 'uh-allan'},
    {seat: 'marketing_individual-clint', title: 'Brand & Social Media Influencer · Strategy & growth', workspaces: ['marketing'], campaign: 'individual-clint'},
    {seat: 'marketing_individual-rishita', title: 'Creative & Scriptwriting Intern · Assistant to CMO', workspaces: ['marketing'], campaign: 'individual-rishita'},
    {seat: 'marketing_individual-chidum', title: 'Fraternity Relations · UH Marketing', workspaces: ['marketing'], campaign: 'individual-chidum'},
  ];

  let actor = null, enabled = false, catalog = FALLBACK, previewSeat = null, previewAcl = null, previewPerson = null;
  let busy = false, epoch = 0;

  function canPreview(person) {
    return person?.seat === 'owner' || NaviDashboardAcl.allowed(NaviDashboardAcl.defaults(person), 'role_acl_preview');
  }
  function active() { return Boolean(previewSeat && previewPerson && previewAcl); }
  function effectivePerson() { return active() ? previewPerson : actor; }
  function effectiveAcl(realAcl) { return active() ? previewAcl : realAcl; }

  function reset() {
    epoch++;
    actor = null; enabled = false; catalog = FALLBACK;
    previewSeat = null; previewAcl = null; previewPerson = null; busy = false;
    const panel = el('roleAclPreview');
    if (panel) { panel.hidden = true; panel.replaceChildren(); }
    const banner = el('rolePreviewBanner');
    if (banner) { banner.hidden = true; banner.replaceChildren(); }
    document.body.classList.remove('role-acl-previewing');
  }

  function configure(next) {
    if (actor?.user_id !== next?.user_id) reset();
    actor = next;
    enabled = canPreview(next);
    const panel = el('roleAclPreview');
    if (panel) panel.hidden = !enabled;
    if (!enabled) {
      clearPreview(false);
      return;
    }
    loadCatalog();
  }

  function synthetic(entry) {
    return {
      user_id: actor.user_id,
      seat: entry.seat,
      title: entry.title,
      workspaces: [...(entry.workspaces || [])],
      departments: [...(entry.workspaces || [])],
      campaign: entry.campaign || null,
      _role_preview: true,
    };
  }

  function fillSelect() {
    const select = el('rolePreviewSeat');
    if (!select) return;
    const current = select.value || previewSeat || '';
    select.replaceChildren();
    const blank = node('option', 'Choose a role to preview');
    blank.value = '';
    select.append(blank);
    for (const entry of catalog) {
      const opt = node('option', `${entry.title} · ${entry.seat}`);
      opt.value = entry.seat;
      select.append(opt);
    }
    if ([...select.options].some(o => o.value === current)) select.value = current;
  }

  function renderPanel() {
    const panel = el('roleAclPreview');
    if (!panel || !enabled) return;
    panel.hidden = false;
    if (!panel.dataset.ready) {
      panel.replaceChildren();
      panel.append(
        node('h3', 'Preview role ACL'),
        node('p', 'Ammar only. See nav, update strip and Ask-your-role as any closed seat. Signed-in identity stays yours — no write impersonation.', 'task-meta'),
      );
      const label = node('label', 'Role seat');
      label.className = 'role-preview-seat-label';
      const select = document.createElement('select');
      select.id = 'rolePreviewSeat';
      select.setAttribute('aria-label', 'Role seat to preview');
      label.append(select);
      panel.append(label);
      const actions = node('div', '', 'role-preview-actions');
      const start = node('button', 'Preview ACL as this role');
      start.type = 'button';
      start.id = 'rolePreviewStart';
      const stop = node('button', 'Exit preview');
      stop.type = 'button';
      stop.id = 'rolePreviewStop';
      stop.className = 'role-preview-stop';
      actions.append(start, stop);
      panel.append(actions);
      const status = node('p', '', 'role-preview-status');
      status.id = 'rolePreviewStatus';
      status.setAttribute('role', 'status');
      panel.append(status);
      const flags = node('div', '', 'role-preview-flags');
      flags.id = 'rolePreviewFlags';
      panel.append(flags);
      start.addEventListener('click', () => startPreview(el('rolePreviewSeat').value));
      stop.addEventListener('click', () => clearPreview(true));
      panel.dataset.ready = '1';
    }
    fillSelect();
    renderFlags();
    renderBanner();
    const stop = el('rolePreviewStop');
    if (stop) stop.disabled = !active();
    const status = el('rolePreviewStatus');
    if (status && !busy) {
      status.textContent = active()
        ? `Previewing ACL as ${previewPerson.title} (${previewSeat}). Money APIs still use your owner seat.`
        : 'Pick a seat, then Preview. Directory Edit stays owner-scoped.';
    }
  }

  function renderFlags() {
    const root = el('rolePreviewFlags');
    if (!root) return;
    root.replaceChildren();
    const acl = previewAcl || (actor ? NaviDashboardAcl.defaults(actor) : null);
    if (!acl) return;
    root.append(node('p', `${acl.title || 'Role'} · money: ${acl.money_scope} · ${acl.role_agent_session || ''}`, 'task-meta'));
    const list = node('ul', '', 'role-preview-flag-list');
    const flags = acl.flags || {};
    const keys = Object.keys(flags).sort();
    for (const key of keys) {
      const on = flags[key] === true;
      list.append(node('li', `${on ? 'ON' : 'off'} · ${key}`, on ? 'role-flag-on' : 'role-flag-off'));
    }
    root.append(list);
  }

  function renderBanner() {
    const banner = el('rolePreviewBanner');
    if (!banner) return;
    if (!active()) {
      banner.hidden = true;
      banner.replaceChildren();
      document.body.classList.remove('role-acl-previewing');
      return;
    }
    document.body.classList.add('role-acl-previewing');
    banner.hidden = false;
    banner.replaceChildren();
    banner.append(
      node('strong', `ACL preview · ${previewPerson.title}`),
      node('span', `Seat ${previewSeat}. Nav and strip match this role. Identity stays Ammar (owner).`, 'task-meta'),
    );
    const exit = node('button', 'Exit preview');
    exit.type = 'button';
    exit.addEventListener('click', () => clearPreview(true));
    banner.append(exit);
  }

  async function loadCatalog() {
    if (!enabled || !actor) return;
    const ticket = epoch;
    try {
      const remote = await request('/api/staff/hq/role-preview/catalog');
      if (ticket !== epoch) return;
      if (Array.isArray(remote?.items) && remote.items.length) catalog = remote.items;
    } catch (_) {
      // Keep FALLBACK when HQ route is not cut over yet.
    }
    if (ticket === epoch) renderPanel();
  }

  async function startPreview(seat) {
    if (!enabled || !actor || !seat || busy) return;
    busy = true;
    const ticket = epoch;
    const status = el('rolePreviewStatus');
    if (status) status.textContent = 'Loading role ACL…';
    try {
      let payload = null;
      try {
        payload = await request(`/api/staff/hq/role-preview/acl?seat=${encodeURIComponent(seat)}`);
      } catch (error) {
        if (error.status === 403 || error.status === 401) throw error;
        // Client defaults when preview route is offline.
        const entry = catalog.find(row => row.seat === seat) || FALLBACK.find(row => row.seat === seat);
        if (!entry) throw error;
        const person = synthetic(entry);
        payload = {
          preview_of_seat: seat,
          preview_of_title: entry.title,
          actor_seat: actor.seat,
          acl: NaviDashboardAcl.defaults(person),
          note: 'Client ACL defaults (HQ role-preview route not enabled yet).',
        };
      }
      if (ticket !== epoch) return;
      const entry = catalog.find(row => row.seat === seat) || {
        seat,
        title: payload.preview_of_title || seat,
        workspaces: payload.acl?.workspaces || [],
        campaign: null,
      };
      previewSeat = seat;
      previewPerson = synthetic(entry);
      previewAcl = NaviDashboardAcl.merge(previewPerson, payload.acl);
      if (typeof NaviHQ !== 'undefined' && NaviHQ.applyRolePreview) NaviHQ.applyRolePreview(previewPerson, previewAcl);
      renderPanel();
    } catch (error) {
      if (ticket === epoch) {
        if (status) status.textContent = error.message;
        if (error.status === 401 || error.status === 403) failed(error);
      }
    } finally {
      if (ticket === epoch) busy = false;
    }
  }

  function clearPreview(notify) {
    const was = active();
    previewSeat = null;
    previewAcl = null;
    previewPerson = null;
    renderBanner();
    if (notify && was && typeof NaviHQ !== 'undefined' && NaviHQ.clearRolePreview) NaviHQ.clearRolePreview();
    if (enabled) renderPanel();
  }

  function previewDirectorySeat(seat) {
    if (!enabled || !seat) return;
    const select = el('rolePreviewSeat');
    if (select) {
      if (![...select.options].some(o => o.value === seat)) fillSelect();
      select.value = seat;
    }
    startPreview(seat);
  }

  return {
    reset, configure, renderPanel, canPreview, active, effectivePerson, effectiveAcl,
    startPreview, clearPreview, previewDirectorySeat, getPreviewSeat: () => previewSeat,
  };
})();
