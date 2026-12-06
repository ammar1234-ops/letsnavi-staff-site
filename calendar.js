/* Private HQ calendar. Server permissions and event visibility remain authoritative. */
'use strict';
const NaviCalendar=(()=>{
  const el=id=>document.getElementById(id),root=()=>el('calendarContent');
  let person=null,enabled=false,editor=false,active=false,epoch=0,sequence=0,busy=false,dirty=false,rows=[],people=[],pending=null,cooldown=0,clock;
  let loaded=false,peopleReady=false,loading=false,selectedDay='',appliedDay='',appliedDays='30';
  const zone='America/Chicago',time=NaviCalendarTime;
  const labels={team:'TEAM · Everyone',restricted:'Invited staff only',board:'Admin',development:'Development',marketing:'Marketing',data:'Data'};
  const node=(tag,value)=>{const n=document.createElement(tag);n.textContent=value;return n;};
  const button=(label,action)=>{const b=node('button',label);b.type='button';b.addEventListener('click',action);return b;};
  function status(value){el('calendarStatus').textContent=value;}
  function reset(){epoch++;sequence++;clearInterval(clock);clock=null;person=null;enabled=false;editor=false;active=false;busy=false;dirty=false;rows=[];people=[];pending=null;cooldown=0;loaded=false;peopleReady=false;loading=false;selectedDay='';appliedDay='';appliedDays='30';root().replaceChildren();el('calendarReporting').replaceChildren();el('calendarOverview').replaceChildren();el('calendarExport').disabled=true;status('');el('calendarCoverage').textContent='';el('hqCalendar').hidden=true;el('hqCalendarNav').hidden=true;el('calendarRefresh').disabled=false;}
  function leave(){active=false;sequence++;loading=false;el('calendarRefresh').disabled=false;controls();}
  function configure(next,available,permissions){
    const allowed=permissions?.can_host_meetings===true&&permissions?.can_edit_calendars===true;
    if(person&&(person.user_id!==next.user_id||person.seat!==next.seat||editor!==allowed||JSON.stringify(person.departments)!==JSON.stringify(next.departments)))reset();
    person=next;enabled=available;editor=allowed;el('hqCalendarNav').hidden=!enabled;
    if(!enabled){leave();root().replaceChildren();el('calendarOverview').replaceChildren();rows=[];loaded=false;el('calendarExport').disabled=true;el('hqCalendar').hidden=true;}
  }
  function controls(){for(const c of root().querySelectorAll('[data-write],form input,form select'))c.disabled=busy||loading||Date.now()<cooldown;}
  async function write(path,method,body){
    if(!person||!enabled||busy||loading||Date.now()<cooldown)return false;
    busy=true;const ticket=epoch,id=person.user_id;controls();
    try{await request(path,{method,headers:{'X-Navi-HQ':'1'},body:JSON.stringify(body)});if(ticket!==epoch||person?.user_id!==id)return false;dirty=false;return true;}
    catch(error){if(ticket!==epoch||person?.user_id!==id)return false;if(error.status===401){failed(error);return false;}if(error.status===403){status('You no longer have permission to change this meeting. Your draft is retained; refresh your staff access.');return false;}
      if(error.status===429){cooldown=Date.now()+error.retryAfter*1000;clearInterval(clock);clock=setInterval(()=>{if(ticket!==epoch)return;const seconds=Math.ceil((cooldown-Date.now())/1000);status(seconds>0?`Wait ${seconds}s before changing a meeting or RSVP.`:'You can make changes again.');controls();if(seconds<=0)clearInterval(clock);},250);}else status(error.status===409?'This meeting changed. Refresh before trying again.':error.message);return false;}
    finally{if(ticket===epoch&&person?.user_id===id){busy=false;controls();}}
  }
  const formFields=['title','scope','starts_at','ends_at','recurrence','until','join_url'];
  function input(form,label,name,type='text'){const l=node('label',label),i=document.createElement('input');i.name=name;i.type=type;if(name==='title')i.maxLength=200;l.append(i);form.append(l);return i;}
  function select(form,label,name,options){const l=node('label',label),s=document.createElement('select');s.name=name;for(const [key,value] of options){const o=node('option',value);o.value=key;s.append(o);}l.append(s);form.append(l);return s;}
  function composer(row=null){
    const details=document.createElement('details');details.id='meetingComposer';details.open=Boolean(row);details.append(node('summary',row?'Edit the whole meeting series':'Host a meeting'));
    const f=document.createElement('form');f.id='meetingForm';details.append(f);
    const meetingZone=row?.timezone||zone;
    f.append(node('p',`Meeting times and recurrence use ${meetingZone}, regardless of your device timezone. Connect Outlook below to publish your hosted meetings. Calendar downloads are separate snapshots.`));
    input(f,'Meeting title','title').required=true;input(f,'Teams or Google Meet link (optional)','join_url','url');
    const scopes=['team',...(person.departments||person.workspaces),'restricted'];select(f,'Who can see this meeting?','scope',[...new Set(scopes)].map(k=>[k,labels[k]]));
    input(f,`Starts (${meetingZone})`,'starts_at','datetime-local').required=true;input(f,`Ends (${meetingZone})`,'ends_at','datetime-local').required=true;
    select(f,'Repeat','recurrence',[['none','Does not repeat'],['weekdays','Every weekday'],['weekly','Every week on this weekday']]);
    input(f,'Last date for recurring series','until','date');
    const invite=node('fieldset','');invite.append(node('legend','Invite specific staff (optional)'));
    for(const p of people){const l=node('label',p.display_name||'Staff member'),i=document.createElement('input');i.type='checkbox';i.name='invited';i.value=p.user_id;i.checked=Boolean(row?.invited_ids.includes(p.user_id));l.prepend(i);invite.append(l);}f.append(invite);
    if(!peopleReady)f.append(node('p','Staff invitations are temporarily unavailable. Refresh the calendar to host or edit meetings. Existing meetings and RSVPs still work.'));
    if(row){for(const key of formFields)f.elements[key].value=key==='starts_at'||key==='ends_at'?time.local(row[key],meetingZone):row[key]||'';}
    else f.elements.scope.value=person.seat==='board_coo'||person.seat==='board_cfo'?'board':person.seat==='developer_3'?'development':'team';
    const submit=node('button',row?'Save meeting series':'Create meeting');submit.dataset.write='1';f.append(submit);
    if(row){const discard=button('Discard edit',()=>{dirty=false;render();});discard.dataset.write='1';f.append(discard);}
    f.addEventListener('input',()=>{dirty=true;});
    f.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(f);let body;
      if(!peopleReady){status('Refresh the staff invitation list before saving a meeting.');return;}
      try{body={title:String(data.get('title')).trim(),scope:data.get('scope'),starts_at:time.instant(data.get('starts_at'),meetingZone),ends_at:time.instant(data.get('ends_at'),meetingZone),timezone:meetingZone,join_url:data.get('join_url')||null,recurrence:data.get('recurrence'),until:data.get('recurrence')==='none'?null:(data.get('until')||null),invited_ids:data.getAll('invited')};}
      catch(error){status(error.message);return;}
      if(body.recurrence!=='none'&&!body.until){status('Choose the last date for this recurring series.');return;}
      if(new Date(body.ends_at)<=new Date(body.starts_at)){status('End the meeting after it starts.');return;}
      if(new Date(body.ends_at)-new Date(body.starts_at)>86400000){status('Meetings can last at most 24 hours.');return;}
      if(row){if(await write(`/api/staff/hq/meetings/${row.id}`,'PUT',{...body,version:row.version}))await load();}
      else{const fingerprint=JSON.stringify(body);if(!pending||pending.fingerprint!==fingerprint)pending={fingerprint,id:crypto.randomUUID()};if(await write('/api/staff/hq/meetings','POST',{...body,request_id:pending.id})){pending=null;await load();}}
    });return details;
  }
  function render(){
    root().replaceChildren();if(editor)root().append(composer());
    else root().append(node('p','You can view your meetings and respond. Only the CEO, CFO/CLO, COO and CTO can host or edit calendars.'));
    if(!rows.length)root().append(node('p','No meetings in this date range.'));
    const visible=rows.filter(row=>!selectedDay||intersectsDay(row,selectedDay));
    if(rows.length&&!visible.length)root().append(node('p','No meetings on this day. Choose another day or show all meetings.'));
    for(const row of visible){const card=node('article','');card.className='task-card';card.append(node('h3',row.title));
      const options={dateStyle:'medium',timeStyle:'short',timeZone:row.timezone};card.append(node('p',`${new Date(row.occurs_at).toLocaleString('en-US',options)} – ${new Date(row.occurs_until).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:row.timezone})} · ${row.timezone}`),node('p',`${labels[row.scope]} · ${row.status}${row.recurrence==='none'?'':' · Repeating series'}`));
      if(row.outlook_status)card.append(node('p',`Outlook: ${row.outlook_status}`));
      if(row.status==='active'&&(row.join_url||row.outlook_join_url)){let url;try{url=new URL(row.join_url||row.outlook_join_url);}catch{}if(url?.protocol==='https:'&&['teams.microsoft.com','teams.live.com','meet.google.com'].includes(url.hostname)){const a=node('a','Join meeting');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';card.append(a);}}
      if(row.status==='active'){
        card.append(node('p',`Your response: ${row.response}${row.recurrence==='none'?'':' (whole series)'}`));
        const actions=node('div','');actions.className='toolbar';
        for(const [value,label] of [['accepted','Accept'],['declined','Decline']]){const b=button(label,async()=>{if(dirty&&!confirm('Discard the unsaved meeting form?'))return;if(await write(`/api/staff/hq/meetings/${row.id}/rsvp`,'PUT',{response:value,version:row.response_version,meeting_version:row.version}))await load();});b.dataset.write='1';actions.append(b);}
        if(editor&&row.can_manage){const edit=button('Edit series',()=>{if(dirty&&!confirm('Discard the unsaved meeting form?'))return;dirty=false;el('meetingComposer')?.replaceWith(composer(row));el('meetingComposer').scrollIntoView({block:'nearest'});});edit.dataset.write='1';actions.append(edit);const cancel=button('Cancel series',async()=>{if(confirm('Cancel this meeting and all its recurring dates?')&&await write(`/api/staff/hq/meetings/${row.id}/cancel`,'POST',{version:row.version}))await load();});cancel.dataset.write='1';actions.append(cancel);}
        if(editor&&row.created_by===person.user_id&&NaviWorkspace.hasOutlook()){const sync=button('Sync to Outlook',async()=>{if(await write(`/api/staff/hq/microsoft/meetings/${row.id}`,'POST',{}))await load();});sync.dataset.write='1';actions.append(sync);}
        card.append(actions);
      }root().append(card);
    }controls();
  }
  function intersectsDay(row,day){return time.local(row.occurs_at,zone).slice(0,10)<=day&&time.local(new Date(new Date(row.occurs_until)-1),zone).slice(0,10)>=day;}
  function overview(){
    const grid=el('calendarOverview');grid.replaceChildren();
    const all=button('All meetings',()=>chooseDay(''));all.setAttribute('aria-pressed',String(!selectedDay));grid.append(all);
    for(let i=0;i<Number(appliedDays);i++){
      const day=time.addDays(appliedDay,i),count=rows.filter(row=>row.status==='active'&&intersectsDay(row,day)).length;
      const label=new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'});
      const b=button(`${label} · ${count} meeting${count===1?'':'s'}`,()=>chooseDay(day));b.setAttribute('aria-pressed',String(selectedDay===day));grid.append(b);
    }
  }
  function chooseDay(day){if(dirty&&!confirm('Discard the unsaved meeting form?'))return;dirty=false;selectedDay=day;overview();render();}
  async function load(){
    if(!person||!enabled||!active||busy)return;
    const ticket=epoch,seq=++sequence,id=person.user_id;loading=true;controls();el('calendarRefresh').disabled=true;status('Loading calendar…');
    const day=el('calendarStart').value,days=el('calendarDays').value;
    try{
      const start=time.instant(`${day}T00:00`,zone),end=time.instant(`${time.addDays(day,Number(days))}T00:00`,zone);
      const [meetings,colleagues]=await Promise.allSettled([request(`/api/staff/hq/meetings?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`),editor?request('/api/staff/hq/meetings/people'):Promise.resolve([])]);
      if(ticket!==epoch||seq!==sequence||person?.user_id!==id||!active)return;
      if(colleagues.status==='rejected'&&colleagues.reason.status===401)throw colleagues.reason;
      if(meetings.status==='rejected')throw meetings.reason;
      const page=meetings.value;rows=page.items;peopleReady=colleagues.status==='fulfilled';people=peopleReady?colleagues.value:[];dirty=false;loaded=true;selectedDay='';appliedDay=day;appliedDays=days;
      overview();render();NaviWorkspace.schedule(day,days);el('calendarExport').disabled=!rows.length;el('calendarCoverage').textContent=`${page.coverage} Read ${new Date(page.read_at).toLocaleString()}.`;status(peopleReady?'Calendar updated.':'Meetings loaded. Staff invitations are unavailable; refresh before hosting or editing.');
    }catch(error){if(ticket!==epoch||seq!==sequence||!active)return;if(error.status===401){failed(error);return;}
      el('calendarExport').disabled=true;
      if(!loaded){root().replaceChildren();el('calendarOverview').replaceChildren();}
      status((loaded?'Showing the previous loaded calendar. ':'')+(error.status===403?'You do not currently have calendar access. Refresh staff access or contact your administrator.':error.status===503?'Calendar is unavailable for this date range. Try fewer days or refresh.':error.message));}
    finally{if(ticket===epoch&&seq===sequence){loading=false;controls();el('calendarRefresh').disabled=false;}}
  }
  el('calendarRefresh').addEventListener('click',()=>{if(!dirty||confirm('Refresh and discard the unsaved meeting form?'))load();});
  for(const id of ['calendarStart','calendarDays'])el(id).addEventListener('change',()=>{if(busy||dirty&&!confirm('Change dates and discard the unsaved meeting form?')){el('calendarStart').value=appliedDay;el('calendarDays').value=appliedDays;return;}load();});
  el('calendarToday').addEventListener('click',()=>{if(busy||dirty&&!confirm('Go to today and discard the unsaved meeting form?'))return;el('calendarStart').value=time.local(new Date(),zone).slice(0,10);load();});
  el('calendarExport').addEventListener('click',()=>{
    if(!active||!loaded||el('calendarExport').disabled)return;
    const url=URL.createObjectURL(new Blob([time.calendar(rows)],{type:'text/calendar;charset=utf-8'})),a=document.createElement('a');
    a.href=url;a.download=`letsnavi-hq-${appliedDay}.ics`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    status('Downloaded private meetings in the loaded range. Import into Outlook or Google Calendar. This snapshot does not sync changes or send invitations.');
  });
  return {configure,reset,leave,open:()=>{active=true;NaviWorkspace.calendar();if(!el('calendarStart').value)el('calendarStart').value=time.local(new Date(),zone).split('T')[0];if(!dirty)load();}};
})();
