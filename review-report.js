/* CTO Review report: read-only Review/Security agent vitals for Ammar + CTO.
 * Mirrors CFO Budgeter report pattern. Only Ammar runs HQ workers. */
'use strict';
const NaviReviewReport = (() => {
  const el = id => document.getElementById(id);
  const node = (tag, value, className) => {
    const n = document.createElement(tag);
    n.textContent = value;
    if (className) n.className = className;
    return n;
  };
  let person = null, epoch = 0, sequence = 0, enabled = false, visible = false, loading = false;

  function allowed(next) {
    return next && (next.seat === 'owner' || next.seat === 'developer_3');
  }
  function reset() {
    epoch++; sequence++; person = null; enabled = false; visible = false; loading = false;
    el('hqReviewReport').hidden = true;
    el('hqReviewReportNav').hidden = true;
    for (const id of ['reviewReportStatus', 'reviewReportCoverage', 'reviewReportHeadline',
      'reviewReportAgents', 'reviewReportContract']) el(id).replaceChildren();
    el('reviewReportContract').hidden = true;
    el('reviewReportRefresh').disabled = false;
  }
  function configure(next) {
    if (person && (person.user_id !== next.user_id || person.seat !== next.seat)) reset();
    person = next;
    enabled = allowed(next);
    el('hqReviewReportNav').hidden = !enabled;
    if (!enabled) {
      el('hqReviewReport').hidden = true;
      visible = false;
    }
  }
  function leave() { visible = false; sequence++; }
  function valid(ticket, id, seq) {
    return ticket === epoch && person?.user_id === id && seq === sequence && visible && enabled;
  }
  function figure(label, value) {
    const row = node('div', '', 'metric');
    row.append(node('strong', value), node('span', label));
    return row;
  }
  function showContract(detail) {
    const box = el('reviewReportContract');
    box.hidden = false;
    box.replaceChildren(
      node('h3', 'Live Review wiring needed'),
      node('p', detail || 'HQ Engineering Review report is not connected on this backend yet. No invented agent status is shown.'),
      node('p', 'CTO access is report-only (like CFO Budgeter). Only Ammar runs HQ workers.'),
    );
  }
  function draw(view) {
    el('reviewReportContract').hidden = true;
    el('reviewReportCoverage').textContent = view.coverage || '';
    const head = el('reviewReportHeadline');
    head.replaceChildren();
    const metrics = node('div', '', 'metrics');
    metrics.append(
      figure('Audience', view.access?.audience === 'cto' ? 'CTO report' : 'Ammar'),
      figure('Review agents', String((view.agents || []).length)),
      figure('Open reviews', String(view.open_reviews ?? '—')),
      figure('HQ workers', view.hq_workers_note || 'Ammar only'),
    );
    head.append(metrics);
    const agents = el('reviewReportAgents');
    agents.replaceChildren();
    if (!(view.agents || []).length) {
      agents.append(node('p', 'No Review agent rows in this report yet.', 'empty-state'));
      return;
    }
    for (const row of view.agents) {
      const card = node('article', '', 'task-card');
      card.append(
        node('h3', row.title || row.agent),
        node('p', `${row.agent} · ${row.role || 'Review agent'}`, 'task-meta'),
        node('p', row.state || 'Status not reported', 'task-meta'),
      );
      agents.append(card);
    }
  }
  async function load() {
    if (!person || !enabled || loading) return;
    visible = true;
    loading = true;
    const ticket = epoch, id = person.user_id, seq = ++sequence;
    el('reviewReportRefresh').disabled = true;
    el('reviewReportStatus').textContent = 'Loading Review report…';
    try {
      const view = await request('/api/staff/hq/engineering/review/cto-vitals');
      if (!valid(ticket, id, seq)) return;
      draw(view);
      el('reviewReportStatus').textContent = 'Review report updated.';
    } catch (error) {
      if (!valid(ticket, id, seq)) return;
      for (const idName of ['reviewReportHeadline', 'reviewReportAgents']) el(idName).replaceChildren();
      el('reviewReportCoverage').replaceChildren();
      if (error.status === 401 || error.status === 403) {
        el('reviewReportStatus').textContent = error.message;
        failed(error);
        return;
      }
      el('reviewReportStatus').textContent = error.status === 503 || error.status === 404
        ? 'Live Review report is not connected on this backend yet.'
        : error.message;
      showContract(error.status === 503 || error.status === 404
        ? 'HQ Engineering Review report route is missing or not enabled.'
        : 'The Review report request failed. No placeholder agent status is shown.');
    } finally {
      if (valid(ticket, id, seq) || (ticket === epoch && person?.user_id === id && seq === sequence)) {
        loading = false;
        el('reviewReportRefresh').disabled = false;
      }
    }
  }
  el('reviewReportRefresh').addEventListener('click', () => { if (!loading) load(); });
  return {reset, configure, leave, load, allowed};
})();
