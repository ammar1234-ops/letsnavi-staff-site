/* NAVI's agents (agents.letsnavi.com) and LETSNAVI VITALS (data.letsnavi.com).
 * Server-backed; no run data in browser storage.
 *
 * Conversation first (Ammar, 17 November 2026): five tabs, kept in the address
 * hash. Live shows the saved team state. Inbox lists what needs Ammar, each
 * with one next action. Agents is the
 * workroom: seats, the selected conversation and the selected job, three
 * columns on a wide screen and one focused screen at a time on a phone. Work
 * is every job, triaged. Vitals is a short read of the numbers; the full
 * analysis stays on data.letsnavi.com. */
'use strict';
const NaviEngineering = (() => {
  const el = id => document.getElementById(id);
  // Keep the floor in the same staff-authenticated page as the conversations.
  // No second agent runtime or separate session is created for the visual view.
  const floor = el('liveFloorTemplate').content;
  el('tabInbox').before(floor.querySelector('#tabLive'),floor.querySelector('#tabWatch'));
  el('paneInbox').before(floor.querySelector('#paneLive'),floor.querySelector('#paneWatch'));
  const base = '/api/staff/hq/engineering';
  // data.letsnavi.com is LETSNAVI VITALS; every other address shows the agents.
  const site = location.hostname.startsWith('data.') ? 'vitals' : 'agents';
  const titles = {
    ceo:'CEO', admin_progression_lead:'ADMIN PROGRESSION LEAD', admin_progression:'ADMIN PROGRESSION',
    review_lead:'LEAD OF REVIEW', brain_lead:'LEAD OF BRAIN', app_lead:'LEAD OF APP',
    advisor:'NAVI ADVISOR', reviewer:'TECHNICAL REVIEWER', security:'SECURITY', testing:'TESTING',
    review_progression_lead:'REVIEW PROGRESSION LEAD', review_progression:'REVIEW PROGRESSION',
    interpreter:'NAVI INTERPRETER', brain:'NAVI BRAIN & DATA', proficiency:'NAVI PROFICIENCY',
    data_fetch:'DATA FETCH', crawl:'CRAWL', scrape:'SCRAPE',
    brain_progression_lead:'BRAIN PROGRESSION LEAD', brain_progression:'BRAIN PROGRESSION',
    navi:'NAVI', social:'SOCIAL', money:'MONEY (former seat)', features:'FEATURES', design:'DESIGN',
    app_progression_lead:'APP PROGRESSION LEAD', app_progression:'APP PROGRESSION',
    budgeter:'BUDGETER', accountant:'ACCOUNTANT',
    money_progression_lead:'MONEY PROGRESSION LEAD', money_progression:'MONEY PROGRESSION',
  };
  // The team's departments (Ammar, 17 November 2026), and their rooms.
  const departments = [['admin','Admin'],['review','Review'],['brain','Brain'],['app','App'],['money','Money']];
  const tabs = ['live','watch','inbox','agents','work','vitals'];
  // Which department Watch shows ('all' for everyone), kept in the address:
  // #watch/app (Ammar, 18 November 2026: "a button to press to jump to the
  // agents department view only mode").
  let watching = 'app';
  const finished = ['completed','failed','stopped','interrupted'];
  const name = key => key === 'ammar' ? 'Ammar' : titles[key] || key;
  let enabled = false, person = null, agent = null, room = null, selected = null, timer = null, busy = false, generation = 0;
  let roster = [], jobs = [], runs = [], reviews = [], ceoThread = [], teamMessages = [], liveCheckedAt = null;
  let tab = 'live', query = '', ceoModel = null;
  const closed = new Set();
  function node(tag, value, className) {const item=document.createElement(tag);item.textContent=value;if(className)item.className=className;return item;}
  function link(url) {const a=node('a',url.replace('https://github.com/letsnavi/letsnavi_app/pull/','PR #'));a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
  function when(value) {
    if(!value)return 'never';
    const at=new Date(value),minutes=Math.round((Date.now()-at)/60000);
    if(minutes<1)return 'just now';
    if(minutes<60)return `${minutes} min ago`;
    return at.toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  }
  // How long a job ran, or has been running.
  function elapsed(run) {
    const end=finished.includes(run.status)?new Date(run.updated_at):new Date();
    const minutes=Math.max(0,Math.round((end-new Date(run.created_at))/60000));
    return minutes<60?`${minutes} min`:`${Math.floor(minutes/60)} h ${minutes%60} min`;
  }
  // A job's first line, without the "Message from X:" prefix agents add.
  function short(task, length=90) {
    const line=String(task||'').replace(/^Message from [^:]{1,40}:\s*/,'').split('\n')[0].trim();
    return line.length>length?`${line.slice(0,length-1)}…`:line||'Untitled job';
  }
  const prOf = run => run.handoff_detail?.pr||(run.checks||[]).find(item=>String(item).startsWith('https://github.com/'))||null;
  const prNumber = url => Number(String(url||'').match(/\/pull\/(\d+)$/)?.[1])||null;
  const ceoSeat = () => roster.find(row=>row.agent==='ceo');
  // Status words describe worker state and queued jobs.
  function stateLabel(row) {
    if(row.state==='working')return 'Working';
    if(row.state==='ready')return 'Connected, idle';
    if(row.state==='waiting')return `Waiting for pickup · ${row.queued} queued`;
    if(row.state==='offline')return row.queued?`Offline · ${row.queued} waiting`:'Offline';
    if(row.state==='needs_you')return 'Needs you';
    if(row.state==='held_by_ceo')return 'Held by the CEO';
    if(row.state==='former')return 'Former seat · read-only';
    if(row.state==='signed_out')return 'Signed out';
    return row.state;
  }
  function identity(row) {return row.verified_identity?'Own credential':'Shared worker, not verified';}
  function leave() {clearInterval(timer);timer=null;generation++;}
  function reset() {
    leave();enabled=false;person=null;agent=null;room=null;selected=null;roster=[];jobs=[];runs=[];reviews=[];ceoThread=[];teamMessages=[];liveCheckedAt=null;query='';ceoModel=null;closed.clear();drawn.clear();
    viewBoard=null;boardFor=null;
    opsData=null;opsReadAt=0;
    for(const id of ['liveOps','watchBoard','watchDepartments','watchSeats','watchStream','moneyBalance','liveHud','liveConnections','liveDepartments','liveActive','liveMessages','agentRoster','agentRecent','agentSessionList','engineeringLog','engineeringVitals','workEvidence','workUnresolved','workLinks','inboxList','workTriage','agentVitalsHeadline','agentVitalsMore','agentCurrentJob','registerAccounts','registerSeats','moneyHeadline','moneyProviders','moneyAgents'])el(id).replaceChildren();billing=null;editing=null;
    for(const id of ['engineeringStatus','engineeringVitalsStatus','agentMemory','agentNext','needsYouCount','ceoSummary','agentVitalsStatus','inboxCount','registerStatus','moneyPerChange','moneyBasis','liveCounts','liveReadAt'])el(id).textContent='';
    el('agentSearch').value='';el('agentCurrentJob').hidden=true;
    el('agentSession').hidden=true;el('agentPick').hidden=false;el('engineeringDetail').hidden=true;el('workEmpty').hidden=false;focus('list');
  }
  function configure(next, available) {
    if(person?.user_id!==next.user_id)reset();
    person=next;enabled=available;
    el('agentsView').hidden=site!=='agents';el('vitalsView').hidden=site!=='vitals';
  }
  function title() {return site==='vitals'?'LETSNAVI VITALS':'NAVI agents';}
  // Which of the workroom's three panes a phone shows: the seats, one
  // conversation, or one job. A wide screen shows all three.
  function focus(pane) {el('paneAgents').querySelector('.workroom').dataset.focus=pane;}
  function showTab(next, {write=true}={}) {
    const [key,detail]=String(next||'').split('/');
    if(key==='watch'&&detail&&(detail==='all'||departments.some(([k])=>k===detail)))watching=detail;
    tab=tabs.includes(key)?key:'live';
    for(const key of tabs) {
      const button=el(`tab${key[0].toUpperCase()}${key.slice(1)}`),pane=el(`pane${key[0].toUpperCase()}${key.slice(1)}`);
      button.setAttribute('aria-selected',String(key===tab));button.tabIndex=key===tab?0:-1;pane.hidden=key!==tab;
    }
    const address=tab==='watch'?`#watch/${watching}`:`#${tab}`;
    if(write&&site==='agents'&&location.hash!==address)history.replaceState(null,'',address);
    if(tab==='vitals')agentVitals();
    else draw();
  }
  // Jump-to links (Ammar, 18 November 2026: "a fast way to get to a current
  // session"): #job/<id> opens that job, #agent/<key> that agent's session,
  // #watch/<department> the department live. Anything else is a tab.
  async function route(hash) {
    const [key,value]=String(hash||'').replace(/^#/,'').split('/');
    if(key==='job'&&/^[\w-]{1,64}$/.test(value||'')) {
      try {const run=await request(`${base}/runs/${value}`);openJob(run);}
      catch(error){showTab('work');el('engineeringStatus').textContent=`That job could not be opened: ${error.message}`;}
      return;
    }
    if(key==='agent'&&roster.some(row=>row.agent===value)){openAgent(value);return;}
    showTab(hash.replace(/^#/,''),{write:false});
  }
  async function open() {
    if(!enabled)return;
    const ticket=++generation;
    if(site==='vitals'){await vitals();return;}
    const jump=/^#(job|agent)\//.test(location.hash);
    showTab(jump?'live':location.hash.slice(1),{write:false});
    await refresh(ticket);
    if(jump)await route(location.hash);
    clearInterval(timer);timer=setInterval(()=>{if(!document.hidden)refresh(ticket);},4000);
  }
  async function refresh(ticket=generation) {
    if(!enabled||ticket!==generation||busy)return;
    try {
      const [seats,page,prs,thread,messages]=await Promise.all([request(`${base}/agents`),request(`${base}/runs?limit=100`),request(`${base}/reviews`),request(`${base}/messages?with=ceo`),request(`${base}/messages`)]);
      if(ticket!==generation)return;
      roster=seats;runs=page.items||[];reviews=prs;ceoThread=thread;teamMessages=messages;liveCheckedAt=new Date();
      draw();
      if(tab==='watch'&&boardFor===watching)await loadBoard();
      if(agent||room)await session(ticket);
      if(selected)await detail(selected,ticket);
    } catch(error) {if(ticket===generation){el('engineeringStatus').textContent=error.message;el('liveReadAt').textContent=`Update failed: ${error.message}`;}}
  }
  function draw() {drawSummary();drawLive();drawWatch();drawRoster();drawInbox();drawWork();}
  // Watch (view only): one department's agents messaging each other, its
  // room, and its lead reaching other leads, oldest first, newest in view.
  // Nothing on this pane sends; each message opens the agent who sent it.
  // The View Board (Ammar, 18 November 2026): what Ammar pinned (rules and
  // plans, with progress) at the top, then what this department posted and
  // what others posted for it. Any staff seat reads it; only Ammar pins,
  // ticks a step or closes.
  let viewBoard=null,boardFor=null;
  async function loadBoard(key=watching) {
    try {
      const data=await request(`${base}/board?board=${key}`);
      if(key!==watching)return;
      viewBoard=data;boardFor=key;drawBoard();
    } catch(error){el('watchBoard').replaceChildren(node('p',`The View Board could not be read: ${error.message}`,'empty-state'));}
  }
  const kindWords={message:'Message',alert:'Alert',bug_fix:'Bug fix',proposal:'Proposal',update:'Update',plan:'Plan',rule:'Rule'};
  function drawBoard() {
    const box=el('watchBoard');if(!viewBoard)return;
    // Never rebuild under Ammar's typing in the pin form.
    if(box.querySelector('form:focus-within'))return;
    if(unchanged('board',boardFor,JSON.stringify(viewBoard))&&box.childElementCount)return;
    box.replaceChildren(node('h4','View Board'));
    const owner=person?.seat==='owner';
    const pinned=document.createElement('div');pinned.className='board-pinned';
    if(!viewBoard.pinned.length)pinned.append(node('p','Nothing pinned. Say "MAKE THIS A RULE" or "MAKE THIS PLAN" to the CEO, or pin one below.','empty-state'));
    for(const post of viewBoard.pinned) {
      const card=document.createElement('article');card.className=`board-pin board-${post.kind}`;card.id=`pin-${post.id.slice(0,8)}`;
      const done=post.steps.filter(step=>step.done).length;
      card.append(node('span',`📌 ${kindWords[post.kind]} · ${post.board==='all'?'every department':departments.find(([k])=>k===post.board)?.[1]||post.board} · ${post.id.slice(0,8)}`,'board-tag'),node('strong',post.title));
      if(post.body&&post.body!==post.title)card.append(node('p',post.body,'board-body'));
      if(post.steps.length) {
        const bar=document.createElement('div');bar.className='board-progress';bar.setAttribute('role','progressbar');bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(post.steps.length));bar.setAttribute('aria-valuenow',String(done));bar.setAttribute('aria-label',`${done} of ${post.steps.length} steps done`);
        const fill=document.createElement('span');fill.style.width=`${Math.round(done/post.steps.length*100)}%`;bar.append(fill);
        card.append(bar,node('span',`${done} of ${post.steps.length} steps done`,'board-count'));
        const list=document.createElement('ol');list.className='board-steps';
        post.steps.forEach((step,index)=>{
          const item=document.createElement('li');
          if(owner){const label=document.createElement('label');const check=document.createElement('input');check.type='checkbox';check.checked=step.done;check.addEventListener('change',()=>boardWrite(`/board/${post.id}/steps/${index+1}`,{done:check.checked}));label.append(check,node('span',step.text));item.append(label);}
          else item.append(node('span',`${step.done?'✓':'○'} ${step.text}`));
          if(step.done)item.className='done';list.append(item);
        });
        card.append(list);
      }
      if(owner){const close=node('button',`Close this ${post.kind}`);close.type='button';close.addEventListener('click',()=>boardWrite(`/board/${post.id}/close`,{}));card.append(close);}
      pinned.append(card);
    }
    box.append(pinned);
    const posts=document.createElement('div');posts.className='board-posts';
    if(!viewBoard.posts.length)posts.append(node('p','No posts on this board yet.','empty-state'));
    for(const item of viewBoard.posts) {
      const card=document.createElement('article');card.className=`board-post board-${item.kind}`;
      const from=departments.find(([k])=>k===item.board)?.[1]||item.board;
      const to=item.for_department?item.for_department==='all'?'everyone':departments.find(([k])=>k===item.for_department)?.[1]||item.for_department:null;
      card.append(node('span',`${kindWords[item.kind]||item.kind} · ${name(item.author)} (${from})${to?` → ${to}`:''} · ${when(item.created_at)}`,'board-tag'),node('p',item.body,'board-body'));
      posts.append(card);
    }
    box.append(posts);
    if(owner) {
      const details=document.createElement('details');details.className='board-pin-form';
      details.append(node('summary','Pin a rule or plan'));
      const form=document.createElement('form');form.id='boardPinForm';
      form.innerHTML='<label>Kind <select name="kind"><option value="rule">Rule</option><option value="plan">Plan</option></select></label><label>Board <select name="board"></select></label><label>Title <input name="title" required maxlength="200"></label><label>Plan steps, one per line <textarea name="steps" rows="3" maxlength="4000"></textarea></label><button type="submit">Pin to the top</button>';
      for(const [key,label] of [['all','Every department'],...departments]){const option=node('option',label);option.value=key;if(key===watching)option.selected=true;form.elements.board.append(option);}
      form.addEventListener('submit',async event=>{
        event.preventDefault();const values=Object.fromEntries(new FormData(form));
        const steps=values.kind==='plan'?String(values.steps||'').split(/\r?\n/).map(line=>line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/,'').trim()).filter(Boolean).slice(0,20).map(text=>({text})):[];
        if(await boardWrite('/board/pins',{kind:values.kind,board:values.board,title:values.title,body:values.title,steps}))form.reset();
      });
      details.append(form);box.append(details);
    }
  }
  async function boardWrite(path,body) {
    try{await post(path,body);el('engineeringStatus').textContent='Saved to the View Board.';drawn.delete('board');if(el('watchBoard').contains(document.activeElement))document.activeElement.blur();await loadBoard();return true;}
    catch(error){el('engineeringStatus').textContent=error.message;return false;}
  }
  function drawWatch() {
    if(tab!=='watch')return;
    if(boardFor!==watching){boardFor=watching;viewBoard=null;el('watchBoard').replaceChildren(node('p','Reading the View Board…','empty-state'));loadBoard();}
    else drawBoard();
    const label=watching==='all'?'Everyone':departments.find(([key])=>key===watching)?.[1]||watching;
    el('watchTitle').textContent=watching==='all'?'The whole team, live':`${label} department, live`;
    el('watchReadAt').textContent=liveCheckedAt?`Updated ${when(liveCheckedAt)}`:'Reading…';
    const deptOf=key=>roster.find(row=>row.agent===key)?.department||(key==='ammar'?'admin':null);
    const ours=message=>watching==='all'||message.room===watching||deptOf(message.sender)===watching||deptOf(message.recipient)===watching;
    const stream=teamMessages.filter(ours).slice().reverse();
    const members=roster.filter(row=>row.state!=='former'&&(watching==='all'||row.department===watching));
    if(unchanged('watch',watching,stream.map(message=>message.id),members.map(row=>[row.agent,row.state,row.queued,row.last_run_id]))&&el('watchStream').childElementCount)return;
    const chips=el('watchDepartments');chips.replaceChildren();
    for(const [key,name] of [...departments,['all','Everyone']]) {
      const chip=node('a',name,'watch-chip');chip.href=`#watch/${key}`;
      if(key===watching)chip.setAttribute('aria-current','page');
      chips.append(chip);
    }
    const seats=el('watchSeats');seats.replaceChildren();
    for(const row of members) {
      const run=runs.find(item=>item.agent===row.agent&&item.status==='running');
      const seat=node('a','',`watch-seat live-${row.state}`);seat.href=`#agent/${row.agent}`;seat.dataset.department=row.department;
      const mark=node('span',initials(row.title),'live-avatar');mark.setAttribute('aria-hidden','true');
      const words=document.createElement('span');words.append(node('strong',row.title),node('span',run?`Working: ${short(run.task,60)}`:stateLabel(row),'watch-seat-state'));
      seat.append(mark,words);seats.append(seat);
    }
    const list=el('watchStream'),before=list.childElementCount;list.replaceChildren();
    if(!stream.length)list.append(node('p',`No messages in the ${label} department yet.`,'empty-state'));
    for(const message of stream) {
      const from=deptOf(message.sender),to=message.recipient?deptOf(message.recipient):message.room;
      const across=Boolean(message.recipient&&from&&to&&from!==to);
      const target=message.recipient?name(message.recipient):`${departments.find(([key])=>key===message.room)?.[1]||message.room||'Team'} room`;
      const card=document.createElement('article');card.className=`watch-message${across?' watch-across':''}${message.room?' watch-room':''}`;
      const turn=answer(`${name(message.sender)} → ${target}${across?' · across departments':''}`,message.text,message.created_at);
      turn.querySelector('.chat-mark').textContent=initials(name(message.sender));turn.querySelector('.chat-mark').classList.add('watch-mark');
      const jump=node('a',`Open ${name(message.sender)}`,'watch-jump');jump.href=`#agent/${message.sender==='ammar'?'ceo':message.sender}`;
      turn.chatBody.insertBefore(jump,turn.chatTime);card.append(turn);list.append(card);
    }
    // Follow the conversation as it grows, the way a chat does.
    if(list.childElementCount!==before)list.lastElementChild?.scrollIntoView?.({block:'nearest'});
  }
  // The page refreshes every 4 seconds. Rebuilding a list that hasn't changed
  // replaces the button under Ammar's finger and loses his tap on a phone, so
  // each list is rebuilt only when its content (or the minute) changes.
  const drawn=new Map();
  function unchanged(key,...parts) {
    const signature=JSON.stringify([Math.floor(Date.now()/60000),...parts]);
    if(drawn.get(key)===signature)return true;
    drawn.set(key,signature);return false;
  }
  const runSignature=()=>runs.map(run=>[run.id,run.status,run.updated_at,run.needs_you]);
  function drawSummary() {
    const waiting=roster.filter(row=>row.state==='needs_you').length;
    el('needsYouCount').textContent=waiting?`${waiting} need${waiting===1?'s':''} you`:'';
    el('needsYouCount').hidden=!waiting;
    const ceo=ceoSeat();
    el('ceoSummary').textContent=ceo?`CEO: ${stateLabel(ceo)}${waiting?' ·':''}`:'';
  }
  // Hermes HUD's useful signal is concrete activity and usage. Claw3D's
  // useful signal is spatial presence. Both come from HQ's saved runs here,
  // so the floor never creates a second agent or claims one is working.
  function drawLive() {
    if(tab!=='live')return;
    el('liveReadAt').textContent=liveCheckedAt?`Updated ${when(liveCheckedAt)}`:'Reading worker state…';
    const seats=roster.filter(row=>row.state!=='former');
    const working=seats.filter(row=>row.state==='working').length;
    const queued=seats.reduce((total,row)=>total+row.queued,0);
    const needs=seats.filter(row=>row.state==='needs_you').length;
    el('liveCounts').textContent=`${working} working · ${queued} queued · ${needs} need you`;
    drawHud(seats);
    loadOps();
    const newest=key=>runs.find(run=>run.agent===key&&run.status==='running')||runs.find(run=>run.agent===key&&run.status==='queued')||runs.find(run=>run.agent===key);
    const handoffs=teamMessages.filter(message=>Date.now()-new Date(message.created_at)<5*60000);
    const recent=new Set(handoffs.flatMap(message=>[message.sender,message.recipient]));
    if(!unchanged('live',seats.map(row=>[row.agent,row.state,row.queued,row.last_run_id]),runs.map(run=>[run.id,run.status,run.branch,run.verified_tools]),teamMessages.map(message=>message.id))) {
      const connections=el('liveConnections');connections.replaceChildren();
      if(!handoffs.length)connections.append(node('span','No team message in the last five minutes.','live-no-connection'));
      for(const message of handoffs.slice(0,3)) {
        const target=message.recipient?name(message.recipient):`${departments.find(([key])=>key===message.room)?.[1]||message.room||'Team'} room`;
        const edge=node('span',`${name(message.sender)} → ${target}`,'live-connection');
        edge.setAttribute('title',short(message.text,160));connections.append(edge);
      }
      const floor=el('liveDepartments');floor.replaceChildren();
      for(const [key,label] of departments) {
        const members=seats.filter(row=>row.department===key);
        const room=document.createElement('section');room.className='live-room';room.dataset.department=key;
        const heading=node('h4',label);const count=node('span',`${members.filter(row=>row.state==='working').length} working`,'live-room-count');
        const head=document.createElement('div');head.className='live-room-head';head.append(heading,count);room.append(head);
        const desks=document.createElement('div');desks.className='live-desks';
        for(const row of members) {
          const run=newest(row.agent);
          const desk=document.createElement('button');desk.type='button';desk.dataset.agent=row.agent;desk.className=`live-desk live-${row.state}${recent.has(row.agent)?' live-recent':''}`;
          desk.setAttribute('aria-label',`${row.title}, ${stateLabel(row)}. Open saved session.`);
          const title=node('strong',row.title);const state=node('span',stateLabel(row),'live-desk-state');
          // Claw3D's worker at a desk: the agent's mark with its state light,
          // and what it last said to the team as a speech bubble.
          const avatar=node('span',initials(row.title),'live-avatar');avatar.setAttribute('aria-hidden','true');
          const top=document.createElement('div');top.className='live-desk-top';top.append(avatar,title,state);
          const said=handoffs.find(message=>message.sender===row.agent);
          const speech=said?node('span',short(said.text,90),'live-speech'):null;
          if(run?.status==='running'&&row.provider!==run.provider)desk.classList.add('live-stand-in');
          const task=row.state==='working'||row.state==='waiting'?run?short(run.task,110):'Current job is outside the recent list. Open the session.':row.state==='needs_you'?row.next_steps||'Ammar needs to review this seat.':row.state==='signed_out'?'Sign in to the CEO seat to let it answer.':row.state==='offline'?'Worker is not connected.':row.next_steps||'Ready for work.';
          const model=run?.status==='running'?run.model:row.model;
          const runner=run?.status==='running'&&run.provider!==row.provider?`${run.provider} standing in for ${row.provider}`:row.provider;
          const meta=`${runner} · ${model} · ${identity(row)}`;
          desk.append(top,node('span',task,'live-desk-task'),node('span',meta,'live-desk-meta'));
          if(speech)desk.append(speech);
          const measured=runs.find(item=>item.agent===row.agent&&finished.includes(item.status)&&(item.input_tokens!=null||item.output_tokens!=null||item.provider_charge_usd!=null));
          if(measured) {
            const tokens=measured.input_tokens==null&&measured.output_tokens==null?'tokens unavailable':`${((measured.input_tokens||0)+(measured.output_tokens||0)).toLocaleString()} tokens`;
            const charge=measured.provider_charge_usd==null?'charge unavailable':`$${Number(measured.provider_charge_usd).toFixed(4)} reported`;
            desk.append(node('span',`Last measured job · ${tokens} · ${charge} · ${measured.verified_tools} tool results`,'live-desk-usage'));
          }
          desk.addEventListener('click',()=>openAgent(row.agent));desks.append(desk);
        }
        room.append(desks);floor.append(room);
      }
      const active=el('liveActive');active.replaceChildren();
      const busySeats=seats.filter(row=>row.state==='working'||row.state==='waiting');
      if(!busySeats.length)active.append(node('p','No jobs are running or queued.','empty-state'));
      for(const row of busySeats) {
        const run=newest(row.agent),button=document.createElement('button');button.type='button';button.className='live-activity-row';
        button.append(node('strong',row.title),node('span',stateLabel(row),'live-activity-state'),node('span',run?short(run.task,120):'Open the agent session for its current job.','live-activity-task'));
        if(run?.branch)button.append(node('span',run.branch,'live-activity-meta'));
        if(run?.verified_tools)button.append(node('span',`${run.verified_tools} verified tool results`,'live-activity-meta'));
        button.addEventListener('click',()=>run?openJob(run):openAgent(row.agent));active.append(button);
      }
      const feed=el('liveMessages');feed.replaceChildren();
      if(!teamMessages.length)feed.append(node('p','No team messages recorded yet.','empty-state'));
      for(const message of teamMessages.slice(0,15)) {
        const button=document.createElement('button');button.type='button';button.className='live-message';
        const destination=message.recipient?name(message.recipient):`${departments.find(([key])=>key===message.room)?.[1]||message.room||'team'} room`;
        button.append(node('strong',`${name(message.sender)} → ${destination}`),node('span',short(message.text,160)),node('time',when(message.created_at)));
        button.addEventListener('click',()=>{
          if(message.room){room=message.room;agent=null;selected=null;showTab('agents');focus('chat');roomView();}
          else openAgent(message.sender==='ammar'?message.recipient:message.sender);
        });
        feed.append(button);
      }
    }
  }
  // A desk's mark: the title's initials without NAVI and the small words.
  function initials(title) {
    const words=String(title||'').split(/[\s&]+/).filter(word=>word&&!['NAVI','OF','THE','AND'].includes(word.toUpperCase()));
    if(!words.length)return 'N';
    return words.length===1?words[0].slice(0,words[0].length<=3?3:1).toUpperCase():(words[0][0]+words[1][0]).toUpperCase();
  }
  // A runner's own words for its limit, with the reset it names (phase E).
  function limitOf(text,at) {
    const value=String(text||'');
    if(!/daily limit|used up|insufficient balance|HTTP 402/i.test(value))return null;
    const named=value.match(/resets? at ([A-Z][a-z]{2} \d{1,2}),? (\d{1,2}:\d{2} ?[AP]M) UTC/i);
    if(named){const until=new Date(`${named[1]}, ${new Date(at).getUTCFullYear()} ${named[2]} UTC`);if(!Number.isNaN(+until))return until;}
    const within=value.match(/resets? in (\d{1,3}) ?h/i);
    return within?new Date(new Date(at).getTime()+Number(within[1])*3_600_000):new Date(new Date(at).getTime()+3_600_000);
  }
  // Hermes HUD's executive summary, from HQ's own saved runs: health, today's
  // tokens and spend, the prompt a job carries (what phase E cuts), the top
  // model, each runner's limit, and what waits on Ammar. Nothing estimated.
  function drawHud(seats) {
    const box=el('liveHud');if(!box)return;
    const day=Date.now()-24*3_600_000;
    const today=runs.filter(run=>new Date(run.created_at)>=day);
    const measured=today.filter(run=>run.input_tokens!=null||run.output_tokens!=null);
    const sum=key=>measured.reduce((total,run)=>total+(Number(run[key])||0),0);
    const input=sum('input_tokens'),output=sum('output_tokens'),cached=sum('cached_tokens');
    const prompts=measured.map(run=>Number(run.input_tokens)||0).filter(Boolean).sort((a,b)=>a-b);
    const median=prompts.length?prompts[Math.floor(prompts.length/2)]:null;
    const charged=today.filter(run=>run.provider_charge_usd!=null);
    const spend=charged.reduce((total,run)=>total+Number(run.provider_charge_usd),0);
    const byModel=new Map();for(const run of measured)byModel.set(run.model,(byModel.get(run.model)||0)+(Number(run.input_tokens)||0)+(Number(run.output_tokens)||0));
    const top=[...byModel].sort((a,b)=>b[1]-a[1])[0];
    const connected=seats.filter(row=>!['offline','signed_out'].includes(row.state)).length;
    // Each runner's newest limit that hasn't reset, from the jobs it failed.
    const limits=new Map();
    for(const run of runs) {
      if(limits.has(run.provider))continue;
      const until=run.status==='failed'?limitOf(run.handoff,run.updated_at):null;
      if(until&&until>new Date())limits.set(run.provider,until);
    }
    const standIns=runs.filter(run=>run.status==='running'&&seats.find(row=>row.agent===run.agent)?.provider!==run.provider).length;
    const fmt=value=>value>=1e6?`${(value/1e6).toFixed(1)}M`:value>=1e3?`${Math.round(value/1e3)}k`:String(value);
    const at=value=>value.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
    const runnerNames={hermes:'Hermes',opencode:'OpenCode Go','muse-code':'Muse Code','claude-api':'Claude API'};
    const runnerText=limits.size?[...limits].map(([key,until])=>`${runnerNames[key]||key} at its limit until ${at(until)}`).join(' · '):'Every runner is taking jobs';
    const needs=seats.filter(row=>row.state==='needs_you').length;
    const ceo=seats.find(row=>row.agent==='ceo');
    const tiles=[
      ['health','Health',`${connected}/${seats.length} connected`,`${seats.filter(row=>row.state==='working').length} working · ${seats.filter(row=>row.state==='offline').length} offline`,connected<seats.length/2?'warn':'ok'],
      ['tokens','Tokens · 24 h',measured.length?fmt(input+output):'None yet',measured.length?`${input?Math.round(cached/input*100):0}% of prompts cached · ${measured.length} of ${today.length} jobs measured`:`${today.length} jobs, none reported tokens`,'ok'],
      ['prompt','Prompt per job',median===null?'Unknown':fmt(median),'Median input tokens: what phase E trims','ok'],
      ['spend','Spend reported',charged.length?`$${spend.toFixed(2)}`:'$0.00',charged.length?`${charged.length} job${charged.length===1?'':'s'} with a provider charge; Hermes reports tokens only`:'No provider reported a charge','ok'],
      ['model','Top model',top?top[0]:'None yet',top?`${fmt(top[1])} tokens in 24 h`:'No measured job','ok'],
      ['runners','Runners',limits.size?`${limits.size} paused`:'All taking jobs',`${runnerText}${standIns?` · ${standIns} job${standIns===1?'':'s'} on a stand-in`:''}`,limits.size?'warn':'ok'],
      ['needs','Needs you',String(needs+(ceo?.state==='signed_out'?1:0)),[needs?`${needs} seat${needs===1?'':'s'} to review`:'',ceo?.state==='signed_out'?'CEO seat signed out':''].filter(Boolean).join(' · ')||'Nothing waiting',needs||ceo?.state==='signed_out'?'alert':'ok'],
    ];
    if(unchanged('hud',tiles))return;
    box.replaceChildren();
    for(const [key,label,value,note,tone] of tiles) {
      const tile=document.createElement('div');tile.className=`hud-tile hud-${tone}`;tile.dataset.tile=key;
      tile.append(node('span',label,'hud-label'),node('strong',value,'hud-value'),node('span',note,'hud-note'));
      box.append(tile);
    }
  }
  // Deployments and system vitals (Ammar, 18 November 2026: "a deployment
  // status tracker as well and a system vitals, gb, memory"). Read every 30
  // seconds while Live is open; the PC's report arrives every two minutes.
  let opsData=null,opsReadAt=0;
  async function loadOps() {
    if(tab!=='live'||Date.now()-opsReadAt<30_000)return drawOps();
    opsReadAt=Date.now();
    try {opsData=await request(`${base}/ops`);} catch(error) {opsData={error:error.message};}
    drawOps();
  }
  function opsHealth(row) {
    const status=String(row.deployments?.[0]?.status||row.status||'').toUpperCase();
    if(['FAILED','CRASHED'].includes(status))return ['failing','Failing'];
    if(['BUILDING','DEPLOYING','INITIALIZING','QUEUED','WAITING'].includes(status))return ['deploying','Deploying'];
    if(row.cron&&row.replicas_running===0)return ['ok',`Between runs · ${row.cron}`];
    return ['ok','Running'];
  }
  function drawOps() {
    const box=el('liveOps');if(!box||!opsData)return;
    if(unchanged('ops',JSON.stringify(opsData)))return;
    box.replaceChildren(node('h4','Deployments and system vitals'));
    if(opsData.error){box.append(node('p',`Could not read deployments: ${opsData.error}`,'empty-state'));return;}
    const report=opsData.report,server=opsData.server||{},gb=value=>value==null?'Unknown':`${Number(value).toLocaleString(undefined,{maximumFractionDigits:1})} GB`;
    const tiles=document.createElement('div');tiles.className='live-hud ops-vitals';
    const tile=(label,value,note,tone='ok')=>{const t=document.createElement('div');t.className=`hud-tile hud-${tone}`;t.append(node('span',label,'hud-label'),node('strong',value,'hud-value'),node('span',note,'hud-note'));tiles.append(t);};
    const machine=report?.machine;
    if(machine) {
      const used=machine.memory_total_gb-machine.memory_free_gb;
      tile('Agents PC memory',`${gb(used)} / ${gb(machine.memory_total_gb)}`,`${Math.round(used/machine.memory_total_gb*100)}% in use · ${machine.cpu_count} CPUs${machine.cpu_busy_percent!=null?` · ${machine.cpu_busy_percent}% busy`:''}`,used/machine.memory_total_gb>0.9?'alert':used/machine.memory_total_gb>0.75?'warn':'ok');
      for(const disk of machine.disks) tile(`Disk ${disk.mount}`,`${gb(disk.free_gb)} free`,`of ${gb(disk.total_gb)} · ${Math.round(disk.free_gb/disk.total_gb*100)}% free`,disk.free_gb/disk.total_gb<0.1?'alert':disk.free_gb/disk.total_gb<0.2?'warn':'ok');
    } else tile('Agents PC','No report','Ammar\'s own worker has not reported yet','warn');
    tile('Server memory',server.memory_used_gb!=null?`${gb(server.memory_used_gb)} / ${gb(server.memory_total_gb)}`:gb(server.memory_total_gb),`This API process ${gb(server.process_rss_gb)} · up ${server.uptime_hours??'?'} h`);
    tile('Server disk',`${gb(server.disk_free_gb)} free`,`of ${gb(server.disk_total_gb)}${server.release?` · release ${server.release}`:''}`);
    tile('Database',gb(server.database_gb),'PostgreSQL size on Neon');
    box.append(tiles);
    const table=document.createElement('table');table.className='ops-table';
    table.append(Object.assign(document.createElement('caption'),{textContent:opsData.received_at?`Railway production, read by your PC ${when(opsData.received_at)}`:'Railway production: no report yet'}));
    const head=document.createElement('tr');for(const label of ['Service','Health','Latest deploy','Commit'])head.append(node('th',label));
    const thead=document.createElement('thead');thead.append(head);table.append(thead);
    const body=document.createElement('tbody');
    for(const row of report?.services||[]) {
      const [tone,words]=opsHealth(row),latest=row.deployments?.[0];
      const tr=document.createElement('tr');tr.className=`ops-${tone}`;tr.dataset.service=row.name;
      tr.append(node('td',row.name),node('td',words),node('td',latest?`${latest.status} · ${when(latest.created_at)}`:'None'),node('td',latest?.commit?latest.commit.slice(0,7):'—'));
      body.append(tr);
    }
    for(const row of report?.app||[]) {
      const tr=document.createElement('tr');tr.className=`ops-${['failure','error'].includes(row.state)?'failing':'ok'}`;
      tr.append(node('td',row.environment.replace(' – letsnavi_app-navi_mobile',' app')),node('td',row.state==='success'?'Running':row.state),node('td',when(row.created_at)),node('td',row.sha.slice(0,7)));
      body.append(tr);
    }
    if(!body.childElementCount){const tr=document.createElement('tr');const td=node('td',report?.railway_error||'No deployments reported yet.');td.colSpan=4;tr.append(td);body.append(tr);}
    table.append(body);box.append(table);
    if(report?.railway_error&&report.services?.length===0)box.append(node('p',`Railway: ${report.railway_error}`,'empty-state'));
  }
  // Ammar opens one job from anywhere: its agent's conversation and the job.
  function openJob(run) {
    agent=run.agent;room=null;selected=run.id;
    showTab('agents');focus('job');session();detail(run.id);
  }
  function openAgent(key) {
    agent=key;room=null;selected=null;showWork(null);
    if(tab!=='agents')showTab('agents');
    focus('chat');drawRoster();session();
    if(key==='ceo'&&person?.seat==='owner')setTimeout(()=>el('agentMessageForm').elements.text.focus(),0);
    else el('agentSessionTitle').focus?.();
  }
  function drawRoster() {
    if(unchanged('roster',query,agent,room,[...closed],roster.map(row=>[row.agent,row.state,row.state_at,row.queued]),runSignature()))return;
    const list=el('agentRoster');list.replaceChildren();
    const words=query.trim().toLowerCase();
    const matches=row=>!words||`${row.title} ${row.role||''} ${row.department}`.toLowerCase().includes(words);
    const latest=key=>runs.find(run=>run.agent===key);
    for(const [key,label] of departments) {
      const seats=roster.filter(seat=>seat.department===key);
      const shown=seats.filter(matches);
      if(words&&!shown.length)continue;
      const group=document.createElement('details');group.className='agent-department';group.dataset.department=key;
      group.open=Boolean(words)||!closed.has(key);
      group.addEventListener('toggle',()=>{if(words)return;if(group.open)closed.delete(key);else closed.add(key);});
      const summary=document.createElement('summary');
      const working=seats.filter(seat=>seat.state==='working').length,needs=seats.filter(seat=>seat.state==='needs_you').length;
      summary.append(node('h4',label),node('span',`${seats.length} seat${seats.length===1?'':'s'}${working?` · ${working} working`:''}${needs?` · ${needs} need you`:''}`,'department-count'));
      group.append(summary);
      if(key!=='admin'&&!words) {
        const open=node('button',`${label} room`,'agent-room');open.type='button';
        open.setAttribute('aria-pressed',String(room===key));
        open.addEventListener('click',()=>{room=key;agent=null;selected=null;showWork(null);focus('chat');drawRoster();roomView();});
        group.append(open);
      }
      for(const row of shown) {
        const card=document.createElement('button');card.type='button';card.className=`agent-card agent-seat-${row.state}`;
        card.setAttribute('aria-pressed',String(row.agent===agent));
        const run=latest(row.agent);
        const task=row.agent==='ceo'?'Your conversation':run?short(run.task,70):row.summary?short(row.summary,70):'No jobs yet';
        const head=document.createElement('span');head.className='agent-card-head';
        head.append(node('strong',row.title),node('span',stateLabel(row),`agent-state agent-${row.state}`));
        card.append(head,node('span',task,'agent-task'),node('span',`${row.state==='offline'?'Last seen':'Since'} ${when(row.state_at)} · ${identity(row)}`,'agent-when'));
        card.addEventListener('click',()=>openAgent(row.agent));
        group.append(card);
      }
      list.append(group);
    }
    if(words&&!list.children.length)list.append(node('p','No agent matches that search.','empty-state'));
    // Recent: the seats with the newest jobs, so NAVI BRAIN is one tap away.
    const recent=el('agentRecent');recent.replaceChildren();
    const keys=[...new Set(runs.map(run=>run.agent))].filter(key=>roster.some(row=>row.agent===key)).slice(0,4);
    if(keys.length&&!words) {
      recent.append(node('span','Recent','agent-recent-label'));
      for(const key of keys){const chip=node('button',name(key),'agent-chip');chip.type='button';chip.addEventListener('click',()=>openAgent(key));recent.append(chip);}
    }
  }
  // What needs Ammar, newest first, each with one clear next action.
  function inboxItems() {
    const items=[];
    const ceo=ceoSeat();
    if(ceo?.state==='needs_you'){const reply=ceoThread.find(row=>row.sender==='ceo'&&row.recipient==='ammar');items.push({kind:'attention',title:'The CEO replied',detail:reply?short(reply.text,110):'Read its reply.',at:ceo.state_at,action:'Reply to the CEO',go:()=>openAgent('ceo')});}
    for(const review of reviews.filter(row=>row.can_approve)) {
      const run=runs.find(row=>row.id===review.author_run_id);
      items.push({kind:'attention',title:`PR #${review.pr} is ready for your merge`,detail:`${name(review.author_agent)} · head ${String(review.head||'').slice(0,7)}`,at:review.updated_at,action:'Inspect and merge',go:()=>run?openJob(run):window.open(review.url,'_blank','noopener')});
    }
    for(const run of runs.filter(row=>finished.includes(row.status)&&row.needs_you&&(row.handoff_detail?.unresolved||[]).length))
      items.push({kind:'attention',title:`${name(run.agent)} has a question`,detail:short(run.handoff_detail.unresolved[0],110),at:run.updated_at,action:'Answer its question',go:()=>openJob(run)});
    for(const run of runs.filter(row=>row.status==='completed'&&row.needs_you&&prOf(row)&&!(row.handoff_detail?.unresolved||[]).length&&!reviews.some(review=>review.can_approve&&review.pr===prNumber(prOf(row)))))
      items.push({kind:'review',title:`${name(run.agent)} finished with PR #${prNumber(prOf(run))}`,detail:short(run.task),at:run.updated_at,action:'Review the PR',go:()=>openJob(run)});
    const day=Date.now()-3*86400000;
    for(const run of runs.filter(row=>['failed','interrupted'].includes(row.status)&&new Date(row.updated_at)>day).slice(0,5))
      items.push({kind:'failed',title:`${name(run.agent)}'s job ${run.status}`,detail:short(run.task),at:run.updated_at,action:'See why',go:()=>openJob(run)});
    return items;
  }
  function row(item, className='triage-row') {
    const button=document.createElement('button');button.type='button';button.className=`${className} triage-${item.kind}`;
    const text=document.createElement('span');text.className='triage-text';
    text.append(node('strong',item.title),node('span',item.detail,'triage-detail'));
    if(item.meta)text.append(node('span',item.meta,'triage-meta'));
    button.append(text,node('span',item.action,'triage-action'));
    button.setAttribute('aria-label',`${item.title}. ${item.detail}. ${item.meta?`${item.meta}. `:''}${item.action}`);
    button.addEventListener('click',item.go);
    return button;
  }
  function drawInbox() {
    const ceo=ceoSeat();
    if(unchanged('inbox',ceo&&[ceo.state,ceo.state_at],ceoThread.map(row=>row.id),runSignature(),reviews.map(row=>[row.pr,row.state,row.can_approve,row.head])))return;
    const list=el('inboxList');list.replaceChildren();
    if(ceo)list.append(row({kind:ceo.state==='needs_you'?'attention':'ceo',title:'CEO conversation',detail:stateLabel(ceo),action:ceo.state==='needs_you'?'Reply':'Message the CEO',go:()=>openAgent('ceo')},'triage-row inbox-ceo'));
    const items=inboxItems();
    el('inboxCount').textContent=items.length?String(items.length):'';el('inboxCount').hidden=!items.length;
    el('tabInbox').setAttribute('aria-label',items.length?`Inbox, ${items.length} item${items.length===1?'':'s'} need you`:'Inbox');
    if(!items.length){list.append(node('p','Nothing needs you right now.','empty-state'));return;}
    for(const item of items)list.append(row({...item,meta:when(item.at)}));
  }
  // Every job, sorted by what it needs: Needs you, Failed and Ready to review
  // above work in progress and routine history.
  function triage(run) {
    const pr=prOf(run),number=prNumber(pr);
    const review=number&&reviews.find(item=>item.pr===number);
    if(review?.can_approve)return ['needs','Approve and merge'];
    if(finished.includes(run.status)&&run.needs_you&&(run.handoff_detail?.unresolved||[]).length)return ['needs','Answer its question'];
    if(['failed','interrupted'].includes(run.status))return ['failed','See why it failed'];
    if(run.status==='completed'&&pr&&run.needs_you&&review?.state!=='merged')return ['review',`Inspect PR #${number}`];
    if(run.status==='running')return ['progress','Watch it work'];
    if(run.status==='queued')return ['progress','Waiting for pickup'];
    return ['history','Open'];
  }
  const statusWords = {queued:'Queued',running:'Running',completed:'Completed',failed:'Failed',stopped:'Stopped',interrupted:'Interrupted'};
  function drawWork() {
    if(unchanged('work',runSignature(),reviews.map(row=>[row.pr,row.state,row.can_approve,row.head])))return;
    const list=el('workTriage');list.replaceChildren();
    const groups={needs:[],failed:[],review:[],progress:[],history:[]};
    for(const run of runs){const [group,action]=triage(run);groups[group].push([run,action]);}
    groups.history=groups.history.slice(0,20);
    let any=false;
    for(const [key,label] of [['needs','Needs you'],['failed','Failed'],['review','Ready to review'],['progress','In progress'],['history','History']]) {
      if(!groups[key].length)continue;
      any=true;
      const section=document.createElement('section');section.className=`triage-group triage-group-${key}`;section.setAttribute('aria-label',label);
      section.append(node('h3',`${label} · ${groups[key].length}`));
      for(const [run,action] of groups[key])section.append(row({kind:key==='needs'?'attention':key,title:short(run.task),detail:`${name(run.agent)} · ${statusWords[run.status]||run.status}${run.needs_you&&key!=='needs'?' · needs you':''}`,meta:`${elapsed(run)} · ${when(run.updated_at)}`,action,go:()=>openJob(run)}));
      list.append(section);
    }
    if(!any)list.append(node('p','No jobs yet.','empty-state'));
  }
  // A department's shared room: what its agents posted, oldest first.
  async function roomView(ticket=generation) {
    if(!room)return;
    const key=room;
    const posts=await request(`${base}/messages?room=${key}`);
    if(ticket!==generation||room!==key)return;
    const label=departments.find(([k])=>k===key)[1];
    el('agentSession').hidden=false;el('agentPick').hidden=true;el('agentMessageForm').hidden=true;el('agentCurrentJob').hidden=true;
    el('agentSessionTitle').textContent=`${label} room`;
    el('agentSessionRole').textContent=`The ${label} department's shared conversation. Its agents read it in every job.`;
    el('agentMemory').textContent=`${roster.filter(row=>row.department===key).map(row=>row.title).join(', ')}.`;el('agentNext').textContent='';
    const list=el('agentSessionList');list.replaceChildren();list.dataset.owner='';
    if(!posts.length)list.append(node('p','No posts yet.'));
    for(const post of [...posts].reverse()) {const card=document.createElement('article');card.className='engineering-message from-agent';card.append(answer(name(post.sender),post.text,post.created_at));list.append(card);}
  }
  // The app's chat (navi_mobile concierge_screen.dart, the #455 redesign):
  // the person's turn is a red bubble on the right, squared off at the bottom
  // right, white text with its time inside; the agent's has no bubble, only a
  // small red sparkle beside it, so an answer reads as the page.
  const clock=value=>value?new Date(value).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):'';
  function bubble(text,at,{label=null,peer=false}={}) {
    const turn=document.createElement('div');turn.className=`chat-turn chat-ask${peer?' chat-peer':''}`;
    if(label)turn.append(node('span',label,'chat-label'));
    const box=document.createElement('div');box.className='chat-bubble';
    box.append(node('p',text),node('time',clock(at),'chat-time'));
    if(at)box.lastChild.dateTime=at;
    turn.append(box);return turn;
  }
  function answer(who,text,at,into=null) {
    const turn=into||document.createElement('div');turn.classList.add('chat-turn','chat-answer');
    const body=document.createElement('div');body.className='chat-body';
    body.append(node('h5',who,'chat-label'));
    if(text)body.append(node('p',text));
    const time=node('time',clock(at),'chat-time');if(at)time.dateTime=at;
    turn.append(node('span','✦','chat-mark'),body);
    turn.chatTime=time;turn.chatBody=body;
    body.append(time);
    return turn;
  }
  // Signing in to the CEO seat from any browser (Ammar, 17 November 2026):
  // set a passphrase once, sign in for 12 hours, sign out with Yes or No.
  // The panel is rebuilt only when the seat's state changes, so typing isn't lost.
  function drawSeat(state) {
    let box=el('ceoSeat');
    if(!box){box=document.createElement('section');box.id='ceoSeat';box.className='ceo-seat';box.setAttribute('aria-label','CEO seat sign-in');el('agentSessionRole').after(box);}
    box.hidden=false;
    if(unchanged('seat',state.passphrase_set,state.signed_in,state.expires_at,state.locked_until,state.ended_reason,state.agents_allowed,state.agent_seen_at)&&box.childElementCount)return;
    box.replaceChildren();
    const until=value=>new Date(value).toLocaleString([], {weekday:'short',hour:'numeric',minute:'2-digit'});
    // Ammar's switch (18 November 2026): coding agents (Claude, Codex) may act
    // as the CEO, or not. His own sign-in, phone and PC worker always stay on.
    const allowed=state.agents_allowed!==false;
    const toggle=document.createElement('label');toggle.className='ceo-agents-switch';
    const box2=document.createElement('input');box2.type='checkbox';box2.id='ceoAgentsSwitch';box2.setAttribute('role','switch');box2.checked=allowed;
    box2.addEventListener('change',async()=>{
      box2.disabled=true;
      try{await request(`${base}/ceo-seat/agents`,{method:'PUT',headers:{'X-Navi-HQ':'1'},body:JSON.stringify({allowed:box2.checked})});
        el('engineeringStatus').textContent=box2.checked?'Coding agents may act as the CEO again while you are signed in.':'Coding agents are cut off from the CEO seat now. You stay signed in.';
        drawn.delete('seat');await refresh();}
      catch(error){box2.checked=!box2.checked;box2.disabled=false;el('engineeringStatus').textContent=error.message;}
    });
    toggle.append(box2,node('span',`Coding agents (Claude, Codex) as CEO: ${allowed?'On':'Off'}`));
    box.append(toggle,node('p',`${allowed?'They can act only while you are signed in below.':'Every CEO command from them is refused.'} Your own sign-in, your phone and your PC are always on. ${state.agent_seen_at?`A coding agent last acted as CEO ${until(state.agent_seen_at)}.`:'No coding agent has acted as CEO yet.'}`,'ceo-agents-note'));
    const form=(label,fields,submit,handler)=>{
      const f=document.createElement('form');f.className='ceo-seat-form';
      for(const [name,text,auto] of fields){const l=node('label',text);const i=document.createElement('input');i.type='password';i.name=name;i.required=true;i.autocomplete=auto;i.maxLength=200;if(name!=='current')i.minLength=name==='passphrase'&&label==='set'?12:1;l.append(i);f.append(l);}
      const b=node('button',submit);b.type='submit';f.append(b);
      f.addEventListener('submit',async event=>{event.preventDefault();const values=Object.fromEntries(new FormData(f));await handler(values,f);});
      return f;
    };
    if(!state.passphrase_set) {
      box.append(node('h4','Set your CEO passphrase'),node('p','Once only. You type it to sign in to the CEO seat from any browser, your phone included. The server keeps only a scrambled form of it. Use at least 12 characters.'));
      box.append(form('set',[['passphrase','New CEO passphrase','new-password'],['confirm','Again','new-password']],'Set passphrase',async(values,f)=>{
        if(values.passphrase!==values.confirm){el('engineeringStatus').textContent='The two passphrases differ.';return;}
        if(await seatWrite('/ceo-seat/passphrase',{passphrase:values.passphrase},'Passphrase set. Now sign in.'))f.reset();
      }));
      return;
    }
    if(state.signed_in) {
      box.append(node('p',`Signed in to the CEO seat until ${until(state.expires_at)}.`,'ceo-seat-on'));
      const out=node('button','Sign out of the CEO seat');out.type='button';
      out.addEventListener('click',()=>{
        const ask=document.createElement('div');ask.className='ceo-seat-confirm';ask.setAttribute('role','group');ask.setAttribute('aria-label','Confirm sign out');
        const yes=node('button','Yes, sign out');yes.type='button';const no=node('button','No');no.type='button';
        yes.addEventListener('click',()=>seatWrite('/ceo-seat/sign-out',{},'Signed out of the CEO seat. It answers nothing until you sign in again.'));
        no.addEventListener('click',()=>{ask.replaceWith(out);out.focus();});
        ask.append(node('p','Sign out of the CEO seat? The CEO stops taking work at once.'),yes,no);out.replaceWith(ask);no.focus();
      });
      box.append(out);
      return;
    }
    box.append(node('h4','Sign in to the CEO seat'),node('p',state.locked_until?`Too many wrong passphrases. Try again after ${until(state.locked_until)}.`:`For 12 hours. The CEO then answers what you send here through Hermes on your PC.${state.ended_reason?` Last session: ${state.ended_reason}.`:''}`));
    box.append(form('sign',[['passphrase','CEO passphrase','current-password']],'Sign in',async(values,f)=>{
      if(await seatWrite('/ceo-seat/sign-in',{passphrase:values.passphrase},'Signed in. The CEO picks up your messages within seconds.'))f.reset();
    }));
  }
  async function seatWrite(path,body,done) {
    try{await post(path,body);el('engineeringStatus').textContent=done;drawn.delete('seat');drawn.delete('ceo');await refresh();return true;}
    catch(error){el('engineeringStatus').textContent=error.message;return false;}
  }
  // Ammar's conversation with the CEO, including the Hermes job for each turn.
  async function ceoView(ticket=generation) {
    const owner=person?.seat==='owner';
    const [thread,page,seatState]=await Promise.all([request(`${base}/messages?with=ceo`),request(`${base}/agents/ceo/session?limit=40`),owner?request(`${base}/ceo-seat`).catch(()=>null):Promise.resolve(null)]);
    if(ticket!==generation||agent!=='ceo')return;
    jobs=page.items;
    const seat=ceoSeat()||{title:'CEO',role:''};
    el('agentSession').hidden=false;el('agentPick').hidden=true;el('agentMessageForm').hidden=!owner;
    el('agentSessionTitle').textContent='CEO';
    const signedIn=seatState?seatState.signed_in:seat.state!=='signed_out';
    el('agentSessionRole').textContent=signedIn?'Signed in: the CEO answers through Hermes on your PC. Changing the model keeps its memory.':'Signed out: messages wait here until you sign in to the CEO seat.';
    if(seatState)drawSeat(seatState);
    el('agentMemory').textContent=seat.handoff_detail?.result||seat.summary||'No handoff yet.';
    el('agentNext').textContent=seat.next_steps?`Next: ${seat.next_steps}`:'';
    currentJob(jobs[0]);
    el('agentMessageSend').textContent='Send to the CEO';
    let picker=el('ceoModel');
    if(!picker){
      // A small model choice beside the box, so the composer stays one line tall on a phone.
      picker=document.createElement('select');picker.id='ceoModel';picker.name='model';picker.className='composer-model';
      picker.setAttribute('aria-label','Model for this message');
      // DESKTOP APP (18 November 2026): no worker job; the desktop agent answers.
      for(const [value,title] of [['kimi-k3.1-pro','Kimi K3.1 Pro'],['deepseek-v4.1-flash','DeepSeek V4.1'],['claude-sonnet-5-5','Claude Sonnet 5.5'],['desktop-app','*DESKTOP APP*']]){
        const option=node('option',title);option.value=value;picker.append(option);
      }
      picker.addEventListener('change',()=>{ceoModel=picker.value;try{localStorage.setItem('navi-ceo-model',ceoModel);}catch{}});
      el('agentMessageForm').insertBefore(picker,el('agentMessageSend'));
    }
    if(!ceoModel){let kept=null;try{kept=localStorage.getItem('navi-ceo-model');}catch{}
      ceoModel=[...picker.options].some(o=>o.value===kept)?kept:!jobs[0]?'kimi-k3.1-pro':['kimi-k3.1-pro','claude-sonnet-5-5'].includes(jobs[0].model)?jobs[0].model:'deepseek-v4.1-flash';}
    picker.value=ceoModel;
    const mine=thread.filter(row=>(row.sender==='ammar'&&row.recipient==='ceo')||(row.sender==='ceo'&&row.recipient==='ammar')).reverse();
    const byId=new Map(jobs.map(run=>[run.id,run]));
    const list=el('agentSessionList'),shown=list.dataset.owner==='ceo';
    if(unchanged('ceo',signedIn,mine.map(row=>row.id),jobs.map(run=>[run.id,run.status,run.updated_at]))&&shown)return;
    const before=shown?list.querySelectorAll('.engineering-message').length:-1;
    list.replaceChildren();list.dataset.owner='ceo';
    if(!mine.length)list.append(node('p','No messages yet. Ask the CEO for anything.'));
    for(const row of mine){
      const card=document.createElement('article');card.className=`engineering-message${row.sender==='ceo'?' from-agent':' from-you'}`;
      card.append(row.sender==='ceo'?answer('CEO',row.text,row.created_at):bubble(row.text,row.created_at));
      if(row.sender==='ammar'){
        const run=byId.get(row.run_id);
        // What happened to the message, in words: saved is not received.
        // A message with no job after DESKTOP APP began went to the desktop app.
        const desktop=!run&&row.created_at>='2026-11-18T21:00';
        const replied=desktop&&mine.some(other=>other.sender==='ceo'&&other.created_at>row.created_at);
        const receipt=desktop?(replied?'Answered by the desktop app':'Sent to the desktop app: waiting for its answer')
          :!run?'Saved before the CEO ran on Hermes: not received'
          :run.status==='queued'?(signedIn?'Received: waiting for the CEO to start':'Saved: the CEO picks it up when you sign in')
          :run.status==='running'?'The CEO is working on it'
          :run.status==='completed'?'Answered':`${statusWords[run.status]||run.status}: open the job to see why`;
        card.append(node('p',`${receipt}${run?` · ${({'kimi-k3.1-pro':'Kimi K3.1 Pro','claude-sonnet-5-5':'Claude Sonnet 5.5'})[run.model]||'DeepSeek V4.1'}`:desktop?' · *DESKTOP APP*':''}`,`message-receipt${(run&&run.status!=='queued')||replied?' received':''}`));
        if(run?.handoff_detail?.result)card.append(node('p',run.handoff_detail.result));
        if(run){const open=node('button','Open job');open.type='button';open.addEventListener('click',()=>openJob(run));card.append(open);}
      }
      list.append(card);
    }
    // Show the newest message when the conversation opens and whenever one arrives.
    const cards=list.querySelectorAll('.engineering-message');
    if(cards.length&&cards.length!==before)cards[cards.length-1].scrollIntoView({block:'end'});
  }
  function currentJob(run) {
    const box=el('agentCurrentJob');box.replaceChildren();box.hidden=!run;
    if(!run)return;
    box.append(node('h4','Current job'));
    box.append(node('p',short(run.task,120),'current-job-task'));
    box.append(node('p',`${statusWords[run.status]||run.status}${run.needs_you?' · needs you':''} · ${elapsed(run)}`,'current-job-meta'));
    const pr=prOf(run);
    if(pr){const p=node('p','');p.append(link(pr));box.append(p);}
    const open=node('button','Open job');open.type='button';open.addEventListener('click',()=>{selected=run.id;focus('job');detail(run.id);session();});
    box.append(open);
  }
  async function session(ticket=generation) {
    // The CEO seat's sign-in panel belongs to the CEO conversation only.
    if(el('ceoSeat'))el('ceoSeat').hidden=agent!=='ceo';
    if(room&&!agent)return roomView(ticket);
    if(!agent)return;
    if(agent==='ceo')return ceoView(ticket);
    const key=agent;
    const page=await request(`${base}/agents/${key}/session?limit=40`);
    if(ticket!==generation||agent!==key)return;
    jobs=page.items;
    const seat=roster.find(row=>row.agent===key)||{title:name(key),role:''};
    el('agentSession').hidden=false;el('agentPick').hidden=true;
    el('agentSessionTitle').textContent=seat.title;
    el('agentSessionRole').textContent=`${seat.role}. ${seat.state?`${stateLabel(seat)} · `:''}Runs on ${seat.provider||'its own tool'} · ${seat.model||''} · ${identity(seat)}.`;
    el('agentMemory').textContent=seat.handoff_detail?.result||seat.summary||'No handoff yet: its first job starts fresh.';
    el('agentNext').textContent=seat.next_steps?`Next: ${seat.next_steps}`:'';
    currentJob(jobs[0]);
    // Ammar talks with the CEO only; every other seat is his to read.
    el('agentMessageForm').hidden=true;
    const list=el('agentSessionList');list.replaceChildren();list.dataset.owner='';
    if(!jobs.length)list.append(node('p','No messages yet.'));
    for(const run of [...jobs].reverse()) {
      const card=document.createElement('article');card.className=`engineering-message chat-pair${run.sender!=='ammar'?' from-agent':' from-you'}`;
      // Who sent the work is a bubble on the right: red from Ammar, grey from a teammate.
      card.append(bubble(run.task,run.created_at,{label:`${name(run.sender)} → ${name(run.agent)}`,peer:run.sender!=='ammar'}));
      const reply=document.createElement('div');reply.className='agent-reply';
      const result=run.handoff_detail?.result||run.handoff;
      answer(`${name(run.agent)} · ${statusWords[run.status]||run.status}${run.needs_you?' · needs you':''}`,result,run.updated_at,reply);
      const pr=prOf(run);
      if(pr){const p=node('p','Opened ');p.append(link(pr));reply.chatBody.insertBefore(p,reply.chatTime);}
      const open=node('button',selected===run.id?'Shown in Current work':'Open this job');open.type='button';
      open.addEventListener('click',()=>{selected=run.id;focus('job');detail(run.id);session();});
      reply.chatBody.insertBefore(open,reply.chatTime);card.append(reply);list.append(card);
    }
  }
  function showWork(run) {
    el('engineeringDetail').hidden=!run;el('workEmpty').hidden=Boolean(run);
  }
  async function detail(id,ticket=generation) {
    try {
      const row=await request(`${base}/runs/${id}`);
      const events=[];let after=0,more=true;
      while(more&&events.length<2000) {const page=await request(`${base}/runs/${id}/events?after=${after}`);events.push(...page.items);more=page.has_more;after=page.items.at(-1)?.seq||after;if(!page.items.length)break;}
      if(ticket!==generation||selected!==id)return;
      showWork(row);
      const detailOf=row.handoff_detail||{};
      el('engineeringRunTitle').textContent=`${name(row.agent)} · ${row.status}${row.needs_you?' · needs you':''}`;
      el('engineeringMeta').textContent=`${row.provider} / ${row.model} · ${row.branch||row.base_branch} · ${row.claimed_as?`claimed by ${name(row.claimed_as)}'s own worker`:'shared worker'}`;
      el('engineeringVerification').textContent=row.verified_tools?`${row.verified_tools} tool result(s) recorded.`:'No tool result recorded: treat its claims as unverified.';
      const links=el('workLinks');links.replaceChildren();
      const pr=prOf(row);
      if(pr){const p=node('p','PR: ');p.append(link(pr));links.append(p);}
      const files=document.createElement('details');files.className='work-files';
      files.append(node('summary',`Files changed · ${row.files_changed.length}`));
      if(row.files_changed.length)files.append(...row.files_changed.map(file=>node('p',file,'file-path')));else files.append(node('p','None'));
      links.append(files);
      el('workEvidence').replaceChildren(...(detailOf.evidence||[]).map(item=>node('li',item)));
      if(!(detailOf.evidence||[]).length)el('workEvidence').append(node('li','None recorded'));
      el('workUnresolved').replaceChildren(...(detailOf.unresolved||[]).map(item=>node('li',item)));
      if(!(detailOf.unresolved||[]).length)el('workUnresolved').append(node('li','None'));
      el('workNext').textContent=detailOf.next_steps||row.next_action||'Waiting for the job.';
      await drawReview(pr,ticket,id);
      el('engineeringLog').replaceChildren(...events.map(event=>node('p',`${event.kind}: ${event.text}`)));
      el('engineeringChanges').textContent=`Checks: ${row.checks.join(', ')||'None'}`;
      el('engineeringStop').disabled=!['queued','running'].includes(row.status);
      el('workContinue').hidden=!finished.includes(row.status);
    } catch(error) {if(ticket===generation)el('engineeringStatus').textContent=error.message;}
  }
  // The PR at its exact head, Review's verdict, the CEO's decision, its checks
  // and Ammar's Merge, which the server allows only for Ammar and only at the
  // head the CEO approved with passing checks.
  async function drawReview(prUrl,ticket,id) {
    const box=el('workReview');
    const number=prNumber(prUrl);
    if(!number){box.hidden=true;return;}
    const list=await request(`${base}/reviews`);
    if(ticket!==generation||selected!==id)return;
    const review=list.find(row=>row.pr===number);
    box.hidden=!review;
    if(!review)return;
    const sha=value=>value?value.slice(0,7):'none';
    const atHead=value=>value===review.head?'this commit':`an older commit (${sha(value)})`;
    el('reviewTitle').textContent=`PR #${review.pr} · ${review.state} · head ${sha(review.head)}`;
    const rows=[
      ['Written by',name(review.author_agent)],
      ['Review',review.advisor_verdict?`${name(review.review_by||'advisor')}: ${review.advisor_verdict} ${review.advisor_score??''} on ${atHead(review.advisor_head)}${review.advisor_reason?` · ${review.advisor_reason}`:''}`:'Not reviewed yet'],
      ['CEO',review.ceo_decision?`${review.ceo_critical?'CRITICAL ':''}${review.ceo_decision} on ${atHead(review.ceo_head)}${review.ceo_reason?` · ${review.ceo_reason}`:''}`:'Not decided yet'],
      ['Checks',review.checks_head?`${review.checks_state} on ${atHead(review.checks_head)}`:'Not read yet'],
    ];
    if(review.merged_sha)rows.push(['Merged as',sha(review.merged_sha)]);
    if(review.merge_error)rows.push(['Merge failed',review.merge_error]);
    const facts=el('reviewFacts');facts.replaceChildren();
    for(const [label,value] of rows)facts.append(node('dt',label),node('dd',value));
    el('reviewChecks').textContent=review.checks_summary||'';
    const button=el('reviewApprove');
    button.disabled=!review.can_approve;
    button.dataset.pr=String(review.pr);button.dataset.head=review.head;
    button.textContent=review.state==='approved'?'Approved: merging on your PC':review.state==='merged'?'Merged':`Approve and merge ${sha(review.head)}`;
    el('reviewBlocked').textContent=review.can_approve?'Merges this exact commit into dev once you approve. Only your account can.':review.blocked_by||'';
  }
  async function approve() {
    const button=el('reviewApprove');
    if(busy||button.disabled)return;
    busy=true;el('engineeringStatus').textContent='Approving…';
    try {
      await post(`/reviews/${button.dataset.pr}/approve`,{head:button.dataset.head});
      el('engineeringStatus').textContent=`Approved PR #${button.dataset.pr} at ${button.dataset.head.slice(0,7)}. The worker on your PC merges it after checking again.`;
    } catch(error) {el('engineeringStatus').textContent=error.message;} finally {busy=false;}
    await refresh();
  }
  async function post(path,body) {return request(`${base}${path}`,{method:'POST',headers:{'X-Navi-HQ':'1'},body:JSON.stringify(body)});}
  // What happened to a message shows right above the box, where Ammar is
  // looking on a phone, as well as in the page's status line.
  function composerSays(text) {
    el('engineeringStatus').textContent=text;
    let line=el('composerStatus');
    if(!line){line=document.createElement('p');line.id='composerStatus';line.className='composer-status';line.setAttribute('role','status');line.setAttribute('aria-live','polite');el('agentMessageForm').prepend(line);}
    line.textContent=text;line.hidden=!text;
  }
  async function send(text) {
    if(busy||!enabled||agent!=='ceo'||person?.seat!=='owner')return;
    const button=el('agentMessageSend');
    busy=true;button.disabled=true;button.textContent='Sending…';composerSays('Sending…');
    try {
      await post('/agents/ceo/messages',{id:crypto.randomUUID(),text:text.trim(),model:ceoModel||'kimi-k3.1-pro'});
      el('agentMessageForm').elements.text.value='';
      composerSays(ceoModel==='desktop-app'?'Sent to the desktop app. It answers here while the CEO seat is signed in and connected.'
        :['signed_out','offline'].includes(ceoSeat()?.state)?'Saved for the CEO. It picks this up when you sign in to the CEO seat.':'Sent. The CEO picks it up within seconds.');
    } catch(error) {composerSays(`Not sent: ${error.message}`);} finally {busy=false;button.disabled=false;button.textContent='Send to the CEO';}
    await refresh();
  }
  // A follow-up of a job resumes from its saved handoff and worktree; no
  // session ID to find.
  async function continueJob(text) {
    const run=jobs.find(row=>row.id===selected)||runs.find(row=>row.id===selected);
    if(busy||!enabled||!run)return;
    busy=true;el('engineeringStatus').textContent='Sending…';
    try {
      const row=await post('/runs',{id:crypto.randomUUID(),agent:run.agent,task:text.trim(),parent_id:run.id});
      selected=row.id;el('workContinue').reset();el('engineeringStatus').textContent=`Continuing in ${run.branch||'the same worktree'}.`;
    } catch(error) {el('engineeringStatus').textContent=error.message;} finally {busy=false;}
    await refresh();
  }
  const count=value=>value==null?'Unavailable':Number(value).toLocaleString();
  const pct=value=>value==null?'Unavailable':`${value}%`;
  const share=(part,whole)=>whole?`${Math.round(1000*part/whole)/10}%`:'0%';
  const money=(cents,currency)=>(cents/100).toLocaleString(undefined,{style:'currency',currency});
  // The agents site's Vitals tab: a few numbers first, then one tap into each
  // area. The full analysis stays on data.letsnavi.com.
  async function agentVitals() {
    if(!enabled||site!=='agents')return;
    const ticket=generation,owner=person?.user_id;
    const status=el('agentVitalsStatus');status.textContent='Reading the numbers…';
    try {
      const data=await request(`${base}/vitals`);
      if(ticket!==generation||person?.user_id!==owner)return;
      const users=data.users||{},concierge=data.concierge||{},system=data.system||{},marketing=data.marketing||{};
      const currencies=data.money?.currencies||[];
      const headline=[
        ['Accounts',`${count(users.accounts)}${users.accounts_created_today?` · +${count(users.accounts_created_today)} today`:''}`],
        ['NAVI questions, 30 days',count(concierge.questions)],
        ['NAVI test pass rate',pct(data.simulation_pass_percent)],
        ['Paid orders',currencies.length?currencies.map(row=>`${count(row.paid_orders)} ${row.currency}`).join(' · '):'None recorded'],
        ['Verified sign-ups',count(marketing.verified_signups)],
        ['Server failure rate',system.requests_observed?share(system.server_failures,system.requests_observed):'Unavailable'],
      ];
      const list=el('agentVitalsHeadline');list.replaceChildren();
      for(const [label,value] of headline){const item=document.createElement('div');item.className='vitals-figure';item.append(node('dt',label),node('dd',value));list.append(item);}
      const more=el('agentVitalsMore');more.replaceChildren();
      const area=(heading,figures,note)=>{
        const box=document.createElement('details');box.className='vitals-area';
        box.append(node('summary',heading));
        const grid=document.createElement('dl');grid.className='vital-figures';
        for(const [label,value] of figures)grid.append(node('dt',label),node('dd',value));
        box.append(grid);if(note)box.append(node('p',note,'vitals-note'));more.append(box);
      };
      area('NAVI concierge',[['Questions, 30 days',count(concierge.questions)],['Turns',count(concierge.turns)],['Helper calls per 100 questions',count(concierge.helper_calls_per_100)],['Test pass rate (latest 10 runs)',pct(data.simulation_pass_percent)]],data.concierge_coverage);
      area('Users',[['Accounts',count(users.accounts)],['New today',count(users.accounts_created_today)],['With an email',pct(users.with_email_percent)],['Plans per 100 accounts',count(users.plans_per_100_accounts)]],data.data_coverage);
      area('Money',currencies.length?currencies.flatMap(row=>[[`${row.currency} paid orders`,count(row.paid_orders)],[`${row.currency} customer spend`,money(row.customer_spend_cents,row.currency)],[`${row.currency} NAVI fees`,money(row.recorded_navi_fees_cents,row.currency)]]):[['Paid orders','None recorded']],data.money_coverage);
      area('Marketing',[['Campaign codes',count(marketing.campaigns)],['Verified sign-ups',count(marketing.verified_signups)],['Sign-ups per 100 accounts',count(marketing.signups_per_100_accounts)]],data.marketing_coverage);
      area('System health',[['Requests observed',count(system.requests_observed)],['Server failures',count(system.server_failures)],['Failure rate',system.requests_observed?share(system.server_failures,system.requests_observed):'Unavailable']],data.system_coverage);
      status.textContent=`Updated ${new Date(data.read_at).toLocaleString()}.`;
    } catch(error) {if(ticket===generation&&person?.user_id===owner)status.textContent=error.message;}
  }
  async function vitals() {
    if(!enabled)return;
    const ticket=generation,owner=person?.user_id;
    const target=el('engineeringVitals'),status=el('engineeringVitalsStatus');
    status.textContent='Reading LETSNAVI VITALS…';
    try {
      const data=await request(`${base}/vitals`);
      if(ticket!==generation||person?.user_id!==owner)return;
      target.replaceChildren();
      const section=(key,heading,figures,lines=[])=>{
        const card=document.createElement('section');card.className='engineering-vital-card';
        card.append(node('h3',heading));
        const who=(data.sections?.[key]||[]).map(row=>row.title).join(', ');
        if(who)card.append(node('p',`Agents: ${who}`,'vital-agents'));
        const grid=document.createElement('dl');grid.className='vital-figures';
        for(const [label,value] of figures){grid.append(node('dt',label),node('dd',value));}
        card.append(grid,...lines.filter(Boolean).map(line=>node('p',line,'notice')));target.append(card);
      };
      const tally=items=>{const total=Object.values(items).reduce((a,b)=>a+b,0);return Object.entries(items).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([key,value])=>[key,`${count(value)} (${share(value,total)})`]);};
      const totals={tier:{},outcome:{},cause:{}};
      for(const day of data.concierge?.days||[])for(const [key,field] of [['tier','by_tier'],['outcome','by_outcome'],['cause','by_cause']])for(const [label,value] of Object.entries(day[field]||{}))totals[key][label]=(totals[key][label]||0)+value;
      const surfaces={};for(const day of data.interactions?.days||[])for(const [label,value] of Object.entries(day.by_surface||{}))surfaces[label]=(surfaces[label]||0)+value;
      const users=data.users||{};
      section('app','The app',[['Recorded actions, 30 days',count(data.interactions?.actions)],...tally(surfaces)],[data.interaction_coverage]);
      section('users','Users',[['Accounts',count(users.accounts)],['New today',count(users.accounts_created_today)],['With an email',pct(users.with_email_percent)],['Saved places now',count(users.current_saves)],['Plans now',count(users.current_plans)],['Plans per 100 accounts',count(users.plans_per_100_accounts)]],[data.data_coverage]);
      const figures=(data.money?.currencies||[]).flatMap(row=>[[`${row.currency} paid orders`,count(row.paid_orders)],[`${row.currency} customer spend`,money(row.customer_spend_cents,row.currency)],[`${row.currency} NAVI fees`,money(row.recorded_navi_fees_cents,row.currency)],[`${row.currency} refunded`,money(row.refunded_customer_cents,row.currency)]]);
      section('money','Money',figures.length?figures:[['Paid orders','None recorded']],[data.money_coverage,...(data.money?.unavailable_streams||[]).map(item=>`Not connected: ${item}`)]);
      const marketing=data.marketing||{};
      section('marketing','Marketing',[['Campaign codes',count(marketing.campaigns)],['Verified sign-ups',count(marketing.verified_signups)],['Survey answers',count(marketing.survey_accounts)],['Sign-ups per 100 accounts',count(marketing.signups_per_100_accounts)]],[data.marketing_coverage]);
      const concierge=data.concierge||{};
      section('concierge','NAVI AI model concierge',[['Questions, 30 days',count(concierge.questions)],['Turns',count(concierge.turns)],['Helper calls per 100 questions',count(concierge.helper_calls_per_100)],['Test pass rate (latest 10 runs)',pct(data.simulation_pass_percent)],...tally(totals.outcome).map(([k,v])=>[`Outcome: ${k}`,v]),...tally(totals.tier).map(([k,v])=>[`Tier: ${k}`,v])],
        [data.concierge_coverage,data.simulation_coverage,...(data.simulations||[]).slice(0,5).map(run=>`${run.id}: ${run.passed} of ${run.questions} passed (${share(run.passed,run.questions)})${run.fit_scored==null?'':` · fit ${run.fit_passed} of ${run.fit_scored}`}`),`Causes: ${tally(totals.cause).map(([k,v])=>`${k} ${v}`).join(' · ')||'None recorded'}`]);
      section('data','NAVI data',[['Live cities',count(data.markets?.length)]],[data.market_coverage,(data.markets||[]).map(city=>city.name).join(', ')]);
      const system=data.system||{};
      section('system','System health',[['Requests observed',count(system.requests_observed)],['Server failures',count(system.server_failures)],['Failure rate',system.requests_observed?share(system.server_failures,system.requests_observed):'Unavailable']],[data.system_coverage,...(system.failures||[]).slice(0,3).map(row=>`${row.status} ${row.route} · ${row.duration_ms} ms`)]);
      section('agents','Agents',(data.agents||[]).map(row=>[row.title,stateLabel(row)]),[data.agent_coverage]);
      status.textContent=`Updated ${new Date(data.read_at).toLocaleString()}.`;
    } catch(error) {if(ticket===generation&&person?.user_id===owner){target.replaceChildren();status.textContent=error.message;}}
    await register();
  }
  // Money's register (Ammar only): who bills for each seat's model. Names and
  // key aliases only; an account counts as verified only once Ammar marks it,
  // and a date the provider hasn't given shows Unknown.
  let billing=null,editing=null;
  const known=value=>value||'Unknown';
  const day=value=>value?new Date(value).toLocaleString():'Unknown';
  const usd=value=>value==null?'Unknown':Number(value).toLocaleString(undefined,{style:'currency',currency:'USD',maximumFractionDigits:Number(value)<1?4:2});
  const amounts=map=>{const rows=Object.entries(map||{});return rows.length?rows.map(([currency,value])=>Number(value).toLocaleString(undefined,{style:'currency',currency})).join(' + '):'None recorded';};
  const dateOnly=value=>value?new Date(`${String(value).slice(0,10)}T12:00:00`).toLocaleDateString():'Unknown';
  // Ammar's Money view: this month's money first, then each provider and each
  // agent. Usage reset, subscription renewal and invoice due date are shown
  // separately, since they're often different dates.
  function drawMoney(view) {
    const top=el('moneyHeadline');top.replaceChildren();
    for(const [label,value] of [['Billed this month',amounts(view.billed)],['Estimated usage',`${usd(view.usage_usd)}${view.jobs_without_cost?` · ${view.jobs_without_cost} job${view.jobs_without_cost===1?'':'s'} with no cost yet`:''}`],['Committed subscriptions',amounts(view.committed_subscriptions)],['Remaining credits',amounts(view.remaining_credits)],['Projected month-end',usd(view.projected_month_end_usd)],['Budget remaining',view.budget_usd==null?'No budget set':usd(view.budget_remaining_usd)]]) {
      const box=document.createElement('div');box.className='vitals-figure';box.append(node('dt',label),node('dd',value));top.append(box);
    }
    const [week,month]=view.cost_per_accepted_change;
    el('moneyPerChange').textContent=`Cost per accepted change: ${week.accepted_changes?usd(week.cost_per_accepted_change_usd):'no merged agent PR'} over 7 days (${usd(week.agent_spend_usd)} across ${week.jobs} jobs), ${month.accepted_changes?usd(month.cost_per_accepted_change_usd):'no merged agent PR'} over 30 days. Every job counts, retries included.`;
    el('moneyBasis').textContent=view.basis;
    const providers=el('moneyProviders');providers.replaceChildren();
    if(!view.providers.length)providers.append(node('p','No provider accounts yet: add them in the register below.','empty-state'));
    for(const row of view.providers) {
      const card=document.createElement('details');card.className='vitals-area money-provider';
      card.append(node('summary',`${row.company} · ${row.account_label} · ${usd(row.usage_this_month_usd)} this month${row.verified?'':' · not verified'}`));
      const facts=document.createElement('dl');facts.className='vital-figures review-facts';
      for(const [label,value] of [['Source',known(row.source)],['Last sync',day(row.last_sync)],['Billing period',row.billing_period?`${dateOnly(row.billing_period[0])} to ${dateOnly(row.billing_period[1])}`:'Unknown'],['Usage resets',row.usage_resets_at?day(row.usage_resets_at):`Unknown${row.reset_rule?` (${row.reset_rule})`:''}`],['Subscription renews',dateOnly(row.subscription_renews_on)],['Invoice due',dateOnly(row.invoice_due_on)],['Subscription',row.subscription_amount==null?'Unknown':`${row.subscription_amount} ${row.currency}`],['Credit left',row.credit_balance==null?'Unknown':`${row.credit_balance} ${row.currency} on ${dateOnly(row.credit_as_of)}`],['Attributed seats',row.attributed_seats.join(', ')||'None']])facts.append(node('dt',label),node('dd',value));
      card.append(facts);providers.append(card);
    }
    const agentsBox=el('moneyAgents');agentsBox.replaceChildren();
    if(!view.agents.length)agentsBox.append(node('p','No agent jobs this month yet.','empty-state'));
    for(const row of view.agents) {
      const card=document.createElement('details');card.className='vitals-area money-agent';
      card.append(node('summary',`${row.title} · ${usd(row.spend_usd)} · ${row.jobs} job${row.jobs===1?'':'s'}`));
      const facts=document.createElement('dl');facts.className='vital-figures review-facts';
      const basis={provider:"the provider's charge",estimate:'an estimate from your prices','no price':'no price entered','not reported':'not reported'};
      for(const [label,value] of [['Input tokens',count(row.input_tokens)],['Output tokens',count(row.output_tokens)],['Cached tokens',count(row.cached_tokens)],['Cost from',row.basis.map(key=>basis[key]||key).join(', ')],['Accepted changes this month',count(row.accepted_changes)]])facts.append(node('dt',label),node('dd',value));
      card.append(facts);agentsBox.append(card);
    }
  }
  // The provider balance (Ammar, 18 November 2026): the Money department runs
  // it; Ammar sees where the month's tokens went and may switch Auto here.
  function drawBalance(state) {
    const box=el('moneyBalance');box.replaceChildren();box.hidden=!state;
    if(!state)return;
    const tokens=key=>count(state.tokens?.[key]||0);
    box.append(node('h4','Provider balance'),node('p',`Auto ${state.auto?'on':'off'}${state.updated_by?` · last set by ${state.updated_by==='ammar'?'you':name(state.updated_by)}${state.updated_at?` ${when(state.updated_at)}`:''}`:' · never set'}. With Auto on, each Hermes seat's job runs on whichever of Hermes and OpenCode Go has used less of its monthly amount this month. Muse Code runs only Muse Spark and is never moved.`,'money-balance-note'));
    const facts=document.createElement('dl');facts.className='vital-figures review-facts';
    const per=key=>state.load?.[key]==null?'no monthly amount':`${count(Math.round(state.load[key]))} tokens per $`;
    for(const [label,value] of [['Hermes (Nous)',`${state.hermes_monthly_usd==null?'Amount not set':`$${state.hermes_monthly_usd} a month`} · ${tokens('hermes')} tokens · ${per('hermes')}`],['OpenCode Go',`${state.opencode_monthly_usd==null?'Amount not set':`$${state.opencode_monthly_usd} a month`} · ${tokens('opencode')} tokens · ${per('opencode')}`],['Muse Code',`${state.muse_code_monthly_usd==null?'Amount not set':`$${state.muse_code_monthly_usd} a month`} · ${tokens('muse-code')} tokens`],['Next Hermes job',state.auto?(state.next_runner==='opencode'?'OpenCode Go':state.next_runner==='hermes'?'Hermes':'No runner has an amount'):'Its own runner (Auto off)']])facts.append(node('dt',label),node('dd',value));
    box.append(facts);
    const form=document.createElement('form');form.id='moneyBalanceForm';form.className='money-balance-form';
    const toggle=document.createElement('label');toggle.className='balance-toggle';
    const check=document.createElement('input');check.type='checkbox';check.name='auto';check.checked=state.auto;check.setAttribute('role','switch');
    toggle.append(check,node('span','Balance Hermes and OpenCode Go automatically'));form.append(toggle);
    for(const [key,label] of [['hermes_monthly_usd','Hermes, USD a month'],['opencode_monthly_usd','OpenCode Go, USD a month'],['muse_code_monthly_usd','Muse Code, USD a month']]) {
      const field=node('label',label);const input=document.createElement('input');input.type='number';input.min='0';input.step='0.01';input.name=key;input.inputMode='decimal';input.value=state[key]??'';field.append(input);form.append(field);
    }
    const save=node('button','Save balance');save.type='submit';form.append(save);
    form.addEventListener('submit',async event=>{
      event.preventDefault();const values={auto:check.checked};
      for(const key of ['hermes_monthly_usd','opencode_monthly_usd','muse_code_monthly_usd']){const value=form.elements[key].value;if(value!=='')values[key]=value;}
      await billingWrite('/billing/routing','PUT',values);
    });
    box.append(form);
  }
  async function register() {
    const ticket=generation,owner=person?.user_id,status=el('registerStatus');
    try {
      const [data,view,balance]=await Promise.all([request(`${base}/billing`),request(`${base}/billing/money`),request(`${base}/billing/routing`).catch(()=>null)]);
      if(ticket!==generation||person?.user_id!==owner)return;
      billing=data;drawRegister();drawMoney(view);drawBalance(balance);
      status.textContent=`${data.accounts.length} account${data.accounts.length===1?'':'s'} · ${data.unassigned.length} seat model${data.unassigned.length===1?'':'s'} with no billing service yet.`;
    } catch(error) {if(ticket===generation)status.textContent=error.message;}
  }
  function drawRegister() {
    const list=el('registerAccounts');list.replaceChildren();
    if(!billing.accounts.length)list.append(node('p','No billing accounts yet. Add each one you connect, then mark it verified once you have checked it yourself.','empty-state'));
    for(const account of billing.accounts) {
      const card=document.createElement('article');card.className='engineering-vital-card register-account';
      card.append(node('h3',`${account.company} · ${account.account_label}`),node('p',account.verified?`Verified by you ${new Date(account.verified_at).toLocaleDateString()}`:'Not verified',account.verified?'register-verified':'register-unverified'));
      const facts=document.createElement('dl');facts.className='vital-figures review-facts';
      for(const [label,value] of [['Administrator',known(account.administrator)],['Plan',known(account.plan)],['Usage limit',known(account.usage_limit)],['Usage resets',account.usage_resets_at?day(account.usage_resets_at):`Unknown${account.reset_rule?` (${account.reset_rule})`:''}`],['Subscription renews',known(account.subscription_renews_on)],['Invoice from',known(account.invoice_source)],['Invoice due',known(account.invoice_due_on)],['Responsible team',known(account.responsible_team)]])facts.append(node('dt',label),node('dd',value));
      card.append(facts);
      const services=billing.services.filter(row=>row.account_id===account.id);
      if(services.length)card.append(node('p',`Services: ${services.map(row=>`${row.service}${row.runner?` (${row.runner})`:''}${row.key_alias?` · key alias ${row.key_alias}`:''}`).join('; ')}`));
      const edit=node('button','Edit');edit.type='button';edit.addEventListener('click',()=>editAccount(account));card.append(edit);
      if(!account.verified){const verify=node('button','Mark verified');verify.type='button';verify.addEventListener('click',()=>billingWrite(`/billing/accounts/${account.id}/verify`,'POST',{}));card.append(verify);}
      list.append(card);
    }
    for(const form of ['registerServiceForm','registerChargeForm']) {
      el(form).elements.account_id.replaceChildren(...billing.accounts.map(row=>{const option=node('option',`${row.company} · ${row.account_label}`);option.value=row.id;return option;}));
      el(form).hidden=!billing.accounts.length;
    }
    const seats=el('registerSeats');seats.replaceChildren();
    for(const seat of billing.seats) {
      const label=node('label',`${seat.title} · ${seat.model} on ${seat.runner}`);label.className='register-seat';
      const select=document.createElement('select');select.setAttribute('aria-label',`Billing service for ${seat.title}, ${seat.model}`);
      select.append(Object.assign(node('option','No service yet'),{value:''}));
      for(const service of billing.services.filter(row=>!row.runner||row.runner===seat.runner)) {
        const account=billing.accounts.find(row=>row.id===service.account_id);
        const option=node('option',`${account?.company||''} · ${service.service}`);option.value=service.id;select.append(option);
      }
      select.value=seat.service_id||'';
      select.addEventListener('change',()=>billingWrite(`/billing/seats/${seat.agent}/${seat.model}`,'PUT',{service_id:select.value||null}));
      label.append(select);seats.append(label);
    }
  }
  function editAccount(account) {
    editing=account.id;const form=el('registerAccountForm');form.closest('details').open=true;
    for(const key of ['company','account_label','administrator','plan','subscription_renews_on','usage_limit','reset_rule','invoice_source','invoice_due_on','responsible_team','notes','currency','subscription_amount','credit_balance','credit_as_of'])form.elements[key].value=account[key]??'';
    form.elements.usage_resets_at.value=account.usage_resets_at?account.usage_resets_at.slice(0,16):'';
    el('registerAccountSave').textContent='Save changes (clears verification if facts change)';form.elements.company.focus();
  }
  async function billingWrite(path,method,body) {
    const status=el('registerStatus');status.textContent='Saving…';
    try {await request(`${base}${path}`,{method,headers:{'X-Navi-HQ':'1'},body:JSON.stringify(body)});status.textContent='Saved.';await register();return true;}
    catch(error){status.textContent=error.message;return false;}
  }
  el('registerAccountForm').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget,values=Object.fromEntries(new FormData(form));
    for(const key of Object.keys(values))if(values[key]==='')values[key]=null;
    if(values.usage_resets_at)values.usage_resets_at=new Date(values.usage_resets_at).toISOString();
    if(await billingWrite(editing?`/billing/accounts/${editing}`:'/billing/accounts',editing?'PUT':'POST',values)){editing=null;form.reset();el('registerAccountSave').textContent='Add account';}
  });
  el('registerServiceForm').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget,values=Object.fromEntries(new FormData(form));
    for(const key of Object.keys(values))if(values[key]==='')values[key]=null;
    if(await billingWrite('/billing/services','POST',values))form.reset();
  });
  el('registerChargeForm').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget,values=Object.fromEntries(new FormData(form));
    for(const key of Object.keys(values))if(values[key]==='')values[key]=null;
    if(await billingWrite('/billing/charges','POST',values))form.reset();
  });
  el('registerBudgetForm').addEventListener('submit',async event=>{
    event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget));
    await billingWrite('/billing/budget','PUT',values);
  });
  for(const key of tabs) {
    const button=el(`tab${key[0].toUpperCase()}${key.slice(1)}`);
    button.addEventListener('click',()=>showTab(key));
    // Arrow keys move between tabs, as VoiceOver and keyboard users expect.
    button.addEventListener('keydown',event=>{
      const step=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0;if(!step)return;
      event.preventDefault();const next=tabs[(tabs.indexOf(key)+step+tabs.length)%tabs.length];
      showTab(next);el(`tab${next[0].toUpperCase()}${next.slice(1)}`).focus();
    });
  }
  window.addEventListener('hashchange',()=>{if(enabled&&site==='agents')route(location.hash);});
  el('agentsSearchJump').addEventListener('click',()=>{showTab('agents');focus('list');el('agentSearch').focus();});
  el('agentSearch').addEventListener('input',event=>{query=event.currentTarget.value;drawRoster();});
  el('chatBack').addEventListener('click',()=>{focus('list');el('agentSearch').focus();});
  el('jobBack').addEventListener('click',()=>{focus(agent||room?'chat':'list');el('agentSessionTitle').scrollIntoView?.({block:'start'});});
  el('engineeringRefresh').addEventListener('click',()=>{if(tab==='vitals')agentVitals();refresh();});
  el('engineeringVitalsRefresh').addEventListener('click',vitals);
  el('agentMessageForm').addEventListener('submit',event=>{event.preventDefault();send(event.currentTarget.elements.text.value);});
  el('workContinue').addEventListener('submit',event=>{event.preventDefault();continueJob(event.currentTarget.elements.text.value);});
  el('reviewApprove').addEventListener('click',approve);
  el('engineeringStop').addEventListener('click',async()=>{if(!selected)return;try{await post(`/runs/${selected}/stop`,{});await refresh();}catch(error){el('engineeringStatus').textContent=error.message;}});
  return {configure,reset,open,leave,title,site};
})();
