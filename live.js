/* Ops Live board: merges, open PRs, room OPEN/DOING/DONE, worker runs,
   Phase 0, Mission 66, build 30 checklist. Snapshot/stub until HQ feed exists. */
'use strict';
const NaviLive = (() => {
  const el = id => document.getElementById(id);
  const node = (tag, value, className) => {
    const n = document.createElement(tag);
    n.textContent = value;
    if (className) n.className = className;
    return n;
  };
  const ROOMS = ['brain', 'data', 'app', 'design', 'review', 'money', 'ops', 'marketing'];
  const ROOM_LABEL = {
    brain: 'Brain', data: 'Data', app: 'App', design: 'Design',
    review: 'Review', money: 'Money', ops: 'Staff & Ops', marketing: 'Marketing',
  };
  const PHASE0 = [
    {id: 'signals', label: 'Signals contract (answer_served / action_*)'},
    {id: 'schema', label: 'Place-card + actions schema (5 examples)'},
    {id: 'booking', label: 'Booking / phone / website link coverage'},
    {id: 'pack-a', label: 'Pack A scoreboard baseline'},
    {id: 'requests-63', label: 'REQUESTS #63 Intelligence Phase 0'},
  ];
  const BUILD30 = [
    {id: 'atlas-0-3', label: 'Atlas port slices 0–3 behind atlas_map'},
    {id: 'tokens-v2', label: 'Tokens v2 + contrast fixes + state chips'},
    {id: 'action-row', label: 'Action row (Reserve / Call / Website / Tickets)'},
    {id: 'signin-trial', label: 'Sign-in + trial sheet (Apple / Restore)'},
    {id: 'tap-matrix', label: 'Tap matrix passes at 390 px'},
    {id: 'no-coming-soon', label: 'No “coming soon” dead ends'},
    {id: 'deletion', label: 'Account deletion reachable'},
    {id: 'consent', label: 'AI consent + privacy updates'},
  ];

  let person = null, epoch = 0, sequence = 0, enabled = false, visible = false, loading = false, timer = null;

  function emptySchema() {
    return {
      schema: 'navi.staff.live.v1',
      source: 'stub',
      feed: 'waiting',
      read_at: null,
      coverage: 'No live feed yet. Schema stubs only — nothing invented.',
      merges: [],
      open_prs: [],
      rooms: Object.fromEntries(ROOMS.map(key => [key, {open: [], doing: [], done: []}])),
      worker_runs: [],
      phase0: PHASE0.map(item => ({...item, state: 'open', note: 'Waiting on live feed'})),
      mission66: {
        places_target: 1000000,
        places_counted: null,
        places_searchable: null,
        gap_to_1m_searchable: null,
        website_pct: null,
        phone_pct: null,
        promote_candidates: null,
        as_of: null,
        db_label: null,
        note: 'Counters wait on HQ feed / PC Phase 0 paste — nothing invented',
      },
      build30: BUILD30.map(item => ({...item, state: 'open', note: 'Waiting on live feed'})),
      contract: [
        'GET /api/staff/hq/live (or deploy-loop snapshot JSON) with schema navi.staff.live.v1',
        'POST /api/staff/hq/live publishes Phase 0 / Mission 66 snapshot (staff write); secrets stripped',
        'mission66 counters stay null until a real inventory paste — never invent places_counted',
        'Rooms keyed brain/data/app/design/review/money/ops/marketing with open/doing/done arrays',
        'merges[]: {sha, at, summary, url?}; open_prs[]: {repo, number, title, url, updated_at?}',
        'worker_runs[]: {id, agent, state, title, at}; phase0[] / build30[]: {id, label, state, note?}',
        'mission66: {places_target, places_counted, places_searchable, gap_to_1m_searchable, website_pct, phone_pct, promote_candidates, as_of, db_label, note?}',
      ],
    };
  }

  function reset() {
    epoch++; sequence++; person = null; enabled = false; visible = false; loading = false;
    clearInterval(timer); timer = null;
    el('hqLive').hidden = true;
    el('hqLiveNav').hidden = true;
    for (const id of ['liveStatus', 'liveCoverage', 'liveMerges', 'livePrs', 'liveRooms',
      'liveWorkers', 'livePhase0', 'liveMission66', 'liveBuild30', 'liveContract']) {
      el(id)?.replaceChildren();
    }
    if (el('liveContract')) el('liveContract').hidden = true;
    if (el('liveRefresh')) el('liveRefresh').disabled = false;
  }

  function configure(next, available) {
    if (person && (person.user_id !== next.user_id || person.seat !== next.seat)) reset();
    person = next;
    enabled = Boolean(available);
    el('hqLiveNav').hidden = !enabled;
    if (!enabled) {
      el('hqLive').hidden = true;
      visible = false;
      clearInterval(timer); timer = null;
    }
  }

  function leave() {
    visible = false;
    sequence++;
    clearInterval(timer); timer = null;
  }

  function valid(ticket, id, seq) {
    return ticket === epoch && person?.user_id === id && seq === sequence && visible && enabled;
  }

  function statusChip(state) {
    const key = String(state || 'waiting').toLowerCase();
    const label = key === 'doing' ? 'DOING' : key === 'done' ? 'DONE' : key === 'open' ? 'OPEN' : 'WAITING';
    const tone = key === 'doing' ? 'doing' : key === 'done' ? 'done' : key === 'open' ? 'open' : 'stub';
    return node('span', label, `live-status live-status-${tone}`);
  }

  function listOrEmpty(target, rows, emptyMessage, renderRow) {
    target.replaceChildren();
    if (!rows?.length) {
      target.append(node('p', emptyMessage, 'empty-state'));
      return;
    }
    const list = document.createElement('ul');
    list.className = 'live-board-list';
    for (const row of rows) list.append(renderRow(row));
    target.append(list);
  }

  function showContract(view) {
    const box = el('liveContract');
    box.hidden = false;
    box.replaceChildren(
      node('h3', 'Live feed wiring'),
      node('p', view.coverage || 'Schema stubs only until the deploy loop or HQ API posts a snapshot.'),
    );
    const list = document.createElement('ul');
    for (const line of view.contract || emptySchema().contract) list.append(node('li', line));
    box.append(list);
  }

  function drawRooms(rooms) {
    const root = el('liveRooms');
    root.replaceChildren();
    for (const key of ROOMS) {
      const room = rooms?.[key] || {open: [], doing: [], done: []};
      const block = document.createElement('section');
      block.className = 'live-room-block';
      block.dataset.room = key;
      block.append(node('h4', ROOM_LABEL[key] || key));
      const cols = document.createElement('div');
      cols.className = 'live-room-cols';
      for (const [bucket, label, tone] of [
        ['open', 'OPEN', 'open'],
        ['doing', 'DOING', 'doing'],
        ['done', 'DONE', 'done'],
      ]) {
        const col = document.createElement('div');
        col.className = 'live-room-col';
        col.append(node('p', label, `live-status live-status-${tone}`));
        const ul = document.createElement('ul');
        const items = room[bucket] || [];
        if (!items.length) ul.append(node('li', '—', 'live-board-meta'));
        else for (const item of items) {
          const text = typeof item === 'string' ? item : (item.title || item.id || JSON.stringify(item));
          ul.append(node('li', text));
        }
        col.append(ul);
        cols.append(col);
      }
      block.append(cols);
      root.append(block);
    }
  }

  function drawChecks(target, rows) {
    target.replaceChildren();
    if (!rows?.length) {
      target.append(node('p', 'No checklist rows yet.', 'empty-state'));
      return;
    }
    for (const row of rows) {
      const line = document.createElement('div');
      line.className = 'live-check-row';
      line.dataset.state = row.state || 'open';
      const mark = node('span', String(row.state || 'open').toUpperCase(), 'live-check-mark');
      line.append(mark, node('span', row.label || row.id || 'Item'));
      if (row.note) line.append(node('span', row.note, 'live-board-meta'));
      target.append(line);
    }
  }

  function draw(view) {
    const stub = view.feed === 'waiting' || view.source === 'stub' || !view.read_at;
    el('liveCoverage').textContent = [
      view.schema ? `Schema ${view.schema}` : null,
      view.source ? `Source: ${view.source}` : null,
      view.read_at ? `Read ${new Date(view.read_at).toLocaleString()}` : 'No snapshot yet',
      view.coverage,
    ].filter(Boolean).join(' · ');

    listOrEmpty(el('liveMerges'), view.merges, 'No merges recorded in the live feed yet.', row => {
      const li = document.createElement('li');
      const title = row.summary || row.title || row.sha || 'Merge';
      if (row.url) {
        const a = document.createElement('a');
        a.href = row.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = title;
        li.append(a);
      } else li.append(node('span', title));
      const meta = [row.sha && String(row.sha).slice(0, 7), row.at && new Date(row.at).toLocaleString()].filter(Boolean).join(' · ');
      if (meta) li.append(node('span', meta, 'live-board-meta'));
      return li;
    });

    listOrEmpty(el('livePrs'), view.open_prs, 'No open PRs in the live feed yet.', row => {
      const li = document.createElement('li');
      const label = `${row.repo || 'repo'}#${row.number ?? '?'} · ${row.title || 'Untitled'}`;
      if (row.url) {
        const a = document.createElement('a');
        a.href = row.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = label;
        li.append(a);
      } else li.append(node('span', label));
      if (row.updated_at) li.append(node('span', new Date(row.updated_at).toLocaleString(), 'live-board-meta'));
      return li;
    });

    drawRooms(view.rooms);

    listOrEmpty(el('liveWorkers'), view.worker_runs, 'No HQ worker runs in the live feed yet.', row => {
      const li = document.createElement('li');
      li.append(statusChip(row.state), node('span', `${row.agent || 'worker'} · ${row.title || row.id || 'Run'}`));
      if (row.at) li.append(node('span', new Date(row.at).toLocaleString(), 'live-board-meta'));
      return li;
    });

    drawChecks(el('livePhase0'), view.phase0?.length ? view.phase0 : PHASE0.map(item => ({...item, state: 'open', note: 'Stub'})));

    const m66 = el('liveMission66');
    m66.replaceChildren();
    const mission = view.mission66 || {};
    const waiting = value => (value == null || value === '') ? 'Waiting' : value;
    const figures = document.createElement('dl');
    figures.className = 'vitals-headline';
    for (const [label, value] of [
      ['Places target', mission.places_target == null ? '—' : Number(mission.places_target).toLocaleString()],
      ['Places counted', waiting(mission.places_counted == null ? null : Number(mission.places_counted).toLocaleString())],
      ['Searchable', waiting(mission.places_searchable == null ? null : Number(mission.places_searchable).toLocaleString())],
      ['Gap to 1M', waiting(mission.gap_to_1m_searchable == null ? null : Number(mission.gap_to_1m_searchable).toLocaleString())],
      ['Website coverage', waiting(mission.website_pct == null ? null : `${mission.website_pct}%`)],
      ['Phone coverage', waiting(mission.phone_pct == null ? null : `${mission.phone_pct}%`)],
      ['OSM promote candidates', waiting(mission.promote_candidates == null ? null : Number(mission.promote_candidates).toLocaleString())],
    ]) {
      const box = document.createElement('div');
      box.className = 'vitals-figure';
      box.append(node('dt', label), node('dd', value));
      figures.append(box);
    }
    m66.append(figures);
    const meta = [mission.as_of && `as_of ${mission.as_of}`, mission.db_label, mission.note]
      .filter(Boolean).join(' · ');
    if (meta) m66.append(node('p', meta, 'live-board-meta'));

    drawChecks(el('liveBuild30'), view.build30?.length ? view.build30 : BUILD30.map(item => ({...item, state: 'open', note: 'Stub'})));

    if (stub) showContract(view);
    else {
      el('liveContract').hidden = true;
      el('liveContract').replaceChildren();
    }
  }

  async function load() {
    if (!enabled || !person || loading || document.hidden) return;
    loading = true;
    const ticket = epoch, id = person.user_id, seq = ++sequence;
    el('liveStatus').textContent = 'Loading Live board…';
    el('liveRefresh').disabled = true;
    try {
      let view;
      try {
        view = await request('/api/staff/hq/live');
      } catch (error) {
        if (error.status === 401 || error.status === 403) throw error;
        // Older backends / no feed yet: schema stubs only.
        view = emptySchema();
        view.coverage = `${emptySchema().coverage} (${error.message || 'endpoint unavailable'})`;
      }
      if (!valid(ticket, id, seq)) return;
      if (!view || typeof view !== 'object') view = emptySchema();
      if (!view.schema) view.schema = 'navi.staff.live.v1';
      draw(view);
      el('liveStatus').textContent = view.feed === 'waiting' || view.source === 'stub'
        ? 'Live board ready — waiting for a snapshot feed.'
        : 'Live board updated.';
    } catch (error) {
      if (!valid(ticket, id, seq)) return;
      draw(emptySchema());
      el('liveStatus').textContent = error.message || 'Live board could not load.';
      if (error.status === 401 || error.status === 403) failed(error);
    } finally {
      if (valid(ticket, id, seq)) {
        loading = false;
        el('liveRefresh').disabled = false;
      }
    }
  }

  async function open() {
    if (!person || !enabled) return;
    visible = true;
    clearInterval(timer);
    timer = setInterval(() => { if (person && visible) load(); }, 60000);
    await load();
  }

  el('liveRefresh')?.addEventListener('click', () => load());
  return {configure, open, leave, reset};
})();
