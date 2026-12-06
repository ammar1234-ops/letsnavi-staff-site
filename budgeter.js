/* CFO Budgeter vitals: company spend for Ammar (owner) + Shivam (board_cfo) only.
 * Build-30 HUD. When the live register is down, schema stubs only — never invent dollars. */
'use strict';
const NaviBudgeter = (() => {
  const el = id => document.getElementById(id);
  const node = (tag, value, className) => {
    const n = document.createElement(tag);
    n.textContent = value;
    if (className) n.className = className;
    return n;
  };
  const LABELS = {admin: 'Admin', review: 'Review', brain: 'Brain', app: 'App', money: 'Money', unknown: 'Unassigned'};
  const CONTRACT = [
    'NAVI_HQ_ENGINEERING_ENABLED=1 on the HQ API that holds the Money register',
    'AMMAR_HQ_DATABASE_URL (navi_billing_* + agent runs)',
    'NAVI_HQ_ENGINEERING_WORKER_TOKEN',
    'NAVI_OWNER_USER_ID and NAVI_OWNER_EMAIL (Ammar owner identity)',
    'GET /api/staff/hq/engineering/billing/cfo-vitals served from that HQ API (path rewrite/cutover — not a Vercel Git re-point from this PR)',
    'board_cfo seat on Shivam; owner seat remains Ammar',
  ];

  let person = null, epoch = 0, sequence = 0, enabled = false, visible = false, loading = false;

  function emptySchema(reason) {
    return {
      mode: 'stub',
      source: 'stub',
      feed: 'waiting',
      month: null,
      read_at: null,
      days_elapsed: null,
      days_in_month: null,
      access: {seat: person?.seat || null, audience: person?.seat === 'board_cfo' ? 'cfo' : 'owner'},
      source_label: 'Budgeter money register · stub (live API unavailable)',
      headline: {
        billed: {},
        credited: {},
        usage_usd: null,
        jobs_this_month: null,
        jobs_without_cost: null,
        committed_subscriptions: {},
        remaining_credits: {},
        projected_month_end_usd: null,
        budget_usd: null,
        budget_remaining_usd: null,
      },
      by_vendor: [],
      by_category: [],
      by_line: [],
      cost_per_accepted_change: [],
      basis: null,
      coverage: reason
        || 'No live Budgeter register yet. Schema stubs only — spend figures are not invented.',
      contract: CONTRACT,
    };
  }

  function allowed(next) {
    if (!next) return false;
    if (typeof NaviDashboardAcl !== 'undefined') {
      const acl = NaviDashboardAcl.defaults(next);
      if (NaviDashboardAcl.allowed(acl, 'budgeter_full_financials')) return true;
    }
    return next.seat === 'owner' || next.seat === 'board_cfo';
  }

  function reset() {
    epoch++; sequence++; person = null; enabled = false; visible = false; loading = false;
    el('hqBudgeter').hidden = true;
    el('hqBudgeterNav').hidden = true;
    for (const id of ['budgeterStatus', 'budgeterCoverage', 'budgeterHeadline', 'budgeterVendors',
      'budgeterCategories', 'budgeterLines', 'budgeterAccepted', 'budgeterContract']) {
      el(id)?.replaceChildren();
    }
    if (el('budgeterContract')) el('budgeterContract').hidden = true;
    if (el('budgeterRefresh')) el('budgeterRefresh').disabled = false;
    if (el('budgeterStubBadge')) el('budgeterStubBadge').hidden = true;
  }

  function configure(next) {
    if (person && (person.user_id !== next.user_id || person.seat !== next.seat)) reset();
    person = next;
    enabled = allowed(next);
    el('hqBudgeterNav').hidden = !enabled;
    if (!enabled) {
      el('hqBudgeter').hidden = true;
      visible = false;
    }
  }

  function leave() { visible = false; sequence++; }
  function valid(ticket, id, seq) {
    return ticket === epoch && person?.user_id === id && seq === sequence && visible && enabled;
  }

  function money(value, currency = 'USD') {
    if (value == null || value === '') return 'Waiting';
    const amount = Number(value);
    if (!Number.isFinite(amount)) return 'Waiting';
    return amount.toLocaleString(undefined, {style: 'currency', currency, maximumFractionDigits: amount < 1 ? 4 : 2});
  }

  function amounts(map) {
    const rows = Object.entries(map || {});
    return rows.length ? rows.map(([currency, value]) => money(value, currency)).join(' + ') : 'None recorded';
  }

  function figure(label, value, tone) {
    const box = document.createElement('div');
    box.className = tone ? `vitals-figure budgeter-figure budgeter-figure-${tone}` : 'vitals-figure budgeter-figure';
    box.append(node('dt', label), node('dd', value));
    return box;
  }

  function empty(target, message) {
    target.replaceChildren(node('p', message, 'empty-state'));
  }

  function showContract(view) {
    const box = el('budgeterContract');
    box.hidden = false;
    box.replaceChildren(
      node('h3', 'Live Budgeter wiring'),
      node('p', view.coverage || 'Spend vitals are not invented here. Schema stubs only until Claude PC wires the register.'),
      node('p', 'Env / route contract for HQ engineering billing:', 'task-meta'),
    );
    const list = document.createElement('ul');
    for (const line of view.contract || CONTRACT) list.append(node('li', line));
    box.append(list);
  }

  function isStub(view) {
    return view.mode === 'stub' || view.source === 'stub' || view.feed === 'waiting' || !view.read_at;
  }

  function draw(view) {
    const stub = isStub(view);
    if (el('budgeterStubBadge')) el('budgeterStubBadge').hidden = !stub;

    const head = view.headline || {};
    const headline = el('budgeterHeadline');
    headline.replaceChildren(
      figure('Billed this month', amounts(head.billed), stub ? 'stub' : 'hot'),
      figure('Agent usage', head.usage_usd == null
        ? 'Waiting'
        : `${money(head.usage_usd)}${head.jobs_without_cost ? ` · ${head.jobs_without_cost} job${head.jobs_without_cost === 1 ? '' : 's'} without cost` : ''}`,
      stub ? 'stub' : 'ok'),
      figure('Committed subscriptions', amounts(head.committed_subscriptions), stub ? 'stub' : 'ok'),
      figure('Credits left', amounts(head.remaining_credits), 'muted'),
      figure('Projected month-end', money(head.projected_month_end_usd), stub ? 'stub' : 'hot'),
      figure('Budget remaining', head.budget_usd == null ? (stub ? 'Waiting' : 'No budget set') : money(head.budget_remaining_usd), stub ? 'stub' : 'ok'),
    );

    el('budgeterCoverage').textContent = [
      view.source_label || view.source,
      view.month ? `Month ${view.month}` : (stub ? 'Month waiting' : null),
      view.read_at ? `Read ${new Date(view.read_at).toLocaleString('en-US', {timeZone: 'America/Chicago'})} Chicago` : 'No snapshot yet',
      view.access?.audience === 'cfo' ? 'CFO read-only' : 'Owner access',
      view.days_elapsed != null && view.days_in_month != null
        ? `Day ${view.days_elapsed} / ${view.days_in_month}`
        : null,
      view.coverage,
      view.basis,
    ].filter(Boolean).join(' · ');

    const vendors = el('budgeterVendors');
    vendors.replaceChildren();
    if (!(view.by_vendor || []).length) {
      empty(vendors, stub
        ? 'Vendor accounts wait on the live Budgeter register — nothing invented.'
        : 'No vendor accounts in the Budgeter register yet.');
    }
    for (const row of view.by_vendor || []) {
      const card = document.createElement('article');
      card.className = 'engineering-vital-card budgeter-card';
      card.append(
        node('h3', `${row.company || 'Vendor'} · ${row.account_label || 'Account'}`),
        node('p', row.verified ? 'Verified account' : 'Not verified', row.verified ? 'register-verified' : 'register-unverified'),
      );
      const facts = document.createElement('dl');
      facts.className = 'vital-figures review-facts';
      for (const [label, value] of [
        ['Usage this month', money(row.usage_this_month_usd, row.currency || 'USD')],
        ['Subscription', row.subscription_amount == null ? 'Unknown' : `${row.subscription_amount} ${row.currency || 'USD'}`],
        ['Credit left', row.credit_balance == null ? 'Unknown' : `${row.credit_balance} ${row.currency || 'USD'}`],
        ['Attributed seats', (row.attributed_seats || []).join(', ') || 'None'],
      ]) facts.append(node('dt', label), node('dd', value));
      card.append(facts);
      vendors.append(card);
    }

    const categories = el('budgeterCategories');
    categories.replaceChildren();
    if (!(view.by_category || []).length) {
      empty(categories, stub
        ? 'Category spend waits on live agent usage — nothing invented.'
        : 'No agent spend lines this month yet.');
    }
    for (const row of view.by_category || []) {
      const card = document.createElement('article');
      card.className = 'engineering-vital-card budgeter-card';
      card.append(
        node('h3', LABELS[row.category] || row.category),
        node('p', `${money(row.spend_usd)} · ${row.jobs} job${row.jobs === 1 ? '' : 's'} · ${row.lines} line${row.lines === 1 ? '' : 's'}`),
      );
      categories.append(card);
    }

    const lines = el('budgeterLines');
    lines.replaceChildren();
    if (!(view.by_line || []).length) {
      empty(lines, stub
        ? 'Seat lines wait on the live register — nothing invented.'
        : 'No seat spend recorded this month.');
    }
    for (const row of view.by_line || []) {
      const card = document.createElement('article');
      card.className = 'engineering-vital-card budgeter-card';
      card.append(
        node('h3', row.title || row.agent || 'Seat'),
        node('p', `${LABELS[row.department] || row.department || '—'} · ${money(row.spend_usd)} · ${row.jobs || 0} job${(row.jobs || 0) === 1 ? '' : 's'}`),
      );
      if ((row.basis || []).length) card.append(node('p', `Cost from: ${row.basis.join(', ')}`, 'task-meta'));
      lines.append(card);
    }

    const accepted = el('budgeterAccepted');
    if (accepted) {
      accepted.replaceChildren();
      const rows = view.cost_per_accepted_change || [];
      if (!rows.length) {
        empty(accepted, stub
          ? 'Cost per accepted change waits on live agent spend — nothing invented.'
          : 'No cost-per-accepted-change windows yet.');
      } else {
        for (const row of rows) {
          const card = document.createElement('article');
          card.className = 'engineering-vital-card budgeter-card';
          const per = row.cost_per_accepted_change_usd == null
            ? 'Unknown (no accepted changes)'
            : money(row.cost_per_accepted_change_usd);
          card.append(
            node('h3', `Last ${row.days} days`),
            node('p', `Spend ${money(row.agent_spend_usd)} · ${row.accepted_changes ?? 0} accepted · ${row.jobs ?? 0} jobs`),
            node('p', `Cost / accepted: ${per}`, 'task-meta'),
          );
          accepted.append(card);
        }
      }
    }

    if (stub) showContract(view);
    else {
      el('budgeterContract').hidden = true;
      el('budgeterContract').replaceChildren();
    }
  }

  async function load() {
    if (!person || !enabled || loading) return;
    visible = true;
    loading = true;
    const ticket = epoch, id = person.user_id, seq = ++sequence;
    el('budgeterRefresh').disabled = true;
    el('budgeterStatus').textContent = 'Loading Budgeter spend vitals…';
    try {
      let view;
      try {
        view = await request('/api/staff/hq/engineering/billing/cfo-vitals');
      } catch (error) {
        if (error.status === 401 || error.status === 403) throw error;
        // Live register missing / 503 / 404 / network: schema stubs only.
        view = emptySchema(
          error.status === 503 || error.status === 404
            ? 'HQ Engineering billing is disabled, missing, or still served by a backend without this route. Schema stubs only — no placeholder spend.'
            : `Budgeter vitals request failed (${error.message || 'unavailable'}). Schema stubs only — no placeholder spend.`,
        );
      }
      if (!valid(ticket, id, seq)) return;
      if (!view || typeof view !== 'object') view = emptySchema();
      if (view.mode !== 'stub' && !view.source) view.source = 'Budgeter money register';
      draw(view);
      el('budgeterStatus').textContent = isStub(view)
        ? 'Budgeter ready — waiting for the live Money register.'
        : 'Budgeter vitals updated.';
    } catch (error) {
      if (!valid(ticket, id, seq)) return;
      if (error.status === 401 || error.status === 403) {
        for (const idName of ['budgeterHeadline', 'budgeterVendors', 'budgeterCategories', 'budgeterLines', 'budgeterAccepted']) {
          el(idName)?.replaceChildren();
        }
        el('budgeterCoverage').replaceChildren();
        el('budgeterContract').hidden = true;
        if (el('budgeterStubBadge')) el('budgeterStubBadge').hidden = true;
        el('budgeterStatus').textContent = error.message;
        failed(error);
        return;
      }
      draw(emptySchema(error.message));
      el('budgeterStatus').textContent = error.message || 'Budgeter could not load.';
    } finally {
      if (valid(ticket, id, seq) || (ticket === epoch && person?.user_id === id && seq === sequence)) {
        loading = false;
        el('budgeterRefresh').disabled = false;
      }
    }
  }

  el('budgeterRefresh').addEventListener('click', () => { if (!loading) load(); });
  return {reset, configure, leave, load, allowed, emptySchema};
})();
