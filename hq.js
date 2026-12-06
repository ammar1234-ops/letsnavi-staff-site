/* Optional HQ task workspace. Existing sessions and analytics stay authoritative. */
'use strict';
const NaviHQ = (() => {
  const el = id => document.getElementById(id);
  // NAVI's agents live at agents.letsnavi.com and LETSNAVI VITALS at
  // data.letsnavi.com (Ammar, 17 November 2026); ammar.letsnavi.com still
  // opens the agents. The staff workspace no longer shows either.
  const agentSite = /^(agents|data|ammar)\./.test(location.hostname);
  let person = null, epoch = 0, enabled = false, view = agentSite ? 'analytics' : 'today', reportsEnabled = false, roleDelegationEnabled = false;
  document.body.classList.toggle('agent-site',agentSite);
  let landing = agentSite;
  let rows = [], people = [], offset = 0, hasMore = false, loading = false, mutating = false;
  let analyticsHeading='',analyticsDescription='';
  let pendingCreate = null, requestNumber = 0, cooldownUntil = 0, cooldownTimer;
  let realAcl = null, lastCapabilities = null;
  const labels = {board:'Leadership',development:'Engineering',marketing:'Marketing',data:'Data'};
  function closeMore(){el('hqSidebar').classList.remove('more-open');el('staffMoreToggle').setAttribute('aria-expanded','false');}
  const TASKBAR_KEY='navi-hq-taskbar-compact';
  function syncTaskbarToggle(){
    const compact=el('hqSidebar').classList.contains('taskbar-compact');
    const toggle=el('staffTaskbarToggle');
    if(!toggle)return;
    toggle.setAttribute('aria-expanded',String(!compact));
    toggle.textContent=compact?'Expand':'Compact';
    toggle.title=compact?'Expand taskbar':'Compact taskbar';
  }
  function applyTaskbar(compact){
    el('hqSidebar').classList.toggle('taskbar-compact',compact);
    try{localStorage.setItem(TASKBAR_KEY,compact?'1':'0');}catch(_){/* private mode */}
    syncTaskbarToggle();
  }
  function initTaskbar(){
    // Default Compact (72px rail). Expand is opt-in; preference persists.
    let stored=null,compact=true;
    try{stored=localStorage.getItem(TASKBAR_KEY);}catch(_){stored=null;}
    if(stored==='0')compact=false;
    else if(stored==='1')compact=true;
    applyTaskbar(compact);
  }
  function viewer(){
    return (typeof NaviRolePreview!=='undefined'&&NaviRolePreview.active())?NaviRolePreview.effectivePerson():person;
  }
  function departmentActions(capabilities,viewerPerson){
    const who=viewerPerson||viewer();
    const root=el('departmentActions');root.replaceChildren();if(agentSite)return;
    const agents=document.createElement('a');agents.className='nav-external toolbar-link';agents.href='https://agents.letsnavi.com';agents.target='_blank';agents.rel='noopener noreferrer';agents.textContent='Open agents site';root.append(agents);
    for(const [label,target,available] of [['Open Live','hqLiveNav',!agentSite],['Open Map','hqMapNav',!agentSite],['Company calendar','hqCompanyCalendarNav',!agentSite],['Connect your agent','hqAgentConnectNav',capabilities.agent_connect],['Dept preview board','hqPreviewBoardNav',capabilities.agent_connect],['Open Team','hqTeamNav',true],['Open my work','hqHome',capabilities.tasks],['People & teams','hqOrganization',capabilities.organization],['Marketing','hqMarketingNav',who?.workspaces?.includes('marketing')],['Fair pay','hqFairPayNav',typeof NaviFairPay!=='undefined'&&NaviFairPay.allowed(who)],['CFO Budgeter','hqBudgeterNav',NaviBudgeter.allowed(who)],['Review report','hqReviewReportNav',typeof NaviReviewReport!=='undefined'&&NaviReviewReport.allowed(who)],['Open projects','hqProjectsNav',capabilities.projects],['Open calendar','hqCalendarNav',capabilities.calendar]]){
      if(!available)continue;const button=node('button',label);button.type='button';button.addEventListener('click',()=>el(target).click());root.append(button);
    }
  }
  function applyRoleChrome(viewerPerson,acl,capabilities){
    const caps=capabilities||lastCapabilities||{};
    lastCapabilities=caps;
    departmentActions(caps,viewerPerson);
    NaviToday.configure(viewerPerson,caps,acl);
    NaviMarketing.configure(viewerPerson,caps);
    if(typeof NaviDashboardStrip!=='undefined')NaviDashboardStrip.configure(viewerPerson,acl,caps);
    if(typeof NaviRoleQa!=='undefined')NaviRoleQa.configure(viewerPerson,acl);
    NaviBudgeter.configure(viewerPerson);
    if(typeof NaviReviewReport!=='undefined')NaviReviewReport.configure(viewerPerson);
    if(typeof NaviFairPay!=='undefined')NaviFairPay.configure(viewerPerson,acl);
    const adminAgents=acl?.flags?.admin_agents_status===true&&agentSite;
    NaviEngineering.configure(person,caps.engineering===true&&adminAgents);
    el('hqEngineeringNav').hidden=!(caps.engineering===true&&adminAgents);
    el('hqEngineeringNav').textContent=NaviEngineering.title();
    // People & teams stays available for Ammar during preview so he can switch/exit.
    if(person?.seat==='owner'&&caps.organization===true)el('hqOrganization').hidden=false;
    if(view==='budgeter'&&!NaviBudgeter.allowed(viewerPerson)){view='today';display();NaviToday.open();}
    else if(view==='review-report'&&!(typeof NaviReviewReport!=='undefined'&&NaviReviewReport.allowed(viewerPerson))){view='today';display();NaviToday.open();}
    else if(view==='fair-pay'&&!(typeof NaviFairPay!=='undefined'&&NaviFairPay.allowed(viewerPerson,acl))){view='today';display();NaviToday.open();}
    else if(view==='marketing'&&!viewerPerson?.workspaces?.includes('marketing')){view='today';display();NaviToday.open();}
    else if(view==='role-qa'&&acl?.flags?.role_qa!==true){view='today';display();NaviToday.open();}
    else if(view==='engineering'&&!(caps.engineering===true&&adminAgents)){view='today';display();NaviToday.open();}
  }
  function applyRolePreview(previewPerson,previewAcl){
    if(!person||!previewPerson||!previewAcl)return;
    applyRoleChrome(previewPerson,previewAcl,lastCapabilities);
  }
  function clearRolePreview(){
    if(!person||!realAcl)return;
    applyRoleChrome(person,realAcl,lastCapabilities);
  }
  function node(tag, value, className) {const n=document.createElement(tag);n.textContent=value;if(className)n.className=className;return n;}
  function valid(ticket, id) {return epoch===ticket && person?.user_id===id;}
  function reset() {
    closeMore();
    clearInterval(cooldownTimer);cooldownUntil=0;el('taskForm').querySelector('button').textContent='Create task';
    NaviToday.reset();NaviMarketing.reset();NaviTeam.reset();
    if(typeof NaviMap!=='undefined')NaviMap.reset();
    if(typeof NaviLive!=='undefined')NaviLive.reset();
    if(typeof NaviAgentConnect!=='undefined')NaviAgentConnect.reset();
    if(typeof NaviPreviewBoard!=='undefined')NaviPreviewBoard.reset();
    if(typeof NaviDashboardStrip!=='undefined')NaviDashboardStrip.reset();
    if(typeof NaviRoleQa!=='undefined')NaviRoleQa.reset();
    if(typeof NaviRolePreview!=='undefined')NaviRolePreview.reset();
    NaviOrganization.reset();NaviProjects.reset();NaviCalendar.reset();
    if(typeof NaviCompanyCalendar!=='undefined')NaviCompanyCalendar.reset();
    NaviCollaboration.reset();NaviWorkspace.reset();NaviEngineering.reset();
    if(typeof NaviBudgeter!=='undefined')NaviBudgeter.reset();
    if(typeof NaviReviewReport!=='undefined')NaviReviewReport.reset();
    if(typeof NaviFairPay!=='undefined')NaviFairPay.reset();
    el('workspaceAvailability').hidden=true;el('workspaceAvailabilityList').replaceChildren();el('departmentActions').replaceChildren();
    epoch++;requestNumber++;person=null;enabled=false;view=agentSite?'analytics':'today';landing=agentSite;rows=[];people=[];offset=0;pendingCreate=null;loading=false;mutating=false;realAcl=null;lastCapabilities=null;
    for(const id of ['taskList','taskStatus','taskCoverage','taskCount','taskPage'])el(id).replaceChildren();
    for(const control of el('hqTasks').querySelectorAll('button,input,select'))control.disabled=false;
    el('taskScope').value='own';el('taskScopeLabel').hidden=true;reportsEnabled=false;roleDelegationEnabled=false;el('taskComposer').hidden=false;el('taskForm').reset();el('taskForm').elements.department.replaceChildren();el('taskForm').elements.assignee_id.replaceChildren();
    el('taskComposer').open=false;el('hqTasks').hidden=true;el('hqSidebar').hidden=true;el('hqHome').hidden=true;el('hqAgentsSiteNav').hidden=true;
    document.body.classList.remove('has-workspace');
  }
  function display() {
    closeMore();
    el('hqToday').hidden=view!=='today';el('hqTodayNav').setAttribute('aria-pressed',String(view==='today'));if(view!=='today')NaviToday.leave();
    el('hqLive').hidden=view!=='live';el('hqLiveNav').setAttribute('aria-pressed',String(view==='live'));if(view!=='live'&&typeof NaviLive!=='undefined')NaviLive.leave();
    el('hqMap').hidden=view!=='map';el('hqMapNav').setAttribute('aria-pressed',String(view==='map'));if(view!=='map'&&typeof NaviMap!=='undefined')NaviMap.leave();
    el('hqRoleQa').hidden=view!=='role-qa';el('hqRoleQaNav').setAttribute('aria-pressed',String(view==='role-qa'));if(view!=='role-qa'&&typeof NaviRoleQa!=='undefined')NaviRoleQa.leave();
    el('hqMarketing').hidden=view!=='marketing';el('hqMarketingNav').setAttribute('aria-pressed',String(view==='marketing'));if(view!=='marketing')NaviMarketing.leave();
    if(el('hqFairPay')){el('hqFairPay').hidden=view!=='fair-pay';el('hqFairPayNav').setAttribute('aria-pressed',String(view==='fair-pay'));if(view!=='fair-pay'&&typeof NaviFairPay!=='undefined')NaviFairPay.leave();}
    el('hqTeam').hidden=view!=='team';el('hqTeamNav').setAttribute('aria-pressed',String(view==='team'));if(view!=='team')NaviTeam.leave();
    el('hqAgentConnect').hidden=view!=='agent-connect';el('hqAgentConnectNav').setAttribute('aria-pressed',String(view==='agent-connect'));if(view!=='agent-connect')NaviAgentConnect.leave();
    el('hqPreviewBoard').hidden=view!=='preview-board';el('hqPreviewBoardNav').setAttribute('aria-pressed',String(view==='preview-board'));if(view!=='preview-board')NaviPreviewBoard.leave();
    el('hqEngineering').hidden=view!=='engineering';el('hqEngineeringNav').setAttribute('aria-pressed',String(view==='engineering'));if(view!=='engineering')NaviEngineering.leave();
    el('hqBudgeter').hidden=view!=='budgeter';el('hqBudgeterNav').setAttribute('aria-pressed',String(view==='budgeter'));if(view!=='budgeter')NaviBudgeter.leave();
    if(el('hqReviewReport')){el('hqReviewReport').hidden=view!=='review-report';el('hqReviewReportNav').setAttribute('aria-pressed',String(view==='review-report'));if(view!=='review-report'&&typeof NaviReviewReport!=='undefined')NaviReviewReport.leave();}
    NaviWorkspace.display(view);
    el('workspaceTitle').textContent=view==='today'?'Dashboard':view==='company-calendar'?'Company calendar':view==='live'?'Live':view==='map'?'Map':view==='role-qa'?(typeof NaviRoleQa!=='undefined'?NaviRoleQa.displayName():'Role agent'):view==='marketing'?'Marketing':view==='fair-pay'?'Fair pay':view==='team'?'Team':view==='agent-connect'?'Connect your agent':view==='preview-board'?'Dept preview board':view==='organization'?'People & teams':view==='analytics'?analyticsHeading:view==='engineering'?NaviEngineering.title():view==='budgeter'?'CFO Budgeter':view==='review-report'?'Review report':'LETSNAVI HQ';
    if(agentSite)document.title=`${NaviEngineering.title()} | LETSNAVI`;
    el('workspaceDescription').textContent=view==='today'?'Live metrics up top. Dense Dashboard below — tasks, last work, progress, events, requests, money ACL, live users.':view==='company-calendar'?'Company-wide dates. Free ICS subscribe for Google and Outlook.':view==='live'?'Merges, rooms, workers, Phase 0 and build 30 — ops board.':view==='map'?'LetsNavi places by market and category.':view==='role-qa'?'Answer page for your role agent. Bottom popup chat auto-compacts; same UI for every employee.':view==='marketing'?'Campaign, results and daily update.':view==='fair-pay'?'Tours, signups, video credits, Adan schedule, Hassan cut, Jophil solo, review → board.':view==='team'?'Messages, assignments and decisions.':view==='agent-connect'?'Connect Codex, Claude, ChatGPT, Muse, Cursor or a webhook for your role.':view==='preview-board'?'Department preview until you approve publish.':view==='organization'?'Directory plus Marketing org (Adan CMO/OO · Hassan two teams · Clint with Adan).':view==='analytics'?analyticsDescription:view==='engineering'?(NaviEngineering.site==='vitals'?'The app, money, users, marketing and NAVI, in numbers.':'Ammar-only admin agents: CEO, Review (Security/Testing), Brain (Data fetch/Crawl/Scrape), App, Money — Progression for leads.'):view==='budgeter'?'Company spend from the Budgeter register. Ammar + Shivam only.':view==='review-report'?'Read-only Review report. CTO + Ammar; only Ammar runs HQ workers.':view==='tasks'?'Your tasks and priorities.':view==='projects'?'Projects and milestones.':'Your team, together.';
    el('hqCollaboration').hidden=view!=='collaboration';el('hqCollaborationNav').setAttribute('aria-pressed',String(view==='collaboration'));if(view!=='collaboration')NaviCollaboration.leave();
    el('hqTasks').hidden=view!=='tasks';el('dashboard').hidden=view!=='analytics';el('hqDirectory').hidden=view!=='organization';
    el('hqCompanyCalendar').hidden=view!=='company-calendar';el('hqCompanyCalendarNav').setAttribute('aria-pressed',String(view==='company-calendar'));if(view!=='company-calendar'&&typeof NaviCompanyCalendar!=='undefined')NaviCompanyCalendar.leave();
    el('hqCalendar').hidden=view!=='calendar';el('hqCalendarNav').setAttribute('aria-pressed',String(view==='calendar'));if(view!=='calendar')NaviCalendar.leave();
    el('hqProjects').hidden=view!=='projects';el('hqProjectsNav').setAttribute('aria-pressed',String(view==='projects'));if(view!=='projects')NaviProjects.leave();
    el('hqOrganization').setAttribute('aria-pressed',String(view==='organization'));
    if(view!=='organization')NaviOrganization.leave();
    el('hqHome').setAttribute('aria-pressed',String(view==='tasks'));
    el('hqAnalytics').setAttribute('aria-pressed',String(view==='analytics'));
  }
  function availability(capabilities) {
    const list=el('workspaceAvailabilityList');list.replaceChildren();
    for(const [key,label] of [['engineering','Engineering'],['agent_connect','Agent connect & dept board'],['tasks','My work'],['organization','People & teams'],['projects','Projects'],['calendar','Calendar'],['collaboration','Chat & SOPs'],['email_notifications','Email notifications'],['private_files','Private files'],['reporting','Marketing reporting'],['microsoft_calendar','Outlook connection']]) {
      list.append(node('li',`${label}: ${capabilities[key]===true?'enabled on this backend':'not enabled on this backend'}`));
    }
    // The agents and vitals sites have one feature each; the staff
    // workspace's availability list would only push the conversation down.
    el('workspaceAvailability').hidden=agentSite;
    el('workspaceAvailabilitySummary').textContent='What I can use';
  }
  function showAnalytics() {requestNumber++;loading=false;el('taskRefresh').disabled=false;view='analytics';if(person)display();}
  async function configure(next) {
    analyticsHeading=el('workspaceTitle').textContent;analyticsDescription=el('workspaceDescription').textContent;
    if(person && (person.user_id!==next.user_id || person.seat!==next.seat || JSON.stringify((person.departments || person.workspaces))!==JSON.stringify(next.departments || next.workspaces)))reset();
    person=next;el('hqSidebar').hidden=false;document.body.classList.add('has-workspace');
    el('hqAgentsSiteNav').hidden=agentSite;
    const ticket=epoch,id=next.user_id;
    try {
      const capabilities=await request('/api/staff/hq/capabilities');
      if(!valid(ticket,id))return;
      let acl=NaviDashboardAcl.defaults(next);
      try {
        const remote=await request('/api/staff/hq/dashboard-acl');
        if(valid(ticket,id))acl=NaviDashboardAcl.merge(next,remote);
      } catch(_) {
        // Older backends keep client defaults; strip still renders.
      }
      if(!valid(ticket,id))return;
      el('hqAgentsSiteNav').hidden=agentSite;
      // Official admin agents stay on agents.letsnavi.com for Ammar only — never
      // expose those controls on ordinary staff accounts.
      realAcl=acl;lastCapabilities=capabilities;
      const adminAgents=acl.flags.admin_agents_status===true&&agentSite;
      availability(capabilities);
      departmentActions(capabilities,next);
      NaviToday.configure(next,capabilities,acl);
      NaviMarketing.configure(next,capabilities);
      NaviTeam.configure(next,capabilities,!agentSite);
      // Map, Live and company calendar need no HQ module flag: any staff seat on the staff site.
      if(typeof NaviMap!=='undefined')NaviMap.configure(next,!agentSite);
      if(typeof NaviLive!=='undefined')NaviLive.configure(next,!agentSite);
      if(typeof NaviCompanyCalendar!=='undefined')NaviCompanyCalendar.configure(next,!agentSite);
      NaviAgentConnect.configure(next,capabilities.agent_connect===true&&!agentSite);
      NaviPreviewBoard.configure(next,capabilities.agent_connect===true&&!agentSite);
      if(typeof NaviDashboardStrip!=='undefined')NaviDashboardStrip.configure(next,acl,capabilities);
      if(typeof NaviRoleQa!=='undefined'){
        NaviRoleQa.configure(next,acl);
        NaviRoleQa.onNavigate(()=>{view='role-qa';display();el('roleQaTitle').focus();NaviRoleQa.open();});
      }
      if(typeof NaviRolePreview!=='undefined')NaviRolePreview.configure(next);
      NaviWorkspace.configure(next,capabilities);
      NaviOrganization.configure(next,capabilities.organization===true);
      NaviProjects.configure(next,capabilities.projects===true);
      NaviCalendar.configure(next,capabilities.calendar===true,capabilities.meeting_permissions);
      NaviCollaboration.configure(next,capabilities.collaboration===true);NaviEngineering.configure(next,capabilities.engineering===true&&adminAgents);NaviBudgeter.configure(next);if(typeof NaviReviewReport!=='undefined')NaviReviewReport.configure(next);if(typeof NaviFairPay!=='undefined')NaviFairPay.configure(next,acl);el('hqEngineeringNav').hidden=!(capabilities.engineering===true&&adminAgents);el('hqEngineeringNav').textContent=NaviEngineering.title();
      enabled=capabilities.tasks===true;reportsEnabled=capabilities.task_reports===true;roleDelegationEnabled=capabilities.task_role_delegation===true;el('taskScopeLabel').hidden=!reportsEnabled;if(!reportsEnabled)el('taskScope').value='own';el('taskComposer').hidden=el('taskScope').value==='reports';el('hqHome').hidden=!enabled;
      if(view==='files'&&!capabilities.private_files || view==='reporting'&&!capabilities.reporting || view==='notifications'&&!capabilities.notifications&&!capabilities.collaboration)view='analytics';
      if(landing&&capabilities.engineering===true&&adminAgents){view='engineering';landing=false;}
      else if(landing)landing=false;
      if(view==='engineering'&&(capabilities.engineering!==true||!adminAgents) || view==='map'&&agentSite || view==='live'&&agentSite || view==='company-calendar'&&agentSite || view==='role-qa'&&acl.flags.role_qa!==true || view==='agent-connect'&&capabilities.agent_connect!==true || view==='preview-board'&&capabilities.agent_connect!==true || view==='budgeter'&&!NaviBudgeter.allowed(next) || view==='review-report'&&!(typeof NaviReviewReport!=='undefined'&&NaviReviewReport.allowed(next)) || view==='fair-pay'&&!(typeof NaviFairPay!=='undefined'&&NaviFairPay.allowed(next,acl)) || view==='marketing'&&!next.workspaces.includes('marketing') || view==='collaboration'&&capabilities.collaboration!==true || view==='tasks'&&!enabled || view==='organization'&&capabilities.organization!==true || view==='projects'&&capabilities.projects!==true || view==='calendar'&&capabilities.calendar!==true)view=agentSite&&adminAgents?'engineering':'today';display();
      if(view==='engineering')await NaviEngineering.open();
      if(view==='budgeter')await NaviBudgeter.load();
      if(view==='review-report'&&typeof NaviReviewReport!=='undefined')await NaviReviewReport.load();
      if(view==='fair-pay'&&typeof NaviFairPay!=='undefined')await NaviFairPay.load();
      if(view==='today')await NaviToday.open();
      if(view==='company-calendar'&&typeof NaviCompanyCalendar!=='undefined')NaviCompanyCalendar.open();
      if(view==='live'&&typeof NaviLive!=='undefined')await NaviLive.open();
      if(view==='map'&&typeof NaviMap!=='undefined')await NaviMap.open();
      if(view==='role-qa'&&typeof NaviRoleQa!=='undefined')NaviRoleQa.open();
      if(typeof NaviRoleQa!=='undefined'&&acl.flags.role_qa===true&&!agentSite)NaviRoleQa.showLoginInbox();
      if(view==='marketing')await NaviMarketing.open();
      if(view==='team')await NaviTeam.open();
      if(view==='agent-connect')await NaviAgentConnect.load();
      if(view==='preview-board')await NaviPreviewBoard.load();
      if(view==='tasks')await load();
      if(view==='organization')await NaviOrganization.load();
    } catch(error) {
      if(!valid(ticket,id))return;
      if(error.status===401 || error.status===403){failed(error);return;}
      el('workspaceAvailability').hidden=false;
      el('workspaceAvailabilitySummary').textContent='Workspace availability could not be checked';
      el('workspaceAvailabilityList').replaceChildren(node('li','Staff features could not be loaded. Your analytics access is unchanged. Retry to check the backend connection.'));
      // An older or disabled backend keeps the original dashboard usable.
      NaviToday.reset();NaviMarketing.reset();NaviTeam.reset();
      if(typeof NaviMap!=='undefined')NaviMap.reset();
      if(typeof NaviLive!=='undefined')NaviLive.reset();
      if(typeof NaviAgentConnect!=='undefined')NaviAgentConnect.reset();
      if(typeof NaviPreviewBoard!=='undefined')NaviPreviewBoard.reset();
      if(typeof NaviDashboardStrip!=='undefined')NaviDashboardStrip.reset();
      if(typeof NaviRoleQa!=='undefined')NaviRoleQa.reset();
      if(typeof NaviRolePreview!=='undefined')NaviRolePreview.reset();
      NaviOrganization.reset();NaviProjects.reset();NaviCalendar.reset();
      if(typeof NaviCompanyCalendar!=='undefined')NaviCompanyCalendar.reset();
      NaviCollaboration.reset();NaviWorkspace.reset();NaviEngineering.reset();
      if(typeof NaviBudgeter!=='undefined')NaviBudgeter.reset();
      if(typeof NaviReviewReport!=='undefined')NaviReviewReport.reset();
      if(typeof NaviFairPay!=='undefined')NaviFairPay.reset();
      enabled=false;el('hqHome').hidden=true;el('hqEngineeringNav').hidden=true;view='analytics';display();
    }
  }
  el('workspaceRetry').addEventListener('click',()=>{if(person)refresh();});
  el('staffMoreToggle').addEventListener('click',()=>{const open=el('hqSidebar').classList.toggle('more-open');el('staffMoreToggle').setAttribute('aria-expanded',String(open));});
  el('staffTaskbarToggle').addEventListener('click',()=>applyTaskbar(!el('hqSidebar').classList.contains('taskbar-compact')));
  initTaskbar();
  window.addEventListener('resize',()=>{if(innerWidth>900)closeMore();});
  function formOptions() {
    const form=el('taskForm'),selected=form.elements.department.value;
    form.elements.department.replaceChildren(...(person.departments || person.workspaces).map(key=>{const o=node('option',labels[key]);o.value=key;return o;}));
    if((person.departments || person.workspaces).includes(selected))form.elements.department.value=selected;
    assignees();
  }
  function assignees() {
    const form=el('taskForm'),department=form.elements.department.value,selected=form.elements.assignee_id.value;
    const options=people.filter(p=>(p.departments || p.workspaces).includes(department)).map(p=>{
      const o=node('option',p.user_id===person.user_id?'Me':`${p.display_name || p.title} · ${p.title}`);o.value=p.user_id;return o;
    });
    // Marketing leads (and owner) may also assign to December-plan / creative roles.
    if(department==='marketing'&&(roleDelegationEnabled||NaviMarketingOrg.canDelegate(person))){
      for(const role of NaviMarketingOrg.delegatableRoles(person)){
        const o=node('option',`Role · ${role.title}`);o.value=NaviMarketingOrg.assigneeRoleValue(role.id);options.push(o);
      }
    }
    form.elements.assignee_id.replaceChildren(...options);
    if([...form.elements.assignee_id.options].some(o=>o.value===selected))form.elements.assignee_id.value=selected;
  }
  function resolveAssignee(raw){
    const role=NaviMarketingOrg.parseAssigneeRole(raw);
    if(!role)return {assignee_id:raw,assignee_role:null};
    const holder=people.find(p=>{
      const match=NaviMarketingOrg.matchDirectoryPerson(p)||NaviMarketingOrg.personForSeat(p.seat)||NaviMarketingOrg.personForCampaign(p.campaign);
      return match?.role_id===role.id || (role.held_by_role&&match?.role_id===role.held_by_role);
    });
    return {assignee_id:holder?.user_id||person.user_id,assignee_role:role.id};
  }
  function render() {
    const filter=el('taskFilter').value,visible=rows.filter(r=>filter==='all'||(filter==='open'?r.status!=='done':r.status==='done'));
    el('taskList').replaceChildren();
    el('taskCount').textContent=`${visible.length} shown · ${rows.length} loaded · ${rows.filter(r=>r.status==='done').length} completed · ${rows.filter(r=>r.status!=='done').length} open on this page`;
    el('taskPage').textContent=`Page ${offset/50+1}`;el('taskPrevious').disabled=loading||offset===0;el('taskNext').disabled=loading||!hasMore||offset>=10000;
    if(!visible.length)el('taskList').append(node('p',rows.length?'No loaded tasks match this filter.':el('taskScope').value==='reports'?'No marketing tasks in your current reporting scope on this page.':'No tasks on this page. Create one to get started.','empty-state'));
    for(const row of visible) {
      const article=document.createElement('article');article.className='task-card';
      const reporting=el('taskScope').value==='reports';
      const roleLabel=row.assignee_role&&NaviMarketingOrg.role(row.assignee_role)?.title;
      const who=reporting?(row.assignee_name || 'Marketing teammate'):roleLabel?`Role · ${roleLabel}`:row.assignee_id===person.user_id?'Assigned to you':'Created by you';
      const heading=node('h3',row.title),meta=node('p',`${labels[row.department]} · ${who}${row.priority==='high'?' · High priority':''}`,'task-meta');
      article.append(heading,meta);
      if(row.due_at){const time=document.createElement('time');time.dateTime=row.due_at;time.textContent=`Due ${new Date(row.due_at).toLocaleString()}`;article.append(time);}
      if(reporting){article.append(node('p',({todo:'To do',in_progress:'In progress',done:'Done'})[row.status]));el('taskList').append(article);continue;}
      const label=node('label','Status'),select=document.createElement('select');select.setAttribute('aria-label',`Status for ${row.title}`);
      for(const [value,title] of [['todo','To do'],['in_progress','In progress'],['done','Done']]){const option=node('option',title);option.value=value;select.append(option);}
      select.value=row.status;select.disabled=mutating||Date.now()<cooldownUntil;select.addEventListener('change',()=>change(row,select.value));label.append(select);article.append(label);el('taskList').append(article);
    }
  }
  async function load() {
    if(!enabled||!person||loading||mutating||document.hidden)return;
    loading=true;const ticket=epoch,id=person.user_id,seq=++requestNumber;
    el('taskStatus').textContent='Loading your tasks…';el('taskRefresh').disabled=true;
    try {
      const [page,colleagues]=await Promise.all([request(`/api/staff/hq/${el('taskScope').value==='reports'?'task-reports':'tasks'}?offset=${offset}&limit=50`),el('taskScope').value==='reports'?Promise.resolve([]):request('/api/staff/hq/people')]);
      if(!valid(ticket,id)||seq!==requestNumber||view!=='tasks')return;
      rows=page.items;people=colleagues;hasMore=page.has_more;
      formOptions();el('taskCoverage').textContent=`${page.coverage} Source: HQ task records · Read ${new Date(page.read_at).toLocaleString()}. This page is not an employee performance score.`;
      el('taskStatus').textContent='Tasks updated.';render();
    } catch(error) {
      if(!valid(ticket,id)||seq!==requestNumber)return;
      rows=[];hasMore=false;el('taskList').replaceChildren();el('taskCoverage').replaceChildren();el('taskCount').replaceChildren();el('taskPage').replaceChildren();el('taskStatus').textContent=error.message;
      if(error.status===401||error.status===403)failed(error);
    } finally {if(valid(ticket,id)&&seq===requestNumber){loading=false;el('taskRefresh').disabled=false;el('taskPrevious').disabled=offset===0;el('taskNext').disabled=!hasMore||offset>=10000;}writeState();}
  }
  function writeState(){
    const seconds=Math.max(0,Math.ceil((cooldownUntil-Date.now())/1000)),button=el('taskForm').querySelector('button');
    button.disabled=mutating||seconds>0;button.textContent=seconds?`Try again in ${seconds}s`:'Create task';
    for(const select of el('taskList').querySelectorAll('select'))select.disabled=mutating||seconds>0;
    if(!seconds)clearInterval(cooldownTimer);
  }
  function busy(value){mutating=value;for(const control of el('hqTasks').querySelectorAll('button,input,select'))control.disabled=value;if(!value){el('taskPrevious').disabled=offset===0;el('taskNext').disabled=!hasMore||offset>=10000;}writeState();}
  async function mutate(path,method,body) {
    if(mutating||!person||Date.now()<cooldownUntil)return false;
    const ticket=epoch,id=person.user_id;busy(true);
    try {
      await request(path,{method,headers:{'X-Navi-HQ':'1'},body:JSON.stringify(body)});
      if(!valid(ticket,id))return false;
      el('taskStatus').textContent='Saved.';return true;
    } catch(error) {
      if(valid(ticket,id)){if(error.status===429){cooldownUntil=Date.now()+error.retryAfter*1000;clearInterval(cooldownTimer);cooldownTimer=setInterval(writeState,250);}
      el('taskStatus').textContent=error.status===409?'This task changed. Refresh tasks before trying again.':error.message;if(error.status===401||error.status===403)failed(error);}
      return false;
    } finally {if(valid(ticket,id))busy(false);}
  }
  async function change(row,status) {if(await mutate(`/api/staff/hq/tasks/${encodeURIComponent(row.id)}`,'PATCH',{status,version:row.version}))await load();else if(person)render();}
  el('hqEngineeringNav').addEventListener('click',()=>{view='engineering';display();el('engineeringTitle').focus();NaviEngineering.open();});
  el('hqBudgeterNav').addEventListener('click',()=>{if(!NaviBudgeter.allowed(viewer()))return;view='budgeter';display();el('budgeterTitle').focus();NaviBudgeter.load();});
  el('hqReviewReportNav')?.addEventListener('click',()=>{if(typeof NaviReviewReport==='undefined'||!NaviReviewReport.allowed(viewer()))return;view='review-report';display();el('reviewReportTitle').focus();NaviReviewReport.load();});
  el('hqProjectsNav').addEventListener('click',()=>{view='projects';display();el('projectTitle').focus();NaviProjects.open();});
  el('hqOrganization').addEventListener('click',()=>{view='organization';display();el('directoryTitle').focus();NaviOrganization.load();});
  el('hqTodayNav').addEventListener('click',()=>{view='today';display();el('todayTitle').focus();NaviToday.open();});
  el('hqCompanyCalendarNav').addEventListener('click',()=>{if(!person||agentSite)return;view='company-calendar';display();el('companyCalendarTitle').focus();if(typeof NaviCompanyCalendar!=='undefined')NaviCompanyCalendar.open();});
  el('hqLiveNav').addEventListener('click',()=>{if(!person||agentSite)return;view='live';display();el('liveTitle').focus();if(typeof NaviLive!=='undefined')NaviLive.open();});
  el('hqMapNav').addEventListener('click',()=>{if(!person||agentSite)return;view='map';display();el('mapTitle').focus();if(typeof NaviMap!=='undefined')NaviMap.open();});
  el('hqRoleQaNav').addEventListener('click',()=>{view='role-qa';display();el('roleQaTitle').focus();if(typeof NaviRoleQa!=='undefined'){NaviRoleQa.open();NaviRoleQa.toggleAgent({navigate:false});}});
  el('hqMarketingNav').addEventListener('click',()=>{if(!viewer()?.workspaces.includes('marketing'))return;view='marketing';display();el('marketingTitle').focus();NaviMarketing.open();});
  el('hqFairPayNav')?.addEventListener('click',()=>{if(typeof NaviFairPay==='undefined'||!NaviFairPay.allowed(viewer()))return;view='fair-pay';display();el('fairPayTitle').focus();NaviFairPay.load();});
  el('hqTeamNav').addEventListener('click',()=>{view='team';display();el('teamTitle').focus();NaviTeam.open();});
  el('hqAgentConnectNav').addEventListener('click',()=>{view='agent-connect';display();el('agentConnectTitle').focus();NaviAgentConnect.load();});
  el('hqPreviewBoardNav').addEventListener('click',()=>{view='preview-board';display();el('previewBoardTitle').focus();NaviPreviewBoard.load();});
  el('hqHome').addEventListener('click',()=>{if(!enabled)return;view='tasks';display();el('taskTitle').focus();load();});
  el('hqCollaborationNav').addEventListener('click',()=>{view='collaboration';display();el('collaborationTitle').focus();NaviCollaboration.open();});
  for(const [id,name] of [['hqFilesNav','files'],['hqReportingNav','reporting'],['hqNotificationsNav','notifications']])el(id).addEventListener('click',()=>{view=name;display();NaviWorkspace.open(name);});
  el('hqCalendarNav').addEventListener('click',()=>{view='calendar';display();NaviCalendar.open();});
  el('hqAnalytics').addEventListener('click',showAnalytics);
  el('taskScope').addEventListener('change',()=>{if(!reportsEnabled)el('taskScope').value='own';requestNumber++;loading=false;rows=[];offset=0;hasMore=false;el('taskComposer').hidden=el('taskScope').value==='reports';el('taskList').replaceChildren();el('taskCoverage').replaceChildren();load();});
  el('taskRefresh').addEventListener('click',load);el('taskFilter').addEventListener('change',render);
  el('taskForm').elements.department.addEventListener('change',assignees);
  el('taskPrevious').addEventListener('click',()=>{if(!loading&&!mutating){offset=Math.max(0,offset-50);load();}});
  el('taskNext').addEventListener('click',()=>{if(!loading&&!mutating&&hasMore){offset+=50;load();}});
  el('taskForm').addEventListener('submit',async event=>{
    event.preventDefault();if(mutating||loading||!enabled)return;
    const form=event.currentTarget,values=new FormData(form);
    const due=values.get('due_at');
    const parsed=due?new Date(due):null;
    if(parsed){const parts=String(due).split(/[-T:]/).map(Number);if(!Number.isFinite(parsed.getTime())||[parsed.getFullYear(),parsed.getMonth()+1,parsed.getDate(),parsed.getHours(),parsed.getMinutes()].some((v,i)=>v!==parts[i])){el('taskStatus').textContent='Choose a valid local date and time.';return;}}
    const resolved=resolveAssignee(String(values.get('assignee_id')));
    const body={title:String(values.get('title')).trim(),department:values.get('department'),assignee_id:resolved.assignee_id,priority:values.get('priority'),due_at:parsed?parsed.toISOString():null};
    if(resolved.assignee_role&&(roleDelegationEnabled||NaviMarketingOrg.canDelegate(person)))body.assignee_role=resolved.assignee_role;
    const fingerprint=JSON.stringify(body);
    if(!pendingCreate||pendingCreate.fingerprint!==fingerprint)pendingCreate={fingerprint,id:crypto.randomUUID()};
    if(await mutate('/api/staff/hq/tasks','POST',{...body,request_id:pendingCreate.id})){pendingCreate=null;form.reset();el('taskComposer').open=false;formOptions();offset=0;await load();}
  });
  return {configure,reset,showAnalytics,applyRolePreview,clearRolePreview};
})();
