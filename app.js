/* Staff-session dashboard. Never persists credentials or personal data in browser storage. */
'use strict';
// Older phone browsers lack crypto.randomUUID, which every staff form uses to
// label a request; without it, sending did nothing. The same random version-4 ID.
if (window.crypto && !crypto.randomUUID) crypto.randomUUID = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const $ = id => document.getElementById(id);
let principal = null, workspace = null;
let offset = 0, timer, busy = false, selectedUser = null, generation = 0, activityGeneration = 0;
const date = value => value ? new Date(value).toLocaleString('en-US', {timeZone:'America/Chicago'}) : 'Not supplied';
function text(tag, value) {const node = document.createElement(tag); node.textContent = value; return node;}
async function request(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(path, {...options, signal:controller.signal, credentials:'include', cache:'no-store', headers:{'Content-Type':options.body instanceof Blob?'application/octet-stream':'application/json',...options.headers}});
    // Infrastructure can return an HTML 403. It is not a staff-role decision.
    if (options.responseType!=='blob' && response.status !== 204 && !response.headers.get('content-type')?.includes('application/json')) throw new Error('The dashboard cannot reach the backend. Retry the connection.');
    if (!response.ok) {
      // A conflict or a rejected form says why in plain words (for example,
      // "That looks like a key"); other failures keep their general message.
      let reason = null;
      if (response.status === 409 || response.status === 422) {
        const body = await response.json().catch(() => null);
        const detail = Array.isArray(body?.detail) ? body.detail[0]?.msg : body?.detail;
        if (typeof detail === 'string' && detail) reason = detail.replace(/^Value error, /, '').slice(0, 300);
      }
      const error = new Error(reason || (response.status === 401 ? (path === '/api/auth/login' ? 'Email, phone or password is incorrect.' : 'Sign in to continue.') : response.status === 403 ? 'This account does not have staff access.' : response.status === 429 ? 'Too many attempts. Please wait before trying again.' : response.status === 404 ? 'This data endpoint or account is not available.' : 'Data is unavailable. Please try again.'));
      error.status = response.status;
      error.retryAfter = Math.max(1, Number(response.headers.get('Retry-After')) || 60);
      throw error;
    }
    return response.status === 204 ? null : options.responseType==='blob'?await response.blob():await response.json();
  } catch (error) {
    if (error.status || error.message === 'The dashboard cannot reach the backend. Retry the connection.') throw error;
    throw new Error('The dashboard cannot reach the backend. Retry the connection.');
  } finally { clearTimeout(timeout); }
}
function clearData() {NaviHQ.reset(); generation++; activityGeneration++; clearInterval(timer); selectedUser=null; for (const id of ['metrics','sources','users','activityItems','activityPerson','activityCoverage','freshness','coverage','page','departments','departmentPanel']) $(id).replaceChildren(); $('activity').hidden=true; $('dashboard').hidden=true; $('dataWorkspace').hidden=true; $('departmentPanel').hidden=true; principal=null;}
function failed(error) {clearData(); $('status').textContent=error.message; $('login').hidden=false; $('retryConnection').hidden=Boolean(error.status && error.status < 500);}
function renderOverview(data) {
  $('freshness').textContent=`Read ${date(data.read_at)} CDT/CST · source: live backend records`;
  $('coverage').textContent=data.coverage;
  $('metrics').replaceChildren();
  for (const [label,key] of [['Current accounts','accounts'],['Created today (Chicago)','accounts_created_today'],['Accounts with email','accounts_with_email'],['Retained saves','current_saves'],['Retained plans','current_plans']]) {const card=text('div','');card.className='metric';card.append(text('strong',data[key].toLocaleString()),text('span',label));$('metrics').append(card);}
  $('sources').replaceChildren(...data.survey_sources.map(row=>text('p',`${row.source}: ${row.accounts}`)));
  if(!data.survey_sources.length)$('sources').append(text('p','No source answers recorded yet.'));
}
function renderUsers(data) {
  $('users').replaceChildren();
  // Each cell carries its column name, so a phone can show a row as a stacked card.
  const columns=['Person','Email','Created','Verification','Source / code','Activity'];
  for(const person of data.items){const row=document.createElement('tr');const values=[person.name || person.username || 'Unnamed account',person.email || 'No email',date(person.created_at),`Email: ${person.email_verified_at ? 'verified' : 'unverified'} · Phone: ${person.phone_verified_at ? 'verified' : 'unverified'}`,`${person.heard_from || 'Unanswered'} / ${person.referral_code || 'No code'}`];values.forEach((value,i)=>{const cell=text('td',value);cell.dataset.label=columns[i];row.append(cell);});const cell=document.createElement('td'), button=text('button','View');cell.dataset.label=columns[5];button.setAttribute('aria-label',`View activity for ${values[0]}`);button.addEventListener('click',()=>showActivity(person.id));cell.append(button);row.append(cell);$('users').append(row);}
  if(!data.items.length){const row=document.createElement('tr'),cell=text('td','No accounts on this page.');cell.colSpan=6;row.append(cell);$('users').append(row);}
  $('page').textContent=`Page ${offset/50+1}`;$('previous').disabled=offset===0;$('next').disabled=!data.has_more || offset>=10000;
}
async function showActivity(id) {
  const current=generation, selection=++activityGeneration;
  selectedUser=id;
  try {
    const data=await request(`/api/staff/data/users/${encodeURIComponent(id)}`);
    if(current!==generation || selection!==activityGeneration)return;
    $('activityPerson').textContent=`${data.user.name || data.user.email || data.user.id} · Account ID ${data.user.id}`;
    $('activityCoverage').textContent=data.coverage+((data.saves_truncated||data.plans_truncated)?' More records exist beyond this limit.':'');
    const events=[...data.saves.map(s=>({at:s.created_at,label:`${s.intent} ${s.kind} · ${s.navi_id}`})),...data.plans.map(p=>({at:p.created_at,label:`Plan created · ${p.id}`}))].sort((a,b)=>new Date(b.at)-new Date(a.at));
    $('activityItems').replaceChildren(...events.map(e=>{const n=text('p',`${date(e.at)} — ${e.label}`);n.className='activity-row';return n;}));
    if(!events.length)$('activityItems').append(text('p','No retained saves or plans.'));
    $('activity').hidden=false;
  } catch(error) {if(current===generation && selection===activityGeneration)failed(error);}
}
let activeRefresh=null;
async function refresh() {
  if(busy || document.hidden)return;
  busy=true;
  const current=generation, ticket={};
  activeRefresh=ticket;
  $('refresh').disabled=true;
  $('retryConnection').hidden=true;
  try {
    const person=await request('/api/staff/me');
    if(current!==generation)return;
    if(principal && principal.seat!==person.seat){
      activityGeneration++;selectedUser=null;offset=0;
      for(const id of ['metrics','sources','users','activityItems','activityPerson','activityCoverage'])$(id).replaceChildren();
      $('activity').hidden=true;
    }
    principal=person;
    if(!person.workspaces.includes(workspace)) workspace=person.workspaces[0];
    renderNavigation();
    const allowedData=workspace==='data';
    $('dataWorkspace').hidden=!allowedData;
    $('dataCoverage').hidden=!allowedData;
    $('departmentPanel').hidden=false;
    const companyMoney=typeof NaviDashboardAcl!=='undefined'&&NaviDashboardAcl.canSeeCompanyWideMoney(person);
    if(allowedData){
      const [overview,people,campaigns]=await Promise.all([
        request('/api/staff/data/overview'),request(`/api/staff/data/users?offset=${offset}&limit=50`),
        request('/api/staff/data/campaigns')]);
      const revenue=companyMoney?await request('/api/staff/revenue'):null;
      if(current!==generation)return;
      renderOverview(overview);renderUsers(people);
      renderDataTools(campaigns,revenue);
    } else if(workspace==='board'&&!companyMoney){
      $('freshness').textContent='Company-wide money is limited to Ammar and the CFO.';
      const panel=$('departmentPanel');panel.replaceChildren();
      panel.append(text('p','Company-wide earnings, budgets, cost analysis, profits and payees are visible to Ammar and Shivam only. Marketing seats use personal + department income on Marketing.'));
    } else {
      const data=await request(workspace==='board'?'/api/staff/revenue':`/api/staff/${workspace}`);
      if(current!==generation)return;
      $('freshness').textContent=`Read ${date(data.read_at)}  /  refreshes every five minutes`;
      if(workspace==='marketing')renderMarketing(data);else if(workspace==='board')renderRevenue(data);else renderDevelopment(data);
    }
    $('login').hidden=true;$('dashboard').hidden=false;$('logout').hidden=false;
    $('status').textContent=`${person.title}  /  Department access verified.`;
    NaviHQ.configure(person);
    if(allowedData && selectedUser)await showActivity(selectedUser);
    if(current!==generation)return;
    clearInterval(timer);timer=setInterval(refresh,300000);
  } catch(error) {if(current===generation)failed(error);}
  finally {if(activeRefresh===ticket){busy=false;$('refresh').disabled=false;activeRefresh=null;}}
}
$('loginForm').addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('button');
  if(button.disabled)return;
  clearData();busy=false;offset=0;
  const current=generation;
  button.disabled=true;
  let limited=false;
  $('status').textContent='Signing in…';
  try {
    await request('/api/auth/login',{method:'POST',body:JSON.stringify({identifier:form.elements.identifier.value,password:form.elements.password.value})});
    form.elements.password.value='';
    if(current!==generation)return;
    $('logout').hidden=false;
    await refresh();
  } catch(error) {
    if(current!==generation)return;
    failed(error);
    if(error.status===429){
      limited=true;
      const deadline=Date.now()+error.retryAfter*1000;
      const countdown=setInterval(()=>{
        const seconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));
        button.textContent=seconds ? `Try again in ${seconds}s` : 'Sign in';
        if(!seconds){clearInterval(countdown);button.disabled=false;}
      },250);
    }
  } finally {form.elements.password.value='';if(!limited)button.disabled=false;}
});
$('logout').addEventListener('click',async()=>{
  clearData();busy=false;
  $('logout').disabled=true;
  try {await request('/api/auth/logout',{method:'POST'});$('logout').hidden=true;$('status').textContent='Signed out.';}
  catch(error){$('status').textContent='Data cleared, but sign-out failed. Retry sign out.';}
  finally {$('logout').disabled=false;$('login').hidden=false;}
});
$('refresh').addEventListener('click',refresh);
$('retryConnection').addEventListener('click',refresh);
$('previous').addEventListener('click',()=>{if(!busy){offset=Math.max(0,offset-50);refresh();}});
$('next').addEventListener('click',()=>{if(!busy){offset+=50;refresh();}});
$('closeActivity').addEventListener('click',()=>{activityGeneration++;selectedUser=null;$('activity').hidden=true;$('activityItems').replaceChildren();$('activityPerson').textContent='';$('activityCoverage').textContent='';});
window.addEventListener('pagehide',clearData);
window.addEventListener('pageshow',event=>{if(event.persisted){busy=false;refresh();}});
if(location.protocol==='file:') {
  $('status').textContent='Open the secure dashboard to connect to LetsNavi.';
  $('localWarning').hidden=false;
} else refresh();
const workspaceLabels={board:'Leadership',development:'Engineering',marketing:'Marketing',data:'Data'};
function renderNavigation(){
  $('departments').hidden=principal.workspaces.length<=1;
  $('departments').replaceChildren(...principal.workspaces.map(key=>{
    const button=text('button',workspaceLabels[key]);button.type='button';
    button.setAttribute('aria-pressed',String(key===workspace));
    button.addEventListener('click',()=>{if(!busy && workspace!==key){
      NaviHQ.showAnalytics();generation++;activityGeneration++;selectedUser=null;offset=0;workspace=key;
      for(const id of ['metrics','sources','users','activityItems','activityPerson','activityCoverage','departmentPanel'])$(id).replaceChildren();
      $('activity').hidden=true;$('dataWorkspace').hidden=true;refresh();
    }});return button;
  }));
  $('workspaceTitle').textContent=workspaceLabels[workspace];
  const companyMoney=typeof NaviDashboardAcl!=='undefined'&&NaviDashboardAcl.canSeeCompanyWideMoney(principal);
  const marketingScope=typeof NaviDashboardAcl!=='undefined'?NaviDashboardAcl.moneyScope(principal):'none';
  $('workspaceDescription').textContent=({
    board:companyMoney?'Company money, with evidence and limits.':'Company-wide money is limited to Ammar and the CFO (Shivam).',
    development:'System health and engineering tools.',
    marketing:marketingScope==='combined_marketing'?'Combined marketing money and campaign results.':principal.campaign?'Your campaign, personal income, and department income.':'Marketing team performance for your lane.',
    data:companyMoney?'Account and acquisition evidence.':'Acquisition evidence for seats allowed on Data; company-wide revenue stays Ammar + CFO.',
  })[workspace];
}
function section(title,description){const node=document.createElement('section');node.append(text('h2',title));if(description)node.append(text('p',description));return node;}
function renderMarketing(data,container=$('departmentPanel')){
  container.replaceChildren();
  container.append(text('p',data.scope==='own'?'Only your campaign is included.':'Team and individual campaigns. Shared university codes belong to their team pools.'));
  for(const campaign of data.campaigns){
    const node=section(campaign.label);node.className='campaign-card';
    node.append(text('strong',campaign.code));
    const kit=typeof NaviMarketingQR==='undefined'?null:NaviMarketingQR[campaign.source];
    const validKit=kit && kit.code===campaign.code && (kit.link===campaign.link || kit.appLink===campaign.link);
    const shareLink=validKit ? (kit.appLink||kit.link) : campaign.link;
    const link=text('a','Open your marketing link');link.href=shareLink;link.target='_blank';link.rel='noopener noreferrer';node.append(link);
    const copy=text('button','Copy link');copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(shareLink);copy.textContent='Copied';}catch{copy.textContent='Select and copy the link below';}});node.append(copy,text('p',shareLink));
    if(validKit){
      const figure=document.createElement('figure');figure.className='campaign-qr';
      const image=document.createElement('img');image.src=`assets/qr/${encodeURIComponent(campaign.source)}.svg`;image.alt=`${campaign.label} QR code — opens the campaign link above`;image.width=220;image.height=220;
      const caption=text('figcaption',`Scan to open Navi. Referral code: ${campaign.code}.`);
      const downloads=document.createElement('div');downloads.className='qr-downloads';
      for(const [format,label] of [['png','Download PNG'],['svg','Download SVG (print)']]){
        const download=text('a',label);download.href=`assets/qr/${encodeURIComponent(campaign.source)}.${format}`;download.download=`letsnavi-${campaign.source}.${format}`;download.setAttribute('aria-label',`${label} for ${campaign.label}`);downloads.append(download);
      }
      const print=text('a','Print QR sheet');print.href=`qr-print.html?campaign=${encodeURIComponent(campaign.source)}`;print.target='_blank';print.rel='noopener noreferrer';print.setAttribute('aria-label',`Print QR sheet for ${campaign.label}`);downloads.append(print);
      figure.append(image,caption,downloads,text('p','Print at 75 mm or larger, keep the white border, and test a scan before distributing.'));node.append(figure);
    }else{node.append(text('p','A printable QR is not available for this link yet. Use the link above.'));}
    const metrics=document.createElement('div');metrics.className='metrics';
    for(const [label,value,verified,unverified] of [['Referral code signups',campaign.confirmed_signups,campaign.code_verified_signups,campaign.code_unverified_signups],['Link / QR signups',campaign.link_signups,campaign.link_verified_signups,campaign.link_unverified_signups],['Returning visitors',campaign.returning_visitors],['Attributed spend',campaign.attributed_spend_cents]]){const card=text('div','');card.className='metric';card.append(text('strong',value==null?'Not collected':String(value)),text('span',label));if(verified!=null&&unverified!=null)card.append(text('small',`Verified: ${verified} · Unverified: ${unverified}`));metrics.append(card);}
    node.append(metrics,text('p','Link / QR and referral code signups receive equal credit immediately. Email or phone verification changes the status, not the credit. Each account counts once.'));container.append(node);
  }
  const notice=text('p',data.coverage);notice.className='notice';container.append(notice);
}
function money(cents,currency){return new Intl.NumberFormat('en-US',{style:'currency',currency:currency.toUpperCase()}).format(cents/100);}
function renderRevenue(data,container=$('departmentPanel')){
  container.replaceChildren();container.append(text('h2','Recorded ticket payments'));
  if(!data.currencies.length)container.append(text('p','No qualifying ticket orders recorded. Actual company revenue is not verified by this source.'));
  for(const row of data.currencies){const node=section(row.currency.toUpperCase());node.className='campaign-card';
    for(const [label,key] of [['Customer spend','customer_spend_cents'],['Recorded Navi application fees','recorded_navi_fees_cents'],['Recorded full customer refunds','refunded_customer_cents'],['Refund obligations','refund_due_customer_cents']])node.append(text('p',`${label}: ${money(row[key],row.currency)}`));
    node.append(text('p',`${row.paid_orders} confirmed paid orders`));container.append(node);
  }
  const notice=text('p',data.coverage);notice.className='notice';container.append(notice,section('Revenue sources not connected',data.unavailable_streams.join('  /  ')));
}
function renderDevelopment(data){const container=$('departmentPanel');container.replaceChildren();
  const health=section('API worker health',data.coverage);health.className='department-card';
  const counts=document.createElement('div');counts.className='metrics';for(const [label,value] of [['Observed requests',data.requests_observed],['Server failures',data.server_failures]]){const card=text('div','');card.className='metric';card.append(text('strong',String(value)),text('span',label));counts.append(card);}health.append(text('p',`Since ${date(data.started_at)}`),counts);
  for(const row of data.failures)health.append(text('p',`${date(row.at)}  /  ${row.method} ${row.route}  /  ${row.status}  /  ${row.duration_ms} ms`));
  if(!data.failures.length)health.append(text('p','No server failures observed by this worker since startup.'));container.append(health);
  const tools=section('Engineering tools','Use your own GitHub and Railway permissions. These are links, not synchronized issue or log counts.');
  tools.className='department-card';
  for(const [label,url] of [['Bugs and issues','https://github.com/letsnavi/letsnavi_app/issues'],['Pull requests and reviews','https://github.com/letsnavi/letsnavi_app/pulls'],['Builds and checks','https://github.com/letsnavi/letsnavi_app/actions'],['Railway logs','https://railway.com/project/69d3342f-0f8d-4339-824f-6e2a9db23a1a']]){const link=text('a',label);link.href=url;link.target='_blank';link.rel='noopener noreferrer';tools.append(link);}container.append(tools);
}
function renderDataTools(campaigns,revenue){const container=$('departmentPanel');container.replaceChildren();
  const buttons=document.createElement('div');buttons.className='toolbar';
  const report=text('button','Download current report');report.addEventListener('click',()=>{
    const payload={generated_at:new Date().toISOString(),timezone:'America/Chicago',definition:'staff-evidence-v1',campaigns,revenue:revenue||null,limits:'Stored snapshots only; company-wide revenue only when Ammar/CFO. No private account rows are exported.'};
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='navi-data-report.json';a.click();URL.revokeObjectURL(url);
  });buttons.append(report);container.append(buttons);
  const acquisition=document.createElement('details');acquisition.append(text('summary','Campaign and acquisition evidence'));const campaignBody=document.createElement('div');renderMarketing(campaigns,campaignBody);acquisition.append(campaignBody);container.append(acquisition);
  if(revenue){
    const financial=document.createElement('details');financial.append(text('summary','Company-wide revenue analysis'));const moneyBody=document.createElement('div');renderRevenue(revenue,moneyBody);financial.append(moneyBody);container.append(financial);
  }else{
    container.append(section('Company-wide revenue','Limited to Ammar and Shivam (CFO). Not shown on this seat.'));
  }
  container.append(section('Data health','Searches, icon impressions, clicks, session exits and verified visits are not instrumented in this dataset. Full funnels, retention, city demand and seasonal analysis cannot be inferred from current saves and plans. Use the coverage notes before reporting a metric.'));
}
document.addEventListener('visibilitychange',()=>{clearInterval(timer);if(!document.hidden){busy=false;generation++;refresh();}});
