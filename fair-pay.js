/* Fair-pay video attribution stubs — tours/signups/credits, Adan schedule,
 * Hassan cut-on-4, Jophil solo viral, Adan+Sameer review, Sameer→board,
 * companion daily/weekly. No invented rows or dollars. */
'use strict';
const NaviFairPay = (() => {
  const el = id => document.getElementById(id);
  const node = (tag, value, className) => {
    const n = document.createElement(tag);
    n.textContent = value;
    if (className) n.className = className;
    return n;
  };
  let person = null, acl = null, epoch = 0, sequence = 0, enabled = false, visible = false;

  function ownFlag(nextAcl) {
    return Boolean(nextAcl?.flags?.fair_pay_own || nextAcl?.flags?.fair_pay_schedule
      || nextAcl?.flags?.fair_pay_production_lead || nextAcl?.flags?.fair_pay_review
      || nextAcl?.flags?.fair_pay_objectives || nextAcl?.flags?.fair_pay_board_rollup
      || nextAcl?.flags?.fair_pay_assign_split || nextAcl?.flags?.fair_pay_jophil_solo);
  }
  function allowed(next, nextAcl) {
    if (!next) return false;
    if (nextAcl) return ownFlag(nextAcl);
    return Boolean(typeof NaviDashboardAcl !== 'undefined' && ownFlag(NaviDashboardAcl.defaults(next)));
  }
  function reset() {
    epoch++; sequence++; person = null; acl = null; enabled = false; visible = false;
    el('hqFairPay').hidden = true;
    el('hqFairPayNav').hidden = true;
    for (const id of ['fairPayStatus', 'fairPayCoverage', 'fairPayHeadline', 'fairPayPanels', 'fairPayContract']) {
      el(id)?.replaceChildren();
    }
    if (el('fairPayContract')) el('fairPayContract').hidden = true;
  }
  function configure(next, nextAcl) {
    if (person && (person.user_id !== next.user_id || person.seat !== next.seat)) reset();
    person = next;
    acl = nextAcl || (typeof NaviDashboardAcl !== 'undefined' ? NaviDashboardAcl.defaults(next) : null);
    enabled = allowed(next, acl);
    el('hqFairPayNav').hidden = !enabled;
    if (!enabled) {
      el('hqFairPay').hidden = true;
      visible = false;
    }
  }
  function leave() { visible = false; sequence++; }
  function valid(ticket, id, seq) {
    return ticket === epoch && person?.user_id === id && seq === sequence && visible && enabled;
  }
  function empty(target, message) {
    target.replaceChildren(node('p', message, 'empty-state'));
  }
  function panel(title, body) {
    const article = document.createElement('article');
    article.className = 'task-card fair-pay-panel';
    article.append(node('h3', title), node('p', body, 'task-meta'));
    return article;
  }
  function showContract(view) {
    const box = el('fairPayContract');
    box.hidden = false;
    box.replaceChildren(
      node('h3', 'Fair-pay wiring needed'),
      node('p', 'Tours, signups, and video credits are not invented here. UI + ACL stubs are ready; live registers land after Ammar yes.'),
      node('p', 'Locked schedule contract:', 'task-meta'),
    );
    const schedule = view?.schedule || {};
    const list = document.createElement('ul');
    for (const line of [
      `Adan cycle: ${schedule.week_days || 7}-day · ${schedule.target_posts || 21} posts`,
      `Platforms: ${(schedule.platforms || ['reel', 'tiktok', 'youtube']).join(' / ')}`,
      `Max ${schedule.max_copies_per_creative || 2} copies → ~${schedule.target_creatives || 10} creatives`,
      `Hassan production cut on ${schedule.hassan_cut_creatives_per_cycle || 4} creatives / cycle`,
      'Jophil full solo viral = 100% credit when sole creator',
      'Submit → Adan + Sameer review → assign; Sameer objectives → Adan split; Sameer → board',
      'GET /api/staff/hq/fair-pay and /companion through HQ after cutover',
      'fair_pay_payouts_company stays off until Ammar sets rates',
    ]) list.append(node('li', line));
    box.append(list);
  }
  function draw(view) {
    const flags = view.flags || acl?.flags || {};
    const head = el('fairPayHeadline');
    head.replaceChildren();
    const bits = [
      ['Own logs', flags.fair_pay_own],
      ['Adan schedule', flags.fair_pay_schedule],
      ['Hassan cut / production', flags.fair_pay_production_lead],
      ['Jophil solo', flags.fair_pay_jophil_solo],
      ['Review queue', flags.fair_pay_review],
      ['Objectives', flags.fair_pay_objectives],
      ['Assign / split', flags.fair_pay_assign_split],
      ['Board rollup', flags.fair_pay_board_rollup],
    ];
    for (const [label, on] of bits) {
      if (!on) continue;
      const box = document.createElement('div');
      box.className = 'vitals-figure';
      box.append(node('dt', label), node('dd', 'Stub · empty'));
      head.append(box);
    }
    el('fairPayCoverage').textContent = [
      view.source,
      view.read_at ? `Read ${new Date(view.read_at).toLocaleString('en-US', {timeZone: 'America/Chicago'})} CT` : null,
      view.coverage,
      view.basis,
    ].filter(Boolean).join(' · ');

    const panels = el('fairPayPanels');
    panels.replaceChildren();
    if (flags.fair_pay_own) {
      panels.append(
        panel('Tours', view.tours?.length ? `${view.tours.length} logged` : 'No tour logs yet.'),
        panel('Signups', view.signups?.length ? `${view.signups.length} logged` : 'No signup logs yet.'),
        panel('Video credits', view.video_credits?.length ? `${view.video_credits.length} credited` : 'No production credits yet.'),
      );
      for (const row of view.companion || []) {
        panels.append(panel(
          `Agent companion · ${row.grain}`,
          row.text || row.note || 'Summary unavailable.',
        ));
      }
    }
    if (flags.fair_pay_schedule) {
      const s = view.schedule || {};
      panels.append(panel(
        'Adan schedule',
        `${s.week_days || 7}-day · ${s.target_posts || 21} posts · ${(s.platforms || []).join('/')} · max ${s.max_copies_per_creative || 2} copies → ~${s.target_creatives || 10} creatives. No slots invented.`,
      ));
    }
    if (flags.fair_pay_production_lead) {
      panels.append(panel('Hassan cut on 4', view.hassan_cut_ledger?.length ? `${view.hassan_cut_ledger.length} cut rows` : 'Cut ledger empty for this cycle.'));
    }
    if (flags.fair_pay_jophil_solo) {
      panels.append(panel('Jophil solo viral', view.jophil_solo_flags?.length ? `${view.jophil_solo_flags.length} solo flags` : 'No solo-viral flags yet.'));
    }
    if (flags.fair_pay_review) {
      panels.append(panel('Review queue', view.review_queue?.length ? `${view.review_queue.length} awaiting Adan+Sameer` : 'Nothing queued for Adan+Sameer review.'));
    }
    if (flags.fair_pay_objectives || flags.fair_pay_assign_split) {
      panels.append(panel('Sameer objectives → Adan split', view.objectives?.length ? `${view.objectives.length} objectives` : 'No Sameer objectives posted yet.'));
    }
    if (flags.fair_pay_board_rollup) {
      panels.append(panel('Sameer → board', view.board_rollups?.length ? `${view.board_rollups.length} rollups` : 'No board rollup yet.'));
    }
    if (!panels.childElementCount) empty(panels, 'No fair-pay panels for this seat.');
    showContract(view);
  }
  async function load() {
    if (!person || !enabled) return;
    visible = true;
    const ticket = epoch, id = person.user_id, seq = ++sequence;
    el('hqFairPay').hidden = false;
    el('fairPayStatus').textContent = 'Loading fair-pay contract…';
    el('fairPayHeadline').replaceChildren();
    el('fairPayPanels').replaceChildren();
    try {
      const view = await request('/api/staff/hq/fair-pay');
      if (!valid(ticket, id, seq)) return;
      draw(view);
      el('fairPayStatus').textContent = 'Fair-pay stub ready — empty until live registers exist.';
    } catch (error) {
      if (!valid(ticket, id, seq)) return;
      if (error.status === 401 || error.status === 403) { failed(error); return; }
      draw({
        flags: acl?.flags || {},
        schedule: {week_days: 7, target_posts: 21, platforms: ['reel', 'tiktok', 'youtube'], max_copies_per_creative: 2, target_creatives: 10, hassan_cut_creatives_per_cycle: 4},
        companion: [],
        coverage: 'Local ACL defaults — HQ fair-pay route not enabled yet.',
        basis: 'Client stub only.',
        source: 'client_stub',
        read_at: new Date().toISOString(),
      });
      el('fairPayStatus').textContent = 'HQ fair-pay route unavailable. Showing local ACL stub — no placeholder counts.';
    }
  }
  el('fairPayRefresh')?.addEventListener('click', load);
  return {configure, reset, leave, load, allowed};
})();
