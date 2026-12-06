/* Current staff directory; organization edits never grant financial or customer access.
 * Marketing org tree comes from NaviMarketingOrg (Adan CMO; Sameer COO is board-only). */
'use strict';
const NaviOrganization=(()=>{
  const el=id=>document.getElementById(id),labels={board:'Admin',development:'Development',marketing:'Marketing',data:'Data'};
  const drafts=new Map();
  let person=null,enabled=false,page=null,epoch=0,sequence=0,visible=false,busy=false,cooldown=0,timer;
  const node=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value;if(cls)n.className=cls;return n;};
  function reset(){drafts.clear();epoch++;sequence++;person=null;enabled=false;page=null;visible=false;busy=false;cooldown=0;clearInterval(timer);el('hqOrganization').hidden=true;el('hqDirectory').hidden=true;for(const id of ['marketingOrgTree','directoryList','directoryCoverage','directoryStatus','organizationHistoryList','organizationHistoryStatus']){const target=el(id);if(target)target.replaceChildren();}el('directorySearch').value='';el('directoryRefresh').disabled=false;el('organizationHistory').hidden=true;el('organizationHistory').open=false;}
  function configure(next,available){if(person?.user_id!==next.user_id)reset();person=next;enabled=available;el('hqOrganization').hidden=!enabled;if(typeof NaviRolePreview!=='undefined')NaviRolePreview.configure(next);}
  function leave(){visible=false;sequence++;busy=false;el('directoryRefresh').disabled=false;}
  function valid(ticket,id,seq){return ticket===epoch&&person?.user_id===id&&seq===sequence&&visible;}
  function controls(){el('directoryRefresh').textContent=drafts.size?'Discard edits and refresh':'Refresh directory';const wait=Math.max(0,Math.ceil((cooldown-Date.now())/1000));for(const b of el('directoryList').querySelectorAll('button[type="submit"]')){b.disabled=busy||wait>0;b.textContent=wait?`Try again in ${wait}s`:'Save organization';}if(!wait)clearInterval(timer);}
  function linkedName(catalogPerson){
    if(!page||!catalogPerson)return catalogPerson?.display_name||'Open seat';
    const hit=page.items.find(entry=>NaviMarketingOrg.matchDirectoryPerson(entry)?.id===catalogPerson.id);
    return hit?.display_name||catalogPerson.display_name;
  }
  function renderTree(){
    const root=el('marketingOrgTree');if(!root)return;root.replaceChildren();
    const tree=NaviMarketingOrg.tree(),section=node('section','','marketing-org');
    section.append(node('h3','Marketing org'),node('p','Aiden (Adan) is CMO & Operating Officer over every marketing lane. Hassan Elsaleh leads two Creative & Content teams. Clint works with Adan on strategy/growth. Leads can delegate work to roles, not only named people.','task-meta'));
    const cmo=node('article','','marketing-org-node marketing-org-cmo');
    cmo.append(node('strong',`${linkedName(tree.cmo)} · ${NaviMarketingOrg.role('cmo').title}`),node('p',NaviMarketingOrg.role('cmo').focus,'task-meta'),node('p',`Role agent: ${NaviMarketingOrg.role('cmo').agent_session}`,'task-meta'));
    section.append(cmo);
    const venn=tree.cmo_venn,vennNode=node('article','','marketing-org-node marketing-org-venn');
    vennNode.append(node('strong','CMO Venn · Content / Copy / Outreach'),node('p','Three overlapping focus areas inside Adan’s scope. Center = CMO. Connect a role-agent chatbot with the session name for that lane.','task-meta'));
    const vennLanes=node('ul','','marketing-org-members marketing-org-venn-lanes');
    for(const lane of venn.lanes){
      vennLanes.append(node('li',`${lane.label} (${lane.title}) — ${lane.solo.join(' · ')} · agent “${lane.agent_session}”`));
    }
    vennNode.append(vennLanes);
    const overlapList=node('ul','','marketing-org-members');
    for(const overlap of venn.overlaps){
      overlapList.append(node('li',`${overlap.lanes.map(id=>id[0].toUpperCase()+id.slice(1)).join(' ∩ ')} — ${overlap.label}`));
    }
    vennNode.append(node('p','Overlaps','task-meta marketing-role-label'),overlapList);
    for(const note of venn.notes)vennNode.append(node('p',note,'task-meta'));
    section.append(vennNode);
    const strategy=node('article','','marketing-org-node');
    strategy.append(node('strong','Strategy & growth'),node('p','With Adan on the executive lane.','task-meta'));
    const strategyList=node('ul','','marketing-org-members');
    for(const member of tree.strategy_growth.members){
      strategyList.append(node('li',`${linkedName(member)} · ${member.job_title}`));
    }
    strategy.append(strategyList);section.append(strategy);
    const creative=node('article','','marketing-org-node marketing-org-lead');
    const leadRole=NaviMarketingOrg.role('creative_content_lead');
    creative.append(node('strong',`${linkedName(tree.creative_content.lead)} · ${leadRole.title}`),node('p',leadRole.focus,'task-meta'),node('p',leadRole.collaboration_note,'task-meta'));
    for(const team of tree.creative_content.teams){
      creative.append(node('p',`Team · ${team.label}`,'task-meta marketing-role-label'));
      const members=node('ul','','marketing-org-members');
      for(const member of team.people){
        const assist=member.assistant_to?` · assistant to ${linkedName(NaviMarketingOrg.person(member.assistant_to))}`:'';
        members.append(node('li',`${linkedName(member)} · ${member.job_title}${assist}`));
      }
      creative.append(members);
    }
    creative.append(node('p','Future hires in this lane report here too.','task-meta'));
    section.append(creative);
    const lanes=node('article','','marketing-org-node');
    lanes.append(node('strong','December plan lanes + role agents'),node('p','CMO plus four leads. Roles overlap on purpose; outreach is everyone’s job.','task-meta'));
    const laneList=node('ul','','marketing-org-members');
    for(const lane of tree.december_lanes){
      const holder=lane.held_by_role?` · held by ${NaviMarketingOrg.role(lane.held_by_role).title} (month one)`:'';
      laneList.append(node('li',`${lane.title}${holder} — ${lane.focus} · “${lane.agent_session}”`));
    }
    lanes.append(laneList);section.append(lanes);
    const binding=node('p',`Agent session names follow the role title, for example “${leadRole.agent_session}” and “${NaviMarketingOrg.role('content_lead').agent_session}”.`,'task-meta');
    section.append(binding);
    root.append(section);
  }
  function render(){
    renderTree();
    if(typeof NaviRolePreview!=='undefined')NaviRolePreview.renderPanel();
    el('directoryList').replaceChildren();el('organizationHistory').hidden=!page?.can_manage;if(!page)return;
    const query=el('directorySearch').value.trim().toLowerCase(),names=new Map(page.items.map(p=>[p.user_id,p.display_name||p.job_title||p.seat_title]));
    const people=page.items.filter(p=>[p.display_name,p.job_title,p.seat_title,...p.departments.map(d=>labels[d])].join(' ').toLowerCase().includes(query));
    if(!people.length)el('directoryList').append(node('p','No teammates match this search.','empty-state'));
    for(const p of people){
      const card=node('article','','directory-card'),identity=node('div','','directory-identity'),avatar=node('span',(p.display_name||'N').split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase(),'staff-avatar');avatar.setAttribute('aria-hidden','true');
      const catalog=NaviMarketingOrg.matchDirectoryPerson(p);
      const orgRole=catalog?.role_id?NaviMarketingOrg.role(catalog.role_id):null;
      const heading=node('div','');heading.append(node('h3',p.display_name||'Staff member'),node('p',p.seat_title,'task-meta'));if(p.job_title&&p.job_title!==p.seat_title)heading.append(node('p',p.job_title,'task-meta'));
      if(orgRole)heading.append(node('p',`${orgRole.title}${catalog?.id==='aiden'?' · manages all marketing':catalog?.id==='hassan'?' · leads Creative & Content teams':''}`,'task-meta marketing-role-label'));
      if(catalog&&!orgRole&&catalog.reports_to==='hassan')heading.append(node('p',`Creative & Content · ${catalog.team_id==='campus_content'?'Jophil + Aaryaan team':catalog.team_id==='editing_captions'?'Allan + Rishita team':'team'} · reports to Hassan Elsaleh`,'task-meta marketing-role-label'));
      if(catalog&&!orgRole&&catalog.reports_to==='aiden')heading.append(node('p','Strategy & growth · reports to Aiden (Adan)','task-meta marketing-role-label'));
      if(catalog?.assistant_to==='aiden')heading.append(node('p','Also assistant to Adan (CMO)','task-meta marketing-role-label'));
      identity.append(avatar,heading);card.append(identity);
      const tags=node('div','','department-tags');for(const d of p.departments)tags.append(node('span',labels[d]));card.append(tags,node('p',p.manager_id?`Reports to ${names.get(p.manager_id)||'Staff member'}`:'Reporting line not set','task-meta'));
      if(orgRole?.agent_session)card.append(node('p',`Agent session: ${orgRole.agent_session}`,'task-meta'));
      if(person?.seat==='owner'&&p.seat&&typeof NaviRolePreview!=='undefined'&&NaviRolePreview.canPreview(person)){
        const preview=node('button','Preview ACL as this role','role-preview-card-btn');preview.type='button';
        preview.addEventListener('click',()=>NaviRolePreview.previewDirectorySeat(p.seat));
        card.append(preview);
      }
      if(page.can_manage){
        const draft=drafts.get(p.user_id)||p;
        const details=node('details',''),summary=node('summary','Edit organization'),form=document.createElement('form');details.append(summary,form);if(drafts.has(p.user_id))details.open=true;
        const name=document.createElement('input');name.name='staff_name';name.value=draft.staff_name||'';name.maxLength=100;const nl=node('label','HQ display name (optional)');nl.append(name);form.append(nl);
        const title=document.createElement('input');title.name='job_title';title.value=draft.job_title||'';title.maxLength=100;const tl=node('label','Job title (optional)');tl.append(title);form.append(tl);
        const ml=node('label','Reports to'),manager=document.createElement('select');const none=node('option','No reporting line');none.value='';manager.append(none);for(const other of page.items.filter(o=>o.user_id!==p.user_id)){const opt=node('option',names.get(other.user_id));opt.value=other.user_id;manager.append(opt);}manager.value=draft.manager_id||'';ml.append(manager);form.append(ml);
        const fields=document.createElement('fieldset');fields.append(node('legend','Working departments'));
        for(const [key,label]of Object.entries(labels)){const line=node('label',label),input=document.createElement('input');input.type='checkbox';input.value=key;input.checked=draft.departments.includes(key);line.prepend(input);fields.append(line);}form.append(fields,node('p','These settings change task departments and reporting lines. Existing analytics and financial permissions stay the same.','task-meta'));
        const remember=()=>{drafts.set(p.user_id,{version:draft.version,staff_name:name.value,job_title:title.value,manager_id:manager.value||null,departments:[...fields.querySelectorAll('input:checked')].map(c=>c.value)});controls();};form.addEventListener('input',remember);form.addEventListener('change',remember);
        const save=node('button','Save organization');save.type='submit';form.append(save);form.addEventListener('submit',event=>{event.preventDefault();const departments=[...fields.querySelectorAll('input:checked')].map(c=>c.value);if(!departments.length){el('directoryStatus').textContent='Choose at least one working department.';return;}change(p,{version:draft.version,departments,staff_name:name.value.trim()||null,job_title:title.value.trim()||null,manager_id:manager.value||null});});card.append(details);
      }
      el('directoryList').append(card);
    }controls();
  }
  async function load(){
    if(!person||!enabled)return;visible=true;if(busy||drafts.size){el('directoryStatus').textContent='Unsaved organization edits. Save them or discard edits to refresh.';return;}const ticket=epoch,id=person.user_id,seq=++sequence;el('directoryRefresh').disabled=true;el('directoryStatus').textContent='Loading current staff...';
    try{const result=await request('/api/staff/hq/organization');if(!valid(ticket,id,seq))return;page=result;el('directoryCoverage').textContent=`${page.coverage} Read ${new Date(page.read_at).toLocaleString()}.`;el('directoryStatus').textContent='Directory updated.';render();}
    catch(error){if(valid(ticket,id,seq)){page=null;el('directoryList').replaceChildren();const tree=el('marketingOrgTree');if(tree)tree.replaceChildren();el('directoryCoverage').replaceChildren();el('directoryStatus').textContent=error.message;if(error.status===401||error.status===403)failed(error);}}
    finally{if(valid(ticket,id,seq))el('directoryRefresh').disabled=false;}
  }
  async function change(p,body){
    if(busy||Date.now()<cooldown||!page?.can_manage)return;busy=true;controls();const ticket=epoch,id=person.user_id,seq=++sequence;
    for(const n of el('directoryList').querySelectorAll('input,select'))n.disabled=true;
    try{const result=await request(`/api/staff/hq/organization/${encodeURIComponent(p.user_id)}`,{method:'PATCH',headers:{'X-Navi-HQ':'1'},body:JSON.stringify(body)});if(!valid(ticket,id,seq))return;drafts.delete(p.user_id);page=result;el('organizationHistoryList').replaceChildren();el('organizationHistoryStatus').textContent='Refresh to see this change.';el('directoryStatus').textContent='Organization saved. Financial and analytics permissions are unchanged.';render();}
    catch(error){if(valid(ticket,id,seq)){if(error.status===429){cooldown=Date.now()+error.retryAfter*1000;clearInterval(timer);timer=setInterval(controls,250);}el('directoryStatus').textContent=error.status===409?'This directory changed. Refresh before editing again.':error.status===422?'Choose a current manager without a reporting cycle.':error.message;if(error.status===409){page=null;el('directoryList').replaceChildren();}if(error.status===401||error.status===403)failed(error);}}
    finally{if(valid(ticket,id,seq)){busy=false;for(const n of el('directoryList').querySelectorAll('input,select'))n.disabled=false;controls();}}
  }
  el('organizationHistoryRefresh').addEventListener('click',async()=>{
    if(!page?.can_manage||!visible)return;
    const ticket=epoch,id=person.user_id,seq=sequence;el('organizationHistoryStatus').textContent='Loading recent changes...';
    try{const rows=await request('/api/staff/hq/organization/history');if(!valid(ticket,id,seq))return;const names=new Map(page.items.map(p=>[p.user_id,p.display_name||p.seat_title]));el('organizationHistoryList').replaceChildren(...rows.map(row=>node('p',`${new Date(row.at).toLocaleString()} | ${names.get(row.actor_id)||'Former staff'} updated ${names.get(row.subject_id)||'Former staff'} | v${row.version} | ${row.previous_departments.map(d=>labels[d]).join(', ')} to ${row.departments.map(d=>labels[d]).join(', ')}${row.name_changed?' | HQ name changed':''}${row.title_changed?' | Title changed':''}${row.manager_changed?' | Reporting line changed':''}`)));el('organizationHistoryStatus').textContent=rows.length?`${rows.length} most recent changes shown.`:'No organization changes recorded.';}
    catch(error){if(valid(ticket,id,seq)){el('organizationHistoryList').replaceChildren();el('organizationHistoryStatus').textContent=error.message;if(error.status===401||error.status===403)failed(error);}}
  });
  el('directoryRefresh').addEventListener('click',()=>{if(!busy){drafts.clear();controls();load();}});el('directorySearch').addEventListener('input',()=>{if(!busy)render();});
  return{reset,configure,leave,load};
})();
