/* Employee dashboard vitals — same schema as api employee_vitals.
 * Tries HQ /employee-vitals, then merges authorized task/meeting/reporting/
 * overview/marketing/budgeter feeds client-side. Stub-safe; no invented money. */
'use strict';
const NaviEmployeeVitals = (() => {
  function empty(person, acl) {
    const scope = acl?.money_scope || (typeof NaviDashboardAcl !== 'undefined' ? NaviDashboardAcl.moneyScope(person) : 'none');
    const marketing = Boolean(person?.workspaces?.includes('marketing') || person?.departments?.includes('marketing'));
    let moneyLabel = 'Money hidden', moneyVisible = false;
    if (scope === 'company_wide') { moneyLabel = 'Company Budgeter'; moneyVisible = true; }
    else if (scope === 'combined_marketing') { moneyLabel = 'Combined marketing money'; moneyVisible = true; }
    else if (scope === 'personal_and_department') { moneyLabel = 'Personal + department money'; moneyVisible = true; }
    return {
      schema_id: 'navi.staff.employee_vitals.v1',
      seat: person?.seat || '',
      title: acl?.title || person?.title || '',
      money_scope: scope,
      source: 'stub',
      read_at: new Date().toISOString(),
      coverage: 'Employee vitals schema only. Feeds wait on HQ / app — nothing invented.',
      current_tasks: [],
      current_tasks_open: 0,
      last_work: null,
      progress: {label: 'Weekly / role progress', percent: null, detail: 'Waiting on reporting or task completion feed', source: 'stub'},
      upcoming_meetings: [],
      teammate_requests: [],
      money: {scope, visible: moneyVisible, label: moneyLabel, amounts: {}, note: moneyVisible ? 'Waiting on money feed. No placeholder spend.' : 'This seat has no money slice per Ammar ACL matrix.', source: 'stub'},
      users: {
        live_count: null,
        created_today: null,
        brought_by_me: null,
        brought_label: marketing ? 'Users I brought' : 'Attributed users',
        note: 'Live counter and attributed users wait on data overview / campaign feed.',
        source: 'stub',
      },
    };
  }

  function moneyFormat(amounts) {
    const rows = Object.entries(amounts || {});
    if (!rows.length) return null;
    return rows.map(([currency, value]) => {
      const amount = Number(value);
      if (!Number.isFinite(amount)) return String(value);
      const code = currency.startsWith('USD') ? 'USD' : currency;
      const label = currency === 'USD_projected_eom' ? 'proj EOM ' : '';
      return label + amount.toLocaleString(undefined, {style: 'currency', currency: code, maximumFractionDigits: amount < 1 ? 4 : 2});
    }).join(' + ');
  }

  function mergeFromFeeds(person, acl, feeds) {
    const base = empty(person, acl);
    const uid = person.user_id;
    let live = 0, wanted = 0;
    const tasks = feeds.tasks;
    const meetings = feeds.meetings;
    const reporting = feeds.reporting;
    const overview = feeds.overview;
    const marketing = feeds.marketing;
    const budgeter = feeds.budgeter;
    const remote = feeds.remote;

    if (remote && remote.schema_id === 'navi.staff.employee_vitals.v1') {
      Object.assign(base, {
        seat: remote.seat || base.seat,
        title: remote.title || base.title,
        money_scope: remote.money_scope || base.money_scope,
        coverage: remote.coverage || base.coverage,
        source: remote.source || base.source,
        read_at: remote.read_at || base.read_at,
      });
      if (remote.current_tasks) base.current_tasks = remote.current_tasks;
      if (remote.current_tasks_open != null) base.current_tasks_open = remote.current_tasks_open;
      if (remote.last_work) base.last_work = remote.last_work;
      if (remote.progress) base.progress = remote.progress;
      if (remote.upcoming_meetings) base.upcoming_meetings = remote.upcoming_meetings;
      if (remote.teammate_requests) base.teammate_requests = remote.teammate_requests;
      if (remote.money) base.money = remote.money;
      if (remote.users) base.users = remote.users;
      if (remote.source === 'live') return base;
    }

    if (tasks) {
      wanted++; live++;
      const items = tasks.items || [];
      const openMine = items.filter(row => row.assignee_id === uid && row.status !== 'done');
      openMine.sort((a, b) => {
        const dueA = a.due_at ? Date.parse(a.due_at) : Infinity;
        const dueB = b.due_at ? Date.parse(b.due_at) : Infinity;
        return dueA - dueB || (a.priority === 'high' ? -1 : 1) - (b.priority === 'high' ? -1 : 1);
      });
      base.current_tasks = openMine.slice(0, 8).map(row => ({
        id: row.id, title: row.title || 'Untitled', status: row.status, priority: row.priority,
        due_at: row.due_at, updated_at: row.updated_at,
      }));
      base.current_tasks_open = openMine.length;
      const done = items.filter(row => row.assignee_id === uid && row.status === 'done')
        .sort((a, b) => Date.parse(b.updated_at || b.created_at || 0) - Date.parse(a.updated_at || a.created_at || 0));
      if (done[0]) {
        base.last_work = {
          id: done[0].id, title: done[0].title || 'Untitled', status: done[0].status,
          priority: done[0].priority, due_at: done[0].due_at,
          updated_at: done[0].updated_at || done[0].created_at,
        };
      }
      base.teammate_requests = items
        .filter(row => row.assignee_id === uid && row.created_by !== uid && row.status !== 'done')
        .slice(0, 8)
        .map(row => ({
          id: row.id, title: row.title || 'Untitled',
          from_label: row.created_by_name || row.department || 'Teammate',
          due_at: row.due_at, priority: row.priority,
        }));
      const mine = items.filter(row => row.assignee_id === uid);
      if (mine.length && (base.progress.percent == null || base.progress.source === 'stub')) {
        const doneN = mine.filter(row => row.status === 'done').length;
        base.progress = {
          label: 'My tasks on this page',
          percent: Math.round(100 * doneN / mine.length),
          detail: `${doneN} done · ${mine.length - doneN} open of ${mine.length} loaded`,
          source: 'live',
        };
      }
    }

    if (meetings) {
      wanted++; live++;
      const upcoming = (meetings.items || [])
        .filter(row => row.status === 'active' && Date.parse(row.ends_at) >= Date.now())
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
      base.upcoming_meetings = upcoming.slice(0, 8).map(row => ({
        id: row.id, title: row.title || 'Meeting', starts_at: row.starts_at, ends_at: row.ends_at,
      }));
    }

    if (reporting) {
      wanted++; live++;
      const goals = reporting.goals || {};
      const progressRows = reporting.progress || [];
      const mine = progressRows.find(row => row.author_id === uid) || (progressRows.length === 1 ? progressRows[0] : null);
      if (mine && (goals.videos != null || goals.tabling != null || goals.contacts != null)) {
        const vg = Number(goals.videos) || 1, tg = Number(goals.tabling) || 1, cg = Number(goals.contacts) || 1;
        const v = Number(mine.videos) || 0, t = Number(mine.tabling) || 0, c = Number(mine.contacts) || 0;
        base.progress = {
          label: 'Weekly marketing goals',
          percent: Math.round(100 * (Math.min(1, v / vg) + Math.min(1, t / tg) + Math.min(1, c / cg)) / 3),
          detail: `Videos ${v}/${goals.videos ?? 0} · Tabling ${t}/${goals.tabling ?? 0} · Contacts ${c}/${goals.contacts ?? 0}`,
          source: 'live',
        };
      }
      const submitted = (reporting.items || [])
        .filter(row => row.author_id === uid && row.status === 'submitted')
        .sort((a, b) => String(b.day || '').localeCompare(String(a.day || '')));
      if (submitted[0] && !base.last_work) {
        const report = submitted[0].report || {};
        base.last_work = {
          title: String(report.completed || `Daily update ${submitted[0].day}`).slice(0, 200),
          status: 'submitted',
        };
      }
    }

    const allowCompany = typeof NaviDashboardAcl !== 'undefined' && NaviDashboardAcl.allowed(acl, 'budgeter_full_financials');
    const allowMktMoney = typeof NaviDashboardAcl !== 'undefined' && (
      NaviDashboardAcl.allowed(acl, 'marketing_own_money') || NaviDashboardAcl.allowed(acl, 'marketing_combined_money')
    );
    if (allowCompany && budgeter) {
      wanted++; live++;
      const head = budgeter.headline || budgeter;
      const amounts = {};
      if (head.billed && typeof head.billed === 'object') {
        for (const [k, v] of Object.entries(head.billed)) {
          if (Number.isFinite(Number(v))) amounts[k] = Number(v);
        }
      }
      if (head.projected_month_end_usd != null && Number.isFinite(Number(head.projected_month_end_usd))) {
        amounts.USD_projected_eom = Number(head.projected_month_end_usd);
      }
      base.money = {
        scope: base.money_scope,
        visible: true,
        label: 'Company Budgeter',
        amounts,
        note: budgeter.coverage || 'Budgeter register.',
        source: Object.keys(amounts).length ? 'live' : 'partial',
      };
    } else if (allowMktMoney && marketing) {
      wanted++; live++;
      const campaigns = marketing.campaigns || (marketing.campaign ? [marketing.campaign] : []);
      const list = Array.isArray(campaigns) ? campaigns : [];
      const spend = list.reduce((sum, row) => sum + Number(row.attributed_spend_cents || 0), 0);
      const combined = typeof NaviDashboardAcl !== 'undefined' && NaviDashboardAcl.allowed(acl, 'marketing_combined_money');
      base.money = {
        scope: base.money_scope,
        visible: true,
        label: combined ? 'Combined marketing $' : 'My attributed $',
        amounts: spend ? {USD: spend / 100} : {},
        note: marketing.coverage || 'Campaign attributed spend.',
        source: spend ? 'live' : 'partial',
      };
    }

    if (overview) {
      wanted++; live++;
      base.users = {
        ...base.users,
        live_count: Number.isFinite(Number(overview.accounts)) ? Number(overview.accounts) : null,
        created_today: Number.isFinite(Number(overview.accounts_created_today)) ? Number(overview.accounts_created_today) : null,
        note: overview.coverage || base.users.note,
        source: Number.isFinite(Number(overview.accounts)) ? 'live' : 'partial',
      };
    }
    const allowMkt = typeof NaviDashboardAcl !== 'undefined' && (
      NaviDashboardAcl.allowed(acl, 'marketing_own_marketing') || NaviDashboardAcl.allowed(acl, 'marketing_combined_money')
    );
    if (marketing && allowMkt) {
      const campaigns = marketing.campaigns || (marketing.campaign ? [marketing.campaign] : []);
      const list = Array.isArray(campaigns) ? campaigns : [];
      let brought = 0, any = false;
      for (const row of list) {
        for (const key of ['confirmed_signups', 'link_signups', 'code_verified_signups', 'verified_signups']) {
          if (row[key] != null && Number.isFinite(Number(row[key]))) {
            brought += Number(row[key]);
            any = true;
          }
        }
      }
      const combined = typeof NaviDashboardAcl !== 'undefined' && NaviDashboardAcl.allowed(acl, 'marketing_combined_money');
      base.users = {
        ...base.users,
        brought_by_me: any ? brought : null,
        brought_label: combined ? 'Users brought · combined' : 'Users I brought',
        source: any || base.users.source === 'live' ? 'live' : base.users.source,
      };
    }

    if (wanted === 0 && base.source === 'stub') return base;
    if (live < wanted) {
      base.source = 'partial';
      base.coverage = 'Partial employee vitals from authorized feeds. Missing slices stay null — nothing invented.';
    } else if (wanted > 0) {
      base.source = 'live';
      base.coverage = 'Live employee vitals from authorized staff feeds · America/Chicago.';
    }
    return base;
  }

  async function load(person, acl, caps) {
    const start = new Date(), end = new Date(start.getTime() + 7 * 86400000);
    const day = typeof NaviCalendarTime !== 'undefined'
      ? NaviCalendarTime.local(new Date(), 'America/Chicago').slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    const wantsTasks = caps?.tasks === true;
    const wantsCalendar = caps?.calendar === true;
    const wantsReporting = Boolean(person?.campaign) && caps?.reporting === true;
    const wantsMarketing = typeof NaviDashboardAcl !== 'undefined' && (
      NaviDashboardAcl.allowed(acl, 'marketing_own_marketing') || NaviDashboardAcl.allowed(acl, 'marketing_combined_money')
    );
    const wantsBudgeter = typeof NaviDashboardAcl !== 'undefined' && NaviDashboardAcl.allowed(acl, 'budgeter_full_financials');
    const wantsOverview = person?.workspaces?.includes('data') || person?.seat === 'owner' || wantsMarketing;

    const settled = result => (result && result.status === 'fulfilled' ? result.value : null);
    const soft = promise => promise.then(
      value => value,
      reason => { if (reason?.status === 401 || reason?.status === 403) throw reason; return null; },
    );

    const requests = [
      soft(request('/api/staff/hq/employee-vitals').catch(err => { if (err?.status === 404) return null; throw err; })),
      wantsTasks ? soft(request('/api/staff/hq/tasks?offset=0&limit=50')) : Promise.resolve(null),
      wantsCalendar ? soft(request(`/api/staff/hq/meetings?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`)) : Promise.resolve(null),
      wantsReporting ? soft(request(`/api/staff/hq/reporting?day=${day}&team=false`)) : Promise.resolve(null),
      wantsOverview ? soft(request('/api/staff/data/overview').catch(err => {
        if (err?.status === 404) return request('/api/staff/overview');
        throw err;
      })) : Promise.resolve(null),
      wantsMarketing ? soft(request('/api/staff/marketing')) : Promise.resolve(null),
      wantsBudgeter ? soft(request('/api/staff/hq/engineering/billing/cfo-vitals')) : Promise.resolve(null),
    ];
    const [remote, tasks, meetings, reporting, overview, marketing, budgeter] = await Promise.allSettled(requests);
    const denied = [remote, tasks, meetings, reporting, overview, marketing, budgeter]
      .find(result => result.status === 'rejected' && (result.reason?.status === 401 || result.reason?.status === 403));
    if (denied) throw denied.reason;
    return mergeFromFeeds(person, acl, {
      remote: settled(remote),
      tasks: settled(tasks),
      meetings: settled(meetings),
      reporting: settled(reporting),
      overview: settled(overview),
      marketing: settled(marketing),
      budgeter: settled(budgeter),
    });
  }

  return {empty, mergeFromFeeds, load, moneyFormat};
})();
