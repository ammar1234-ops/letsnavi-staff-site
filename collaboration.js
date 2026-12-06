/* Private channel discussions and plain-text SOPs. Drafts live only in memory. */
'use strict';
const NaviCollaboration=(()=>{
  const el=id=>document.getElementById(id),node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
  let person=null,enabled=false,active=false,epoch=0,seq=0,busy=false,cooldown=0,timer,channel='',mode='messages',offset=0,hasMore=false,choices=[],drafts=new Map();
  const root=()=>el('collaborationContent'),status=t=>{el('collaborationStatus').textContent=t;};
  function reset(){epoch++;seq++;person=null;enabled=false;active=false;busy=false;channel='';mode='messages';el('collaborationMode').value=mode;offset=0;choices=[];drafts.clear();clearInterval(timer);cooldown=0;root().replaceChildren();status('');el('collaborationChannel').replaceChildren();el('hqCollaboration').hidden=true;el('hqCollaborationNav').hidden=true;}
  function configure(next,on){if(person&&(person.user_id!==next.user_id||person.seat!==next.seat))reset();person=next;enabled=on;el('hqCollaborationNav').hidden=!on;if(!on)reset();}
  function leave(){active=false;seq++;}
  function valid(e,s){return active&&enabled&&person&&e===epoch&&s===seq;}
  const key=()=>`${channel}/${mode}`,currentDraft=()=>{if(!drafts.has(key()))drafts.set(key(),{request_id:crypto.randomUUID(),body:'',title:'',version:0});return drafts.get(key());};
  function controls(){el('collaborationChannel').disabled=busy;el('collaborationMode').disabled=busy;const wait=Math.max(0,Math.ceil((cooldown-Date.now())/1000));for(const b of root().querySelectorAll('[data-write]')){b.disabled=busy||wait>0;b.textContent=wait?`Try again in ${wait}s`:b.dataset.label;}for(const b of root().querySelectorAll('input,textarea'))b.disabled=busy;if(!wait)clearInterval(timer);}
  function button(text,action){const b=node('button',text);b.type='button';b.addEventListener('click',action);return b;}
  function render(page){
    root().replaceChildren();hasMore=page.has_more;
    const draft=currentDraft(),canWrite=mode==='messages'||choices.find(c=>c.name===channel)?.can_publish;
    if(canWrite){
      const form=document.createElement('form');form.className='hq-collaboration-form';form.append(node('h3',draft.id?'Edit SOP':mode==='messages'?'Message your team':'Publish an SOP'));
      if(mode==='sops'){const label=node('label','Title'),input=document.createElement('input');input.maxLength=200;input.required=true;input.value=draft.title;input.addEventListener('input',()=>draft.title=input.value);label.append(input);form.append(label);}
      const label=node('label',mode==='messages'?'Message':'Instructions'),text=document.createElement('textarea');text.rows=mode==='messages'?3:8;text.maxLength=mode==='messages'?4000:20000;text.required=true;text.value=draft.body;text.addEventListener('input',()=>draft.body=text.value);label.append(text);form.append(label);
      const send=node('button',mode==='messages'?'Send message':'Save SOP');send.type='submit';send.dataset.write='1';send.dataset.label=send.textContent;form.append(send);
      if(draft.id)form.append(button('Discard edit',()=>{drafts.delete(key());load();}));
      form.addEventListener('submit',event=>{event.preventDefault();save(draft);});root().append(form);
    }
    if(!page.items.length)root().append(node('p',mode==='messages'?'No messages in this channel yet.':'No SOPs in this channel yet.'));
    for(const row of page.items){const article=node('article','');article.className='task-card';
      if(mode==='sops'){article.append(node('h3',row.title),node('p',`Version ${row.version} · ${new Date(row.updated_at).toLocaleString()}`));}
      else article.append(node('p',`${row.author_name||'Name not set'} · ${new Date(row.created_at).toLocaleString()}`));
      const body=node('p',row.body);body.className='hq-plain-text';article.append(body);
      if(mode==='sops')article.append(button('Revision history',async()=>{const e=epoch,s=seq,c=channel;try{const history=await request(`/api/staff/hq/channels/${encodeURIComponent(c)}/sops/${encodeURIComponent(row.id)}/history`);if(!valid(e,s)||!root().contains(article))return;const revisions=node('section','');revisions.append(node('h4','Recent revisions'));for(const revision of history.items){const content=node('p',`Version ${revision.version} � ${revision.title}\n${revision.body}`);content.className='hq-plain-text';revisions.append(content);}article.append(revisions);}catch(error){if(valid(e,s)){status(error.message);if(error.status===401||error.status===403)failed(error);}}}));
      if(mode==='sops'&&row.can_edit)article.append(button('Edit SOP',()=>{if(currentDraft().body&&!confirm('Replace the current unsaved draft with this SOP?'))return;drafts.set(key(),{...row});render(page);}));
      root().append(article);
    }
    const pager=node('div','');pager.className='toolbar';const previous=button('Newer',()=>{offset=Math.max(0,offset-50);load();});previous.disabled=offset===0;const next=button('Older',()=>{offset+=50;load();});next.disabled=!hasMore||offset>=10000;pager.append(previous,node('span',`Page ${offset/50+1}`),next);root().append(pager);controls();
  }
  async function load(){
    if(!enabled||!active||busy||!channel)return;const e=epoch,s=++seq;status('Loading channel…');root().replaceChildren();
    try{const page=await request(`/api/staff/hq/channels/${encodeURIComponent(channel)}/${mode}?offset=${offset}`);if(!valid(e,s))return;render(page);status(`${channel} · ${mode==='messages'?'Chat':'SOPs'} updated.`);}
    catch(error){if(valid(e,s)){status(error.message);if(error.status===401||error.status===403)failed(error);}}
  }
  async function save(draft){
    if(busy||Date.now()<cooldown)return;const e=epoch,s=++seq,c=channel,m=mode,k=key();busy=true;controls();
    const body=m==='messages'?{request_id:draft.request_id,body:draft.body}:{request_id:draft.request_id,version:draft.version,title:draft.title,body:draft.body};
    try{await request(`/api/staff/hq/channels/${encodeURIComponent(c)}/${m}${draft.id?`/${encodeURIComponent(draft.id)}`:''}`,{method:draft.id?'PUT':'POST',headers:{'X-Navi-HQ':'1'},body:JSON.stringify(body)});
      if(!valid(e,s))return;drafts.delete(k);busy=false;offset=0;await load();}
    catch(error){if(valid(e,s)){status(error.status===409?'This changed. Your draft is retained; refresh and compare before editing again.':error.message);if(error.status===429){cooldown=Date.now()+error.retryAfter*1000;clearInterval(timer);timer=setInterval(controls,250);}if(error.status===401||error.status===403)failed(error);}}
    finally{if(epoch===e){busy=false;controls();}}
  }
  async function open(){
    if(!enabled)return;active=true;const e=epoch,s=++seq;status('Loading your channels…');
    try{const result=await request('/api/staff/hq/channels');if(!valid(e,s))return;choices=result;el('collaborationChannel').replaceChildren(...choices.map(c=>{const o=node('option',c.name);o.value=c.name;return o;}));if(!choices.some(c=>c.name===channel))channel=choices[0]?.name||'';el('collaborationChannel').value=channel;await load();}
    catch(error){if(valid(e,s)){status(error.message);if(error.status===401||error.status===403)failed(error);}}
  }
  el('collaborationChannel').addEventListener('change',()=>{if(busy)return;channel=el('collaborationChannel').value;offset=0;load();});
  el('collaborationMode').addEventListener('change',()=>{if(busy)return;mode=el('collaborationMode').value;offset=0;load();});
  el('collaborationRefresh').addEventListener('click',load);
  return{reset,configure,leave,open};
})();
