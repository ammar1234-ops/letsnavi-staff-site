/* Marketing org tree and role membership for staff UI + agent-role binding.
 * Authority: Ammar ACL matrix 23 Nov 2026 — Sameer is COO only (not in this
 * catalog); Aiden (Adan) CMO + OO/executive on marketing_uh-adan; Hassan Creative
 * & Content Lead with teams (Jophil+Aaryaan) and (Allan+Rishita); Rishita also
 * assistant to Adan; Clint with Adan on strategy/growth.
 * CMO Venn (Ammar 24 Nov): Content / Copy / Outreach → CMO.
 * Seats follow navi.domain.staff (marketing_<slug>). Catalog does not grant access.
 */
'use strict';
const NaviMarketingOrg = (() => {
  const ROLES = Object.freeze({
    cmo: {
      id: 'cmo',
      title: 'CMO & Operating Officer',
      focus: 'Direction and approval for all marketing departments; executive operating lane with Clint on strategy/growth',
      also_helps_with: 'Creators and ads in month one; combined marketing money visibility',
      weekly_deliverable: 'Approvals, boost/cut calls, creator bookings, ad plan readiness, growth strategy',
      agent_session: 'CMO NAVI agent',
      chatbot_brief: 'You are the CMO NAVI agent for Adan. Own the Content/Copy/Outreach Venn center: set direction, approve within 24 hours, pick boost/cut on Fridays, hold creators+ads until a dedicated lead proves out. Roles overlap on purpose; outreach is everyone\'s job.',
      venn_label: 'CMO',
      can_delegate: true,
      manages_all_marketing: true,
    },
    creative_content_lead: {
      id: 'creative_content_lead',
      title: 'Creative & Content Production Lead',
      focus: 'Video production, brand and outbound media; leads two Creative & Content teams',
      also_helps_with: 'Campaign shoots, partner creatives, company accounts',
      weekly_deliverable: 'Production schedule, finished videos, outbound distribution',
      agent_session: 'Creative & Content Production Lead NAVI agent',
      chatbot_brief: 'You are Hassan’s Creative & Content Production Lead NAVI agent under Adan (CMO). Lead Jophil+Aaryaan and Allan+Rishita. Daily CEO brand alignment is collaboration, not a second reporting line that replaces the CMO.',
      can_delegate: true,
      reports_to_role: 'cmo',
      collaboration_note: 'Daily CEO alignment on brand is collaboration, not a second reporting line that replaces the CMO.',
    },
    content_lead: {
      id: 'content_lead',
      title: 'Content Lead',
      focus: 'Filming, editing and posting the series',
      also_helps_with: 'Outreach at shoots and events',
      weekly_deliverable: '1 to 2 Reels plus daily Stories',
      agent_session: 'Content Lead NAVI agent',
      chatbot_brief: 'You are the Content Lead NAVI agent under Adan (CMO). Primary: film, edit, post and run the series. With Copy: hooks + captions. With Outreach: Ask a Student interviews. Weekly: 1–2 Reels plus daily Stories. Footage deadline Wednesday.',
      venn_label: 'Content',
      can_delegate: true,
      reports_to_role: 'cmo',
      december_lane: true,
      cmo_venn_lane: true,
    },
    copy_email_lead: {
      id: 'copy_email_lead',
      title: 'Copy + Email Lead',
      focus: 'Captions, hooks, scripts, business calls and email',
      also_helps_with: 'Filming, Stories',
      weekly_deliverable: 'Captions for each Reel, business outreach',
      agent_session: 'Copy + Email Lead NAVI agent',
      chatbot_brief: 'You are the Copy + Email Lead NAVI agent under Adan (CMO). Venn label: Copy. Primary: captions, scripts, business outreach. With Content: hooks + captions. With Outreach: DMs, calls, emails. Add caption and CTA after edit; CMO approves in 24h.',
      venn_label: 'Copy',
      can_delegate: true,
      reports_to_role: 'cmo',
      december_lane: true,
      cmo_venn_lane: true,
    },
    outreach_lead: {
      id: 'outreach_lead',
      title: 'Outreach Lead',
      focus: 'Student org outreach, ambassadors, tabling',
      also_helps_with: 'Filming Ask a Student',
      weekly_deliverable: 'Org DMs and calls, tabling, orgs signed',
      agent_session: 'Outreach Lead NAVI agent',
      chatbot_brief: 'You are the Outreach Lead NAVI agent under Adan (CMO). Primary: org leaders, tabling, ambassadors. With Content: Ask a Student interviews. With Copy: DMs, calls, emails. Outreach is still every team member’s job — you lead the lane, you do not own it alone.',
      venn_label: 'Outreach',
      can_delegate: true,
      reports_to_role: 'cmo',
      december_lane: true,
      cmo_venn_lane: true,
    },
    creators_ads: {
      id: 'creators_ads',
      title: 'Creators + Ads',
      focus: 'Creator deals, affiliate codes, ad plan',
      also_helps_with: 'Everything above',
      weekly_deliverable: 'Creators booked, ad plan ready for funding',
      agent_session: 'Creators + Ads NAVI agent',
      chatbot_brief: 'You are the Creators + Ads NAVI agent. Month one this lane is held by the CMO (Adan). Book creators, keep affiliate codes live, and have the ad plan ready the day funding arrives.',
      can_delegate: true,
      reports_to_role: 'cmo',
      held_by_role: 'cmo',
      december_lane: true,
      month_one_note: 'CMO holds creators and ads in month one, then hands off once the creator program proves out.',
    },
  });

  const CMO_VENN = Object.freeze({
    center_role_id: 'cmo',
    lanes: Object.freeze([
      Object.freeze({id: 'content', role_id: 'content_lead', label: 'Content', solo: Object.freeze(['Film, edit, post', 'Run the series'])}),
      Object.freeze({id: 'copy', role_id: 'copy_email_lead', label: 'Copy', solo: Object.freeze(['Captions, scripts', 'Business outreach'])}),
      Object.freeze({id: 'outreach', role_id: 'outreach_lead', label: 'Outreach', solo: Object.freeze(['Org leaders, tabling', 'Ambassadors'])}),
    ]),
    overlaps: Object.freeze([
      Object.freeze({lanes: Object.freeze(['content', 'copy']), label: 'Hooks + captions'}),
      Object.freeze({lanes: Object.freeze(['content', 'outreach']), label: 'Ask a Student interviews'}),
      Object.freeze({lanes: Object.freeze(['copy', 'outreach']), label: 'DMs, calls, emails'}),
    ]),
    notes: Object.freeze([
      'Roles overlap on purpose; an Outreach Lead may film and a Content Lead may do outreach.',
      'Outreach is every team member\'s job.',
      'Creators + Ads stay with the CMO until a dedicated lead proves out.',
    ]),
  });

  const TEAMS = Object.freeze({
    campus_content: {id: 'campus_content', label: 'Jophil + Aaryaan', members: ['jophil', 'aaryaan'], lead_id: 'hassan'},
    editing_captions: {id: 'editing_captions', label: 'Allan + Rishita', members: ['allan', 'rishita'], lead_id: 'hassan'},
    strategy_growth: {id: 'strategy_growth', label: 'Strategy & growth (with Adan)', members: ['clint'], lead_id: 'aiden'},
  });

  // Campaign slugs keep live register spelling (uta-aaryan, uh-adan); display names use Ammar forms.
  const PEOPLE = Object.freeze({
    aiden: {
      id: 'aiden',
      display_name: 'Aiden',
      aliases: ['Adan', 'ADAN'],
      role_id: 'cmo',
      seat_keys: ['marketing_uh-adan'],
      campaign: 'uh-adan',
      job_title: 'CMO & Operating Officer',
      reports_to: null,
      leads: ['hassan', 'clint'],
      manages_role_ids: ['creative_content_lead', 'content_lead', 'copy_email_lead', 'outreach_lead', 'creators_ads'],
    },
    hassan: {
      id: 'hassan',
      display_name: 'Hassan Elsaleh',
      aliases: ['Hassan'],
      role_id: 'creative_content_lead',
      seat_keys: ['marketing_individual-hassan'],
      campaign: null,
      job_title: 'Creative & Content Production Lead',
      reports_to: 'aiden',
      leads: ['jophil', 'aaryaan', 'allan', 'rishita'],
      open_lane: true,
    },
    jophil: {
      id: 'jophil',
      display_name: 'Jophil',
      aliases: ['JOPHIL'],
      role_id: null,
      agent_role_id: 'content_lead',
      seat_keys: ['marketing_uta-jophil'],
      campaign: 'uta-jophil',
      job_title: 'UTA Marketing · Content Production',
      reports_to: 'hassan',
      lane: 'creative_content',
      team_id: 'campus_content',
    },
    aaryaan: {
      id: 'aaryaan',
      display_name: 'Aaryaan',
      aliases: ['Aaryan', 'AARYAN'],
      role_id: null,
      agent_role_id: 'content_lead',
      seat_keys: ['marketing_uta-aaryan'],
      campaign: 'uta-aaryan',
      job_title: 'UTA Marketing · Publishing & Campus Promotion',
      reports_to: 'hassan',
      lane: 'creative_content',
      team_id: 'campus_content',
    },
    allan: {
      id: 'allan',
      display_name: 'Allan',
      aliases: ['ALLAN'],
      role_id: null,
      agent_role_id: 'copy_email_lead',
      seat_keys: ['marketing_uh-allan'],
      campaign: 'uh-allan',
      job_title: 'UH Marketing · Editing & Captions',
      reports_to: 'hassan',
      lane: 'creative_content',
      team_id: 'editing_captions',
    },
    rishita: {
      id: 'rishita',
      display_name: 'Rishita',
      aliases: ['RISHITA'],
      role_id: null,
      agent_role_id: 'copy_email_lead',
      seat_keys: ['marketing_individual-rishita'],
      campaign: 'individual-rishita',
      job_title: 'Creative & Scriptwriting Intern · Assistant to CMO',
      reports_to: 'hassan',
      lane: 'creative_content',
      team_id: 'editing_captions',
      assistant_to: 'aiden',
    },
    clint: {
      id: 'clint',
      display_name: 'Clint',
      aliases: ['CLINT'],
      role_id: null,
      agent_role_id: 'outreach_lead',
      seat_keys: ['marketing_individual-clint'],
      campaign: 'individual-clint',
      job_title: 'Brand & Social Media Influencer · Strategy & growth',
      reports_to: 'aiden',
      lane: 'strategy_growth',
      team_id: 'strategy_growth',
    },
  });

  const ROLE_PREFIX = 'role:';

  function roles() { return Object.values(ROLES); }
  function people() { return Object.values(PEOPLE); }
  function teams() { return Object.values(TEAMS); }
  function role(id) { return ROLES[id] || null; }
  function person(id) { return PEOPLE[id] || null; }
  function team(id) { return TEAMS[id] || null; }

  function roleForSeat(seat) {
    if (!seat) return null;
    for (const row of people()) {
      if (row.seat_keys.includes(seat) && row.role_id) return ROLES[row.role_id];
    }
    return null;
  }

  /** CMO Venn chatbot bind — Content / Copy / Outreach (or held lead / CMO). */
  function agentRoleForSeat(seat) {
    const row = personForSeat(seat);
    if (!row) return null;
    const key = row.agent_role_id || row.role_id;
    return key ? ROLES[key] || null : null;
  }

  function personForSeat(seat) {
    if (!seat) return null;
    return people().find(row => row.seat_keys.includes(seat)) || null;
  }

  function personForCampaign(campaign) {
    if (!campaign) return null;
    return people().find(row => row.campaign === campaign) || null;
  }

  function matchDirectoryPerson(entry) {
    if (!entry) return null;
    const seat = entry.seat || null;
    if (seat) {
      const bySeat = personForSeat(seat);
      if (bySeat) return bySeat;
    }
    const campaign = entry.campaign || (typeof entry.seat === 'string' && entry.seat.startsWith('marketing_') ? entry.seat.slice('marketing_'.length) : null);
    if (campaign) {
      const byCampaign = personForCampaign(campaign);
      if (byCampaign) return byCampaign;
    }
    const hay = [entry.display_name, entry.staff_name, entry.job_title, entry.seat_title, entry.title]
      .filter(Boolean).join(' ').toLowerCase();
    if (!hay) return null;
    return people().find(row => {
      const names = [row.display_name, ...(row.aliases || [])].map(n => n.toLowerCase());
      return names.some(name => hay.includes(name.toLowerCase()));
    }) || null;
  }

  function canDelegate(principal) {
    if (!principal) return false;
    if (principal.seat === 'owner') return true;
    const mine = personForSeat(principal.seat) || personForCampaign(principal.campaign) || matchDirectoryPerson(principal);
    if (!mine) return false;
    const held = mine.role_id ? ROLES[mine.role_id] : null;
    return Boolean(held?.can_delegate);
  }

  function delegatableRoles(principal) {
    if (!canDelegate(principal)) return [];
    const mine = personForSeat(principal.seat) || personForCampaign(principal.campaign) || matchDirectoryPerson(principal);
    if (principal.seat === 'owner' || mine?.role_id === 'cmo' || ROLES[mine?.role_id]?.manages_all_marketing) {
      return roles();
    }
    if (mine?.role_id === 'creative_content_lead') {
      return [ROLES.creative_content_lead, ROLES.content_lead];
    }
    if (mine?.role_id && ROLES[mine.role_id]?.december_lane) {
      return [ROLES[mine.role_id]];
    }
    return [];
  }

  function assigneeRoleValue(roleId) { return `${ROLE_PREFIX}${roleId}`; }
  function parseAssigneeRole(value) {
    if (typeof value !== 'string' || !value.startsWith(ROLE_PREFIX)) return null;
    return ROLES[value.slice(ROLE_PREFIX.length)] || null;
  }

  function agentSessionName(principalOrRoleId) {
    if (typeof principalOrRoleId === 'string' && ROLES[principalOrRoleId]) return ROLES[principalOrRoleId].agent_session;
    const seat = principalOrRoleId?.seat;
    const held = agentRoleForSeat(seat)
      || roleForSeat(seat)
      || (principalOrRoleId?.agent_role_id && ROLES[principalOrRoleId.agent_role_id])
      || (principalOrRoleId?.role_id && ROLES[principalOrRoleId.role_id]);
    if (held) return held.agent_session;
    const title = principalOrRoleId?.job_title || principalOrRoleId?.title;
    return title ? `${title} NAVI agent` : null;
  }

  function agentDisplayName(principalOrRoleId) {
    if (typeof principalOrRoleId === 'string' && ROLES[principalOrRoleId]) return ROLES[principalOrRoleId].title;
    const seat = principalOrRoleId?.seat;
    const held = agentRoleForSeat(seat)
      || roleForSeat(seat)
      || (principalOrRoleId?.agent_role_id && ROLES[principalOrRoleId.agent_role_id])
      || (principalOrRoleId?.role_id && ROLES[principalOrRoleId.role_id]);
    if (held) return held.title;
    return principalOrRoleId?.job_title || principalOrRoleId?.title || null;
  }

  function chatbotBrief(principalOrRoleId) {
    if (typeof principalOrRoleId === 'string' && ROLES[principalOrRoleId]) return ROLES[principalOrRoleId].chatbot_brief || null;
    const held = roleForSeat(principalOrRoleId?.seat) || (principalOrRoleId?.role_id && ROLES[principalOrRoleId.role_id]);
    return held?.chatbot_brief || null;
  }

  function cmoVenn() {
    return {
      center_role_id: CMO_VENN.center_role_id,
      center: ROLES.cmo,
      lanes: CMO_VENN.lanes.map(row => {
        const held = ROLES[row.role_id];
        return {...row, title: held.title, agent_session: held.agent_session, chatbot_brief: held.chatbot_brief, weekly_deliverable: held.weekly_deliverable};
      }),
      overlaps: CMO_VENN.overlaps,
      notes: CMO_VENN.notes,
    };
  }

  function tree() {
    const cmo = PEOPLE.aiden;
    const hassan = PEOPLE.hassan;
    return {
      cmo,
      cmo_venn: cmoVenn(),
      strategy_growth: {
        lead: cmo,
        members: [PEOPLE.clint],
      },
      creative_content: {
        lead: hassan,
        teams: [TEAMS.campus_content, TEAMS.editing_captions].map(row => ({
          ...row,
          people: row.members.map(id => PEOPLE[id]),
        })),
        members: hassan.leads.map(id => PEOPLE[id]),
        open_for_future_hires: true,
      },
      december_lanes: ['content_lead', 'copy_email_lead', 'outreach_lead', 'creators_ads'].map(id => ROLES[id]),
      notes: [
        'Adan (Aiden) is CMO + operating officer / executive for Marketing.',
        'CMO Venn: Content / Copy / Outreach overlap under Adan (CMO).',
        'Hassan leads two teams: Jophil + Aaryaan, and Allan + Rishita.',
        'Rishita is also assistant to Adan (CMO).',
        'Clint works with Adan on strategies/growth (executive lane).',
        'Roles overlap on purpose; an Outreach Lead may film and a Content Lead may do outreach.',
        'Outreach is every team member\'s job.',
        ROLES.creative_content_lead.collaboration_note,
        ROLES.creators_ads.month_one_note,
      ],
    };
  }

  return {
    ROLES, PEOPLE, TEAMS, CMO_VENN, ROLE_PREFIX,
    roles, people, teams, role, person, team, tree, cmoVenn,
    roleForSeat, agentRoleForSeat, personForSeat, personForCampaign, matchDirectoryPerson,
    canDelegate, delegatableRoles, assigneeRoleValue, parseAssigneeRole,
    agentSessionName, agentDisplayName, chatbotBrief,
  };
})();
