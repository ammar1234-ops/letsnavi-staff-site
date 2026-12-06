/* Role-gated dashboard ACL — mirrors api dashboard_acl (Ammar matrix, 23 Nov 2026).
 * Server /dashboard-acl is authoritative; client defaults match the locked matrix. */
'use strict';
const NaviDashboardAcl = (() => {
  function session(title) {
    const cleaned = String(title || 'Staff').replace(/\s+/g, ' ').trim() || 'Staff';
    return `${cleaned} NAVI agent`;
  }
  function marketing(person) {
    return Boolean(person?.workspaces?.includes('marketing') || person?.departments?.includes('marketing'));
  }
  function owner(person) { return person?.seat === 'owner'; }
  function cfo(person) { return person?.seat === 'board_cfo'; }
  function cto(person) { return person?.seat === 'developer_3'; }
  function cmo(person) {
    // Adan (marketing_uh-adan) is CMO. board_coo is Sameer (COO only).
    if (person?.seat === 'marketing_uh-adan') return true;
    const held = typeof NaviMarketingOrg !== 'undefined' ? NaviMarketingOrg.roleForSeat(person?.seat) : null;
    return Boolean(held?.manages_all_marketing);
  }
  function marketingLead(person) {
    if (cmo(person)) return true;
    const held = typeof NaviMarketingOrg !== 'undefined' ? NaviMarketingOrg.roleForSeat(person?.seat) : null;
    return held?.id === 'creative_content_lead';
  }
  function departmentLead(person) {
    return owner(person) || cfo(person) || cto(person) || marketingLead(person) || person?.seat === 'board_coo';
  }
  function brainDataAdmin(person) {
    if (owner(person)) return true;
    const spaces = person?.workspaces || person?.departments || [];
    return spaces.includes('data') || person?.seat === 'data_engineer';
  }
  function moneyScope(person) {
    if (owner(person) || cfo(person)) return 'company_wide';
    if (cmo(person)) return 'combined_marketing';
    if (marketing(person)) return 'personal_and_department';
    return 'none';
  }

  function defaults(person) {
    const m = marketing(person), o = owner(person), f = cfo(person), t = cto(person);
    const isCmo = cmo(person), lead = departmentLead(person), brain = brainDataAdmin(person);
    const scope = moneyScope(person);
    const company = scope === 'company_wide';
    const combined = scope === 'combined_marketing';
    const personal = scope === 'personal_and_department';
    const flags = {
      role_title: true,
      role_agent: true,
      role_qa: true,
      update_strip: true,
      marketing_own_marketing: m || o,
      marketing_own_money: personal,
      marketing_combined_money: combined || company,
      marketing_board_posts: m || o,
      marketing_request_work: true,
      company_wide_money: company,
      budgeter_full_financials: company,
      admin_agents_status: o,
      hq_workers: o,
      review_agent_controls: o,
      review_report_only: t || o,
      personal_company_agent: t || f || o,
      agent_connect: true,
      preview_board: true,
      team_inbox: true,
      tasks: true,
      organization_directory: true,
      progression_proposals: lead,
      security_agent_status: o,
      testing_agent_status: o,
      data_fetch_status: brain,
      crawl_status: brain,
      scrape_status: brain,
      transactional_email_spend: false,
    };
    const marketingSession = typeof NaviMarketingOrg !== 'undefined' ? NaviMarketingOrg.agentSessionName(person) : null;
    const marketingTitle = typeof NaviMarketingOrg !== 'undefined' ? NaviMarketingOrg.agentDisplayName(person) : null;
    return {
      seat: person?.seat || '',
      title: person?.title || '',
      role_agent_session: marketingSession || session(person?.title),
      role_agent_title: marketingTitle || person?.title || '',
      workspaces: [...(person?.workspaces || person?.departments || [])],
      money_scope: scope,
      flags,
      coverage: 'Client defaults matching Ammar ACL matrix (23 Nov 2026). Marketing CMO Venn Content/Copy/Outreach. Transactional email spend not invented.',
      source: 'client_defaults',
    };
  }

  function merge(person, remote) {
    const base = defaults(person);
    if (!remote || typeof remote !== 'object') return base;
    return {
      ...base,
      seat: remote.seat || base.seat,
      title: remote.title || base.title,
      role_agent_session: remote.role_agent_session || base.role_agent_session,
      role_agent_title: remote.role_agent_title || base.role_agent_title,
      workspaces: remote.workspaces || base.workspaces,
      money_scope: remote.money_scope || base.money_scope,
      flags: {...base.flags, ...(remote.flags || {})},
      slices: remote.slices || [],
      coverage: remote.coverage || base.coverage,
      read_at: remote.read_at,
      source: 'server',
    };
  }

  function allowed(acl, sliceId) {
    return Boolean(acl?.flags?.[sliceId]);
  }

  function canSeeCompanyWideMoney(aclOrPerson) {
    if (aclOrPerson?.money_scope) return aclOrPerson.money_scope === 'company_wide';
    if (aclOrPerson?.flags) return allowed(aclOrPerson, 'company_wide_money') || allowed(aclOrPerson, 'budgeter_full_financials');
    return moneyScope(aclOrPerson) === 'company_wide';
  }

  return {
    defaults, merge, allowed, session, marketing, owner, cfo, cto, cmo,
    moneyScope, canSeeCompanyWideMoney, departmentLead, brainDataAdmin,
  };
})();
