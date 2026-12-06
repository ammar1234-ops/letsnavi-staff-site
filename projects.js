/* Private projects reuse the staff session, transport and lifecycle boundaries. */
'use strict';
const NaviProjects=(()=>{
  const el=id=>document.getElementById(id), root=()=>el('projectContent');
  let person=null,enabled=false,active=false,sequence=0,offset=0,selected=null,commentOffset=0,busy=false,cooldown=0,timer;
  const requests=new Map();
  const labels={development:'Development',board:'Admin',marketing:'Marketing',data:'Data'};
  function node(tag,value='',className){const n=document.createElement(tag);n.textContent=value;if(className)n.className=className;return n;}
  function button(label,run){const b=node('button',label);b.type='button';b.addEventListener('click',run);return b;}
  function input(form,label,name,type='text',max=200){const l=node('label',label),i=document.createElement(type==='textarea'?'textarea':'input');if(type!=='textarea')i.type=type;i.name=name;i.required=type!=='datetime-local';if(type!=='datetime-local')i.maxLength=max;l.append(i);form.append(l);return i;}
  function message(value){el('projectStatus').textContent=value;}
  function current(seq){return active&&enabled&&person&&seq===sequence;}
  function reset(){sequence++;person=null;enabled=false;active=false;selected=null;offset=0;commentOffset=0;busy=false;requests.clear();clearInterval(timer);cooldown=0;root().replaceChildren();message('');el('hqProjectsNav').hidden=true;el('hqProjects').hidden=true;}
  function leave(){active=false;sequence++;busy=false;el('projectRefresh').disabled=false;}
  function configure(p,on){if(person?.user_id!==p.user_id || JSON.stringify(person?.departments)!==JSON.stringify(p.departments))reset();person=p;enabled=on;el('hqProjectsNav').hidden=!on;if(!on){leave();root().replaceChildren();}}
  function state(){const waiting=Date.now()<cooldown;for(const b of root().querySelectorAll('button,input,select,textarea'))b.disabled=busy||waiting||b.dataset.locked==='1';el('projectRefresh').disabled=busy;}
  async function write(path,method,body){
    if(busy||Date.now()<cooldown)return false;
    const seq=sequence;busy=true;state();
    const key=path+JSON.stringify(body);let requestId=requests.get(key);if(!requestId){requestId=crypto.randomUUID();requests.set(key,requestId);}
    try{await request(path,{method,headers:{'X-Navi-HQ':'1'},body:JSON.stringify(method==='POST'?{...body,request_id:requestId}:body)});if(!current(seq))return false;requests.delete(key);message('Saved.');return true;}
    catch(error){if(current(seq)){message(error.status===409?'This project changed. Refresh before trying again.':error.message);if(error.status===429){cooldown=Date.now()+error.retryAfter*1000;clearInterval(timer);timer=setInterval(()=>{const seconds=Math.max(0,Math.ceil((cooldown-Date.now())/1000));message(seconds?`Try again in ${seconds}s.`:'You can make changes again.');state();if(!seconds)clearInterval(timer);},250);}if(error.status===401||error.status===403)failed(error);}return false;}
    finally{if(current(seq)){busy=false;state();}}
  }
  function composer(label){const d=document.createElement('details');d.append(node('summary',label));const f=document.createElement('form');d.append(f);root().append(d);return f;}
  async function load(){
    if(!enabled||!person||busy)return;
    const seq=++sequence;active=true;el('projectRefresh').disabled=true;message('Loading projects…');
    try{
      if(selected){
        const detail=await request(`/api/staff/hq/projects/${selected}?offset=${commentOffset}`);if(!current(seq))return;
        let people=[];if(detail.can_manage)people=await request(`/api/staff/hq/projects/${selected}/people`);if(!current(seq))return;renderDetail(detail,people);
      }else{const page=await request(`/api/staff/hq/projects?offset=${offset}`);if(!current(seq))return;renderList(page);}
      message('Projects updated.');
    }catch(error){if(current(seq)){root().replaceChildren();message(error.message);if(error.status===401||error.status===403)failed(error);}}
    finally{if(current(seq))el('projectRefresh').disabled=false;}
  }
  function renderList(page){
    root().replaceChildren();const form=composer('Create a project');input(form,'Project name','title');const label=node('label','Department'),select=document.createElement('select');select.name='department';
    for(const d of person.departments||person.workspaces){const o=node('option',labels[d]);o.value=d;select.append(o);}label.append(select);form.append(label,node('button','Create project'));
    form.addEventListener('submit',async e=>{e.preventDefault();const data=new FormData(form);if(await write('/api/staff/hq/projects','POST',{title:String(data.get('title')).trim(),department:data.get('department')}))await load();});
    if(!page.items.length)root().append(node('p','No projects on this page. Create a project to start.','empty-state'));
    for(const p of page.items){const card=node('article','','task-card');card.append(node('h3',p.title),node('p',`${labels[p.department]} · ${p.status}`),button(`Open ${p.title}`,()=>{selected=p.id;commentOffset=0;load();}));root().append(card);}
    const pager=node('div','','toolbar'),prev=button('Previous projects',()=>{offset=Math.max(0,offset-50);load();}),next=button('Next projects',()=>{offset+=50;load();});prev.disabled=offset===0;next.disabled=!page.has_more||offset>=10000;prev.dataset.locked=prev.disabled?'1':'0';next.dataset.locked=next.disabled?'1':'0';pager.append(prev,node('span',`Page ${offset/50+1}`),next);root().append(pager);
  }
  function renderDetail(detail,people){
    const p=detail.project;root().replaceChildren(button('All projects',()=>{selected=null;load();}));root().append(node('h3',p.title),node('p',`${labels[p.department]} · ${p.status} · Version ${p.version}`),node('p','Only invited current staff in this department can open this project. Milestone completion is self-reported.'));
    if(detail.can_manage){
      const l=node('label','Project status'),s=document.createElement('select');s.setAttribute('aria-label','Project status');for(const value of ['active','complete','archived']){const o=node('option',value);o.value=value;s.append(o);}s.value=p.status;s.addEventListener('change',async()=>{if(await write(`/api/staff/hq/projects/${p.id}`,'PATCH',{version:p.version,status:s.value}))await load();else s.value=p.status;});l.append(s);root().append(l);
      const team=composer('Manage project members');for(const colleague of people){const l=node('label',colleague.display_name||'Staff member'),i=document.createElement('input');i.type='checkbox';i.name='member';i.value=colleague.user_id;i.checked=detail.members.includes(colleague.user_id);if(colleague.user_id===person.user_id){i.disabled=true;i.dataset.locked='1';}l.prepend(i);team.append(l);}team.append(node('button','Save project members'));team.addEventListener('submit',async e=>{e.preventDefault();const ids=[person.user_id,...new FormData(team).getAll('member')];if(await write(`/api/staff/hq/projects/${p.id}/members`,'PUT',{version:p.version,user_ids:[...new Set(ids)]}))await load();});
    }
    root().append(node('h3','Milestones'));
    if(!detail.milestones.length)root().append(node('p','No milestones yet.'));
    for(const m of detail.milestones){const c=node('article','','task-card');c.append(node('h4',m.title),node('p',m.due_at?`Due ${new Date(m.due_at).toLocaleString()}`:'No deadline'));c.append(button(m.status==='complete'?'Reopen milestone':'Complete milestone',async()=>{if(await write(`/api/staff/hq/projects/${p.id}/milestones/${m.id}`,'PATCH',{version:m.version,status:m.status==='complete'?'open':'complete'}))await load();}));root().append(c);}
    const milestone=composer('Add milestone');input(milestone,'Milestone title','title');input(milestone,'Deadline (your local time)','due_at','datetime-local');milestone.append(node('button','Add milestone'));milestone.addEventListener('submit',async e=>{e.preventDefault();const data=new FormData(milestone),due=data.get('due_at'),date=due?new Date(due):null;if(date){const parts=String(due).split(/[-T:]/).map(Number);if(!Number.isFinite(date.getTime())||[date.getFullYear(),date.getMonth()+1,date.getDate(),date.getHours(),date.getMinutes()].some((v,i)=>v!==parts[i])){message('Choose a valid local date and time.');return;}}if(await write(`/api/staff/hq/projects/${p.id}/milestones`,'POST',{title:String(data.get('title')).trim(),due_at:date?date.toISOString():null}))await load();});
    root().append(node('h3','Project discussion'));
    const form=composer('Add a comment');input(form,'Comment','body','textarea',2000);form.append(node('button','Post comment'));form.addEventListener('submit',async e=>{e.preventDefault();if(await write(`/api/staff/hq/projects/${p.id}/comments`,'POST',{body:String(new FormData(form).get('body')).trim()})){commentOffset=0;await load();}});
    if(!detail.comments.length)root().append(node('p','No comments on this page.'));
    for(const c of detail.comments){const card=node('article','','task-card');card.append(node('p',c.body),node('p',`${c.author_id===person.user_id?'You':'Project teammate'} · ${new Date(c.created_at).toLocaleString()}`));root().append(card);}
    const paging=node('div','','toolbar');if(commentOffset)paging.append(button('Newer comments',()=>{commentOffset=Math.max(0,commentOffset-50);load();}));if(detail.comments_has_more&&commentOffset<10000)paging.append(button('Older comments',()=>{commentOffset+=50;load();}));root().append(paging);
    const history=document.createElement('details');history.append(node('summary','Recent activity (latest 50 changes)'));for(const change of detail.history||[])history.append(node('p',`${change.action.replaceAll('_',' ')} · Version ${change.version} · ${new Date(change.at).toLocaleString()}`));root().append(history);
    state();
  }
  el('projectRefresh').addEventListener('click',()=>{if(confirm('Refresh this view? Unsaved project form text will be discarded.'))load();});
  return {configure,reset,leave,open:()=>{active=true;load();}};
})();
