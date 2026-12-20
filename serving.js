/* MKC Portal – Serving Schedule
   Volunteer / ministry rotas: assign people to roles on service days, auto-rotate, confirm, remind, print.
   Needs supabase/schema_v28_serving.sql to be run first. */
(function(){
'use strict';
const S={duties:[],roles:[],loaded:false,error:'',tab:'schedule',range:'upcoming',dept:'',status:'',q:''};
const STATUSES=[['assigned','Assigned'],['confirmed','Confirmed'],['declined','Declined'],['served','Served'],['no_show','Did not serve']];
const role=()=>currentUser?.role||'';
const isAdm=()=>['super_admin','secretary','pastor'].includes(role());
const isDeptU=()=>role()==='department_user';
const canUse=()=>isAdm()||isDeptU();
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=()=>ymd(new Date());
const addDays=(s,n)=>{const d=new Date(s+'T00:00:00');d.setDate(d.getDate()+n);return ymd(d)};
const dow=s=>new Date(s+'T00:00:00').toLocaleDateString('en-US',{weekday:'short'});
function ec(s){try{if(!s||!window.EthiopianCalendar)return '';const [y,m,d]=String(s).slice(0,10).split('-').map(Number);const e=EthiopianCalendar.gregorianToEthiopian(y,m,d);return `${e.day} ${EthiopianCalendar.ETHIOPIAN_MONTHS[e.month-1].en} ${e.year}`}catch(e){return ''}}
const deptName=id=>departments.find(d=>String(d.id)===String(id))?.name||'Department';
const fullName=p=>`${p.first||''} ${p.last||''}`.trim();
const personOf=id=>people.find(p=>String(p.id)===String(id));
const phoneOfDuty=d=>cleanPhone(personOf(d.person_id)?.phone);
const smsUrl=(phone,body)=>'sms:'+phone+'?&body='+encodeURIComponent(body||'');
const statusBadge=s=>({assigned:'<span class="badge">Assigned</span>',confirmed:'<span class="badge green">Confirmed</span>',declined:'<span class="badge red">Declined</span>',served:'<span class="badge green">Served ✓</span>',no_show:'<span class="badge red">Did not serve</span>'}[s]||esc(s));
const myDepts=()=>isAdm()?departments.filter(d=>d.active!==false):departments.filter(d=>String(d.id)===String(currentUser.department_id));
const nextSunday=()=>{const d=new Date();d.setDate(d.getDate()+((7-d.getDay())%7));return ymd(d)};
const REMINDER='Dear {name}, you are scheduled to serve as {role} on {date} ({service}). Please reply to confirm. God bless you. — MKC Amanuel Church';
const fill=(tpl,d)=>tpl.replaceAll('{name}',(d.person_name||'').split(' ')[0]).replaceAll('{role}',d.role_name).replaceAll('{date}',`${dow(d.duty_date)} ${d.duty_date} / ${ec(d.duty_date)}`).replaceAll('{service}',d.service_name);

/* ---------- data ---------- */
async function load(){
  S.error='';
  try{
    const a=await supabaseClient.from('duties').select('*').order('duty_date',{ascending:true});
    const b=await supabaseClient.from('service_roles').select('*').order('name');
    const bad=a.error||b.error;if(bad)throw bad;
    S.duties=a.data||[];S.roles=b.data||[];S.loaded=true;
  }catch(e){S.error=/duties|service_roles|relation|schema cache/i.test(e.message||'')?'The serving schedule is not set up yet. Run schema_v28_serving.sql in the Supabase SQL editor.':(e.message||'Could not load the schedule.')}
}
async function reload(){await load();render()}

/* ---------- shell ---------- */
window.renderServing=async function(){
  const root=$('servingView');if(!root)return;
  if(!canUse()){root.innerHTML='<div class="panel"><p>You do not have access to the serving schedule.</p></div>';return}
  if(!S.loaded&&!S.error){root.innerHTML='<div class="panel"><p>Loading…</p></div>';await load();render();return}
  render();
  if(S.loaded)load().then(()=>{if(!$('modal')||$('modal').classList.contains('hidden'))render()});
};
const TABS=[['schedule','Schedule'],['summary','Who is serving'],['roles','Serving roles']];
function render(){
  const root=$('servingView');if(!root)return;
  const head=`<div class="section-toolbar"><div><span class="eyebrow">MINISTRY</span><h1>Serving Schedule</h1><p>Who serves, where and when — with confirmations and reminders.</p></div><div class="toolbar-actions" id="svActions"></div></div>`;
  if(S.error){root.innerHTML=head+`<div class="panel fin-error"><p>${esc(S.error)}</p><button class="secondary" data-sa="retry">Try again</button></div>`;return}
  const declined=S.duties.filter(d=>d.status==='declined'&&d.duty_date>=today()).length;
  const nav=`<div class="fin-tabs">${TABS.map(t=>`<button class="fin-tab${S.tab===t[0]?' active':''}" data-sv-tab="${t[0]}">${t[1]}${t[0]==='schedule'&&declined?` <b class="fin-dot" title="Declined, need a replacement">${declined}</b>`:''}</button>`).join('')}</div>`;
  root.innerHTML=head+nav+{schedule:viewSchedule,summary:viewSummary,roles:viewRoles}[S.tab]();
  $('svActions').innerHTML=S.tab==='schedule'?'<button class="secondary" data-sa="remindAll">✉ Send reminders</button><button class="secondary" data-sa="printSched">Print</button><button class="secondary" data-sa="newRota">Create rota</button><button class="primary" data-sa="newDuty">＋ Assign</button>':(S.tab==='roles'?'<button class="primary" data-sa="newRole">＋ New role</button>':'');
}

/* ---------- Schedule ---------- */
function rangeOf(){const n=new Date(),t=today();switch(S.range){
  case 'week':return [t,addDays(t,6)];
  case 'upcoming':return [t,addDays(t,30)];
  case 'month':return [ymd(new Date(n.getFullYear(),n.getMonth(),1)),ymd(new Date(n.getFullYear(),n.getMonth()+1,0))];
  case 'past':return [addDays(t,-30),addDays(t,-1)];
  default:return ['',''];}}
function filtered(){
  const [a,b]=rangeOf();const q=S.q.trim().toLowerCase();
  return S.duties.filter(d=>(!a||d.duty_date>=a)&&(!b||d.duty_date<=b)&&(!S.dept||String(d.department_id)===S.dept)&&(!S.status||d.status===S.status)&&(!q||`${d.person_name} ${d.role_name} ${d.service_name}`.toLowerCase().includes(q)));
}
function viewSchedule(){
  const list=filtered();
  const opt=(v,t)=>`<option value="${v}"${S.range===v?' selected':''}>${t}</option>`;
  const filters=`<div class="filter-panel"><label>Show <select data-sv="range">${opt('week','Next 7 days')}${opt('upcoming','Next 30 days')}${opt('month','This month')}${opt('past','Last 30 days')}${opt('all','Everything')}</select></label>${isAdm()?`<label>Department <select data-sv="dept"><option value="">All</option>${departments.filter(d=>d.active!==false).map(d=>`<option value="${d.id}"${S.dept===String(d.id)?' selected':''}>${esc(d.name)}</option>`).join('')}</select></label>`:''}<label>Status <select data-sv="status"><option value="">All</option>${STATUSES.map(s=>`<option value="${s[0]}"${S.status===s[0]?' selected':''}>${s[1]}</option>`).join('')}</select></label><input data-sv="q" value="${esc(S.q)}" placeholder="Search person, role, service…"><span class="muted">${list.length} duties</span></div>`;
  if(!list.length)return filters+'<div class="panel"><p>No duties in this view. Click “Assign” to schedule someone, or “Create rota” to fill several weeks at once.</p></div>';
  const byDate={};list.forEach(d=>{(byDate[d.duty_date]=byDate[d.duty_date]||[]).push(d)});
  const days=Object.keys(byDate).sort().map(date=>{
    const rows=byDate[date].sort((a,b)=>a.service_name.localeCompare(b.service_name)||a.role_name.localeCompare(b.role_name)).map(d=>`<tr class="${d.status==='declined'?'sv-declined':''}"><td>${esc(d.service_name)}</td><td><b>${esc(d.role_name)}</b><br><small>${esc(deptName(d.department_id))}</small></td><td><b>${esc(d.person_name)}</b>${d.note?`<br><small>${esc(d.note)}</small>`:''}</td><td>${statusBadge(d.status)}${d.status==='declined'?'<br><small class="sv-need">needs a replacement</small>':''}</td><td class="fin-actions">${dutyButtons(d)}</td></tr>`).join('');
    const isToday=date===today();
    return `<div class="panel table-panel sv-day${isToday?' today':''}"><div class="sv-dayhead"><b>${dow(date)} ${esc(date)}</b> <span class="muted">${esc(ec(date))}</span>${isToday?' <span class="badge green">Today</span>':''}</div><div class="table-wrap"><table><thead><tr><th>Service</th><th>Role</th><th>Person</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`}).join('');
  return filters+days;
}
function dutyButtons(d){let b='';const past=d.duty_date<today();
  if(!past&&d.status==='assigned')b+=`<button class="text-btn good" data-sa="setStatus" data-id="${d.id}" data-st="confirmed">Confirm</button>`;
  if(!past&&['assigned','confirmed'].includes(d.status))b+=`<button class="text-btn danger" data-sa="decline" data-id="${d.id}">Declined</button>`;
  if(d.duty_date<=today()&&['assigned','confirmed'].includes(d.status))b+=`<button class="text-btn good" data-sa="setStatus" data-id="${d.id}" data-st="served">Served</button><button class="text-btn danger" data-sa="setStatus" data-id="${d.id}" data-st="no_show">Absent</button>`;
  const ph=phoneOfDuty(d);if(!past&&d.status!=='declined'&&ph)b+=`<a class="text-btn" href="${esc(smsUrl(ph,fill(REMINDER,d)))}">Remind</a>`;
  b+=`<button class="text-btn" data-sa="editDuty" data-id="${d.id}">${d.status==='declined'?'Replace':'Edit'}</button><button class="text-btn danger" data-sa="delDuty" data-id="${d.id}">Delete</button>`;
  return b}
async function setStatus(id,st){const {error}=await supabaseClient.from('duties').update({status:st}).eq('id',id);if(error){toast(error.message);return}await reload()}
function decline(id){
  const d=S.duties.find(x=>x.id===id);if(!d)return;
  openModal('Declined — '+d.person_name,`<form id="decForm"><p>${esc(d.role_name)} on ${esc(d.duty_date)}. Add a reason if you know it, then find a replacement.</p><label>Reason (optional)<input name="note" value="${esc(d.note||'')}"></label><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Mark declined</button></div></form>`);
  $('decForm').onsubmit=async e=>{e.preventDefault();const note=new FormData(e.target).get('note').trim();const {error}=await supabaseClient.from('duties').update({status:'declined',note:note?('Declined: '+note):'Declined'}).eq('id',id);if(error){toast(error.message);return}closeModal();await reload();toast('Marked as declined. Use “Replace” to assign someone else.')};
}
async function delDuty(id){const d=S.duties.find(x=>x.id===id);if(!d||!confirm(`Remove ${d.person_name} from ${d.role_name} on ${d.duty_date}?`))return;const {error}=await supabaseClient.from('duties').delete().eq('id',id);if(error){toast(error.message);return}await reload()}

/* ---------- assign / edit ---------- */
let picked=null;
function rolesFor(deptId){return S.roles.filter(r=>r.active&&(!r.department_id||String(r.department_id)===String(deptId)))}
function dutyForm(d){
  const deps=myDepts();if(!deps.length){toast('No department found.');return}
  const firstDept=d?d.department_id:deps[0].id;picked=d&&d.person_id?{id:d.person_id,name:d.person_name}:null;
  openModal(d?(d.status==='declined'?'Replace volunteer':'Edit duty'):'Assign a volunteer',`<form id="dutyForm"><div class="form-grid"><label>Date<input type="date" name="duty_date" required value="${esc(d?.duty_date||nextSunday())}"></label><label>Service<input name="service_name" required value="${esc(d?.service_name||'Sunday Worship')}"></label><label>Department<select name="department_id" id="dfDept">${deps.map(x=>`<option value="${x.id}"${String(x.id)===String(firstDept)?' selected':''}>${esc(x.name)}</option>`).join('')}</select></label><label>Role<select name="role_id" id="dfRole" required></select></label></div><label class="fin-wide">Person — search by name or phone<input id="dfSearch" autocomplete="off" placeholder="Type at least 2 letters…"></label><label class="cm-check"><input type="checkbox" id="dfOnlyDept" checked> Only people in this department</label><div id="dfResults" class="fin-results"></div><div id="dfChosen" class="fin-chosen${picked?'':' hidden'}">${picked?`✔ <b>${esc(picked.name)}</b>`:''}</div><div class="form-grid"><label>Status<select name="status">${STATUSES.map(s=>`<option value="${s[0]}"${(d?.status||'assigned')===s[0]?' selected':''}>${s[1]}</option>`).join('')}</select></label><label>Note (optional)<input name="note" value="${esc(d&&d.status!=='declined'?d.note||'':'')}"></label></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Save</button></div></form>`);
  const roleSel=()=>{const dep=$('dfDept').value;$('dfRole').innerHTML=rolesFor(dep).map(r=>`<option value="${r.id}"${d&&r.id===d.role_id?' selected':''}>${esc(r.name)}</option>`).join('')||'<option value="">No roles — add one in “Serving roles”</option>'};
  roleSel();$('dfDept').onchange=()=>{roleSel();search()};
  const search=()=>{const q=$('dfSearch').value.trim().toLowerCase();if(q.length<2){$('dfResults').innerHTML='';return}
    const dep=$('dfDept').value,only=$('dfOnlyDept').checked;
    const hits=people.filter(allowed).filter(p=>(!only||(p.department_ids||[p.department_id]).map(String).includes(String(dep)))&&`${fullName(p)} ${p.phone||''}`.toLowerCase().includes(q)).slice(0,8);
    $('dfResults').innerHTML=hits.map(p=>`<button type="button" class="fin-result" data-pid="${p.id}"><b>${esc(fullName(p))}</b> <small>${esc(p.phone||'no phone')}</small></button>`).join('')||'<small class="muted">No one found. Untick “Only people in this department” to search everyone.</small>'};
  $('dfSearch').addEventListener('input',search);$('dfOnlyDept').addEventListener('change',search);
  $('dfResults').addEventListener('click',e=>{const b=e.target.closest('.fin-result');if(!b)return;const p=personOf(b.dataset.pid);picked={id:p.id,name:fullName(p)};$('dfResults').innerHTML='';$('dfSearch').value='';$('dfChosen').classList.remove('hidden');$('dfChosen').innerHTML=`✔ <b>${esc(picked.name)}</b>`});
  $('dutyForm').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('.primary');btn.disabled=true;try{
    if(!picked)throw new Error('Choose the person who will serve.');const f=Object.fromEntries(new FormData(e.target));if(!f.role_id)throw new Error('Choose a role.');
    const role=S.roles.find(r=>r.id===f.role_id);
    const clash=S.duties.find(x=>x.person_id===picked.id&&x.duty_date===f.duty_date&&x.id!==d?.id&&x.status!=='declined');
    if(clash&&!confirm(`${picked.name} is already serving as ${clash.role_name} on ${f.duty_date}. Assign anyway?`)){btn.disabled=false;return}
    const row={duty_date:f.duty_date,service_name:f.service_name.trim(),department_id:f.department_id,role_id:f.role_id,role_name:role.name,person_id:picked.id,person_name:picked.name,status:f.status,note:f.note.trim()||null};
    const {error}=await (d?supabaseClient.from('duties').update(row).eq('id',d.id):supabaseClient.from('duties').insert(row));if(error)throw error;
    closeModal();await reload();toast(d?'Duty updated.':'Volunteer assigned.')}catch(err){toast(err.message);btn.disabled=false}};
}

/* ---------- create rota (round-robin) ---------- */
function newRota(){
  const deps=myDepts();if(!deps.length){toast('No department found.');return}
  openModal('Create a rota',`<form id="rotaForm"><p class="muted">Pick a role and the people who share it. The portal rotates them week by week, skipping anyone already serving that day.</p><div class="form-grid"><label>Department<select name="department_id" id="rtDept">${deps.map(d=>`<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select></label><label>Role<select name="role_id" id="rtRole" required></select></label><label>Service<input name="service_name" value="Sunday Worship" required></label><label>First date<input type="date" name="start" id="rtStart" required value="${nextSunday()}"></label><label>How many weeks<input type="number" name="weeks" min="1" max="26" value="8" required></label></div><div class="roster-bar"><b>People in the rotation (tick in order of turns — alphabetical)</b><span id="rtCount" class="muted"></span></div><div id="rtPeople" class="roster-list"></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Create rota</button></div></form>`);
  const drawRoles=()=>{$('rtRole').innerHTML=rolesFor($('rtDept').value).map(r=>`<option value="${r.id}">${esc(r.name)}</option>`).join('')||'<option value="">No roles available</option>'};
  const drawPeople=()=>{const dep=String($('rtDept').value);const list=people.filter(allowed).filter(p=>(p.department_ids||[p.department_id]).map(String).includes(dep)).sort((a,b)=>fullName(a).localeCompare(fullName(b)));
    $('rtPeople').innerHTML=list.map(p=>`<label class="roster-row"><input type="checkbox" value="${p.id}"><span><b>${esc(fullName(p))}</b><small>${esc(p.phone||'no phone')}</small></span></label>`).join('')||'<div class="empty">No members in this department yet.</div>';count()};
  const count=()=>{$('rtCount').textContent=`${$('rtPeople').querySelectorAll('input:checked').length} ticked`};
  drawRoles();drawPeople();$('rtDept').onchange=()=>{drawRoles();drawPeople()};$('rtPeople').addEventListener('change',count);
  $('rotaForm').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('.primary');btn.disabled=true;try{
    const f=Object.fromEntries(new FormData(e.target));const role=S.roles.find(r=>r.id===f.role_id);if(!role)throw new Error('Choose a role.');
    const ids=[...$('rtPeople').querySelectorAll('input:checked')].map(i=>i.value);if(!ids.length)throw new Error('Tick at least one person.');
    const weeks=Math.min(26,Math.max(1,Number(f.weeks)||1));const rows=[];let k=0;
    for(let w=0;w<weeks;w++){const date=addDays(f.start,7*w);let placed=false;
      for(let tries=0;tries<ids.length&&!placed;tries++){const pid=ids[(k+tries)%ids.length];
        const busy=S.duties.some(x=>x.person_id===pid&&x.duty_date===date&&x.status!=='declined')||rows.some(x=>x.person_id===pid&&x.duty_date===date);
        const dup=S.duties.some(x=>x.person_id===pid&&x.duty_date===date&&x.role_id===f.role_id&&x.service_name===f.service_name);
        if(busy||dup)continue;const p=personOf(pid);
        rows.push({duty_date:date,service_name:f.service_name.trim(),department_id:f.department_id,role_id:f.role_id,role_name:role.name,person_id:pid,person_name:fullName(p),status:'assigned'});k=(k+tries+1)%ids.length;placed=true}}
    if(!rows.length)throw new Error('Nobody could be placed — they may already be serving on those days.');
    if(!confirm(`Create ${rows.length} duties for “${role.name}” over ${weeks} week${weeks===1?'':'s'}?`)){btn.disabled=false;return}
    const {error}=await supabaseClient.from('duties').insert(rows);if(error)throw error;closeModal();S.range='all';await reload();toast(`${rows.length} duties created.`)}catch(err){toast(err.message);btn.disabled=false}};
}

/* ---------- reminders & print ---------- */
function remindAll(){
  const t=today(),end=addDays(t,7);
  const list=S.duties.filter(d=>d.duty_date>=t&&d.duty_date<=end&&['assigned','confirmed'].includes(d.status)&&(!S.dept||String(d.department_id)===S.dept)).sort((a,b)=>a.duty_date.localeCompare(b.duty_date));
  if(!list.length){toast('No upcoming duties in the next 7 days.');return}
  const rows=l=>l.map(d=>{const ph=phoneOfDuty(d);return `<div class="dept-line" data-id="${d.id}"><span><b>${esc(d.person_name)}</b><br><small>${esc(d.role_name)} • ${esc(dow(d.duty_date))} ${esc(d.duty_date)}${ph?'':' • no phone number'}</small></span>${ph?`<a class="call-btn alt sv-send" data-did="${d.id}" href="#">Send</a>`:'<small class="muted">—</small>'}</div>`}).join('');
  openModal(`Reminders — next 7 days (${list.length})`,`<p class="muted">Edit the text if you like. {name} {role} {date} {service} fill in automatically. Tap <b>Send</b> next to each name; your messages app opens with the text ready.</p><textarea id="svTpl" rows="3">${esc(REMINDER)}</textarea><div class="cm-sendlist" id="svList">${rows(list)}</div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Done</button></div>`);
  const upd=()=>document.querySelectorAll('#svList .sv-send').forEach(a=>{const d=S.duties.find(x=>x.id===a.dataset.did);a.href=smsUrl(phoneOfDuty(d),fill($('svTpl').value,d))});
  upd();$('svTpl').addEventListener('input',upd);
  $('svList').addEventListener('click',e=>{const a=e.target.closest('.sv-send');if(!a)return;a.closest('.dept-line').classList.add('sent');a.textContent='Opened ✓'});
}
function printSched(){
  const list=filtered().sort((a,b)=>a.duty_date.localeCompare(b.duty_date)||a.service_name.localeCompare(b.service_name)||a.role_name.localeCompare(b.role_name));
  if(!list.length){toast('Nothing to print in this view.');return}
  const [a,b]=rangeOf();const rows=list.map(d=>`<tr><td>${dow(d.duty_date)} ${esc(d.duty_date)}<br><small>${esc(ec(d.duty_date))}</small></td><td>${esc(d.service_name)}</td><td>${esc(d.role_name)}</td><td>${esc(d.person_name)}</td><td>${esc(deptName(d.department_id))}</td><td>${esc(STATUSES.find(s=>s[0]===d.status)?.[1]||d.status)}</td></tr>`).join('');
  const f=document.createElement('iframe');f.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0';document.body.appendChild(f);
  const doc=f.contentWindow.document;doc.open();doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>Serving schedule</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#111}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #bbb;padding:6px 8px;text-align:left;font-size:13px}th{background:#f1f1f1}.m{color:#555}</style></head><body><h1>MKC Amanuel Church — Serving Schedule</h1><p class="m">${esc(a||'start')} to ${esc(b||'end')} • printed ${today()}</p><table><tr><th>Date</th><th>Service</th><th>Role</th><th>Person</th><th>Department</th><th>Status</th></tr>${rows}</table></body></html>`);doc.close();
  setTimeout(()=>{f.contentWindow.focus();f.contentWindow.print();setTimeout(()=>f.remove(),3000)},300);
}

/* ---------- Summary ---------- */
function viewSummary(){
  const t=today();
  const per={};S.duties.filter(d=>d.person_id&&(!S.dept||String(d.department_id)===S.dept)).forEach(d=>{const k=d.person_id;const o=per[k]=per[k]||{name:d.person_name,dept:d.department_id,n:0,served:0,declined:0,noshow:0,last:'',next:''};
    if(d.status==='declined')o.declined++;else{o.n++;if(d.status==='served'){o.served++;if(d.duty_date>o.last)o.last=d.duty_date}if(d.status==='no_show')o.noshow++;if(d.duty_date>=t&&(!o.next||d.duty_date<o.next))o.next=d.duty_date}});
  const rows=Object.values(per).sort((x,y)=>x.n-y.n||x.name.localeCompare(y.name)).map(o=>`<tr><td><b>${esc(o.name)}</b><br><small>${esc(deptName(o.dept))}</small></td><td class="r">${o.n}</td><td class="r">${o.served}</td><td class="r">${o.declined}</td><td class="r">${o.noshow}</td><td>${esc(o.last||'—')}</td><td>${esc(o.next||'—')}</td></tr>`).join('');
  return `<div class="filter-panel">${isAdm()?`<label>Department <select data-sv="dept"><option value="">All</option>${departments.filter(d=>d.active!==false).map(d=>`<option value="${d.id}"${S.dept===String(d.id)?' selected':''}>${esc(d.name)}</option>`).join('')}</select></label>`:''}<span class="muted">Fewest duties first — handy for a fair rotation. Based on all recorded duties.</span></div><div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Person</th><th class="r">Scheduled</th><th class="r">Served</th><th class="r">Declined</th><th class="r">Absent</th><th>Last served</th><th>Next duty</th></tr></thead><tbody>${rows||'<tr><td colspan="7">No duties recorded yet.</td></tr>'}</tbody></table></div></div>`;
}

/* ---------- Roles ---------- */
function viewRoles(){
  const rows=S.roles.map(r=>`<tr><td><b>${esc(r.name)}</b></td><td>${r.department_id?esc(deptName(r.department_id)):'All departments'}</td><td><span class="badge ${r.active?'green':'red'}">${r.active?'In use':'Hidden'}</span></td><td class="fin-actions">${(isAdm()||String(r.department_id)===String(currentUser.department_id))?`<button class="text-btn" data-sa="toggleRole" data-id="${r.id}">${r.active?'Hide':'Show'}</button>`:''}</td></tr>`).join('');
  return `<div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Role</th><th>Available to</th><th>Status</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="4">No roles yet.</td></tr>'}</tbody></table></div></div><p class="muted">Roles are the jobs people do on a service day (Usher, Sound, Choir…). Add your own.</p>`;
}
function newRole(){
  const deps=myDepts();
  openModal('New serving role',`<form id="roleForm"><div class="form-grid"><label class="fin-wide">Role name<input name="name" required maxlength="60" placeholder="e.g. Sunday School Teacher"></label><label class="fin-wide">Available to<select name="department_id">${isAdm()?'<option value="">All departments</option>':''}${deps.map(d=>`<option value="${d.id}">${esc(d.name)} only</option>`).join('')}</select></label></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Save role</button></div></form>`);
  $('roleForm').onsubmit=async e=>{e.preventDefault();try{const f=new FormData(e.target);const {error}=await supabaseClient.from('service_roles').insert({name:f.get('name').trim(),department_id:f.get('department_id')||null});if(error)throw error;closeModal();await reload();toast('Role added.')}catch(err){toast(/duplicate|unique/i.test(err.message)?'That role already exists.':err.message)}};
}
async function toggleRole(id){const r=S.roles.find(x=>x.id===id);const {error}=await supabaseClient.from('service_roles').update({active:!r.active}).eq('id',id);if(error){toast(error.message);return}await reload()}

/* ---------- events ---------- */
const actions={retry:()=>{S.error='';S.loaded=false;window.renderServing()},newDuty:()=>dutyForm(null),editDuty:id=>dutyForm(S.duties.find(d=>d.id===id)),newRota,remindAll,printSched,decline,delDuty,newRole,toggleRole};
function bind(){
  const root=$('servingView');if(!root||root.dataset.bound)return;root.dataset.bound='1';
  document.addEventListener('click',e=>{
    const t=e.target.closest('[data-sv-tab],[data-sa]');if(!t)return;
    if(!(root.contains(t)||$('modal')?.contains(t)))return;
    if(t.dataset.svTab){S.tab=t.dataset.svTab;render();return}
    if(t.dataset.sa==='setStatus'){setStatus(t.dataset.id,t.dataset.st);return}
    actions[t.dataset.sa]?.(t.dataset.id);
  });
  root.addEventListener('change',e=>{const k=e.target.dataset.sv;if(!k||k==='q')return;S[k]=e.target.value;render()});
  root.addEventListener('input',e=>{if(e.target.dataset.sv!=='q')return;S.q=e.target.value;const pos=e.target.selectionStart;render();const el=root.querySelector('[data-sv="q"]');if(el){el.focus();el.setSelectionRange(pos,pos)}});
}
window.setupServingAccess=function(){
  Object.assign(S,{duties:[],roles:[],loaded:false,error:'',tab:'schedule',range:'upcoming',dept:'',status:'',q:''});
  document.querySelectorAll('.serving-nav').forEach(x=>x.classList.toggle('hidden',!canUse()));
  bind();
};
})();
