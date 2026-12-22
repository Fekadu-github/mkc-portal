/* MKC Portal – Children's check-in and safe pickup
   A child is checked in with a 4-digit pickup code; the child is released only when the code matches.
   Needs supabase/schema_v30_members_checkin.sql and the helpers in member.js. */
(function(){
'use strict';
const C={tab:'in',service:'Sunday School',room:'',q:'',results:[],rows:[],histDate:'',histRows:[],error:'',loading:false};
const ROOMS=['Nursery','Toddlers','Kids 1','Kids 2','Kids 3','Teens'];
const role=()=>currentUser?.role||'';
const isAdm=()=>['super_admin','secretary','pastor'].includes(role());
const canUse=()=>isAdm()||role()==='department_user';
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=()=>ymd(new Date());
const hhmm=ts=>ts?new Date(ts).toTimeString().slice(0,5):'';
let timer=null,lookupTimer=null;

/* ---------- data ---------- */
async function loadToday(){
  C.error='';
  try{const {data,error}=await supabaseClient.from('child_checkins').select('*').eq('service_date',today()).order('checked_in_at',{ascending:false});if(error)throw error;C.rows=data||[]}
  catch(e){C.error=/child_checkins|relation|schema cache/i.test(e.message||'')?"Children's check-in is not set up yet. Run schema_v30_members_checkin.sql in the Supabase SQL editor.":(e.message||'Could not load the list.')}
}
async function loadHistory(){
  const d=C.histDate||today();
  const {data,error}=await supabaseClient.from('child_checkins').select('*').eq('service_date',d).order('checked_in_at');
  if(error){toast(error.message);return}C.histRows=data||[];
}
window.renderChildren=async function(){
  const root=$('childrenView');if(!root)return;
  if(!canUse()){root.innerHTML='<div class="panel"><p>You do not have access to children’s check-in.</p></div>';return}
  await loadToday();render();
};
const inNow=()=>C.rows.filter(r=>r.status==='in');

/* ---------- shell ---------- */
function render(){
  clearInterval(timer);
  const root=$('childrenView');if(!root)return;
  const head=`<div class="section-toolbar"><div><span class="eyebrow">SAFE CHECK-IN</span><h1>Children’s Check-in</h1><p>Every child gets a pickup code. They are released only to someone who has it.</p></div></div>`;
  if(C.error){root.innerHTML=head+`<div class="panel fin-error"><p>${esc(C.error)}</p><button class="secondary" data-cc="retry">Try again</button></div>`;return}
  const n=inNow().length;
  const nav=`<div class="fin-tabs"><button class="fin-tab${C.tab==='in'?' active':''}" data-cc-tab="in">Check in</button><button class="fin-tab${C.tab==='now'?' active':''}" data-cc-tab="now">In the building${n?` <b class="fin-dot">${n}</b>`:''}</button><button class="fin-tab${C.tab==='hist'?' active':''}" data-cc-tab="hist">History</button></div>`;
  root.innerHTML=head+nav+({in:viewIn,now:viewNow,hist:viewHist}[C.tab])();
  if(C.tab==='now')timer=setInterval(async()=>{if($('modal')&&!$('modal').classList.contains('hidden'))return;await loadToday();render()},25000);
  if(C.tab==='hist')loadHistory().then(()=>{const b=$('ccHistBody');if(b)b.innerHTML=histRows()});
}

/* ---------- check in ---------- */
function viewIn(){
  const res=C.results.map(r=>`<button type="button" class="fin-result" data-cc="pick" data-id="${r.id}"><b>${esc(r.first_name)} ${esc(r.last_name)}</b> <small>${esc(r.member_no)}${r.age_years!=null?' • age '+r.age_years:''}${r.guardian_name?' • guardian: '+esc(r.guardian_name):''}</small></button>`).join('');
  return `<div class="fin-grid2"><div class="panel iv-panel"><h3>1. Find the child</h3><div class="form-grid"><label>Service<input id="ccService" value="${esc(C.service)}"></label><label>Room<input id="ccRoom" list="ccRooms" value="${esc(C.room)}" placeholder="e.g. Kids 1"><datalist id="ccRooms">${ROOMS.map(r=>`<option value="${r}">`).join('')}</datalist></label></div><label class="fin-wide">Search by name or member number<input id="ccSearch" autocomplete="off" placeholder="Type at least 2 letters…" value="${esc(C.q)}"></label><div id="ccResults" class="fin-results">${res||(C.q.trim().length>=2?'<small class="muted">No one found. Register the child below.</small>':'')}</div><div class="form-actions" style="justify-content:flex-start"><button class="secondary" data-cc="newChild">＋ Register a new child</button><button class="secondary" data-cc="visitor">Visiting child (not registered)</button></div></div>
  <div class="panel iv-panel"><h3>How it works</h3><ol class="fin-steps"><li class="done">Check the child in. A 4-digit code and a label are made.</li><li class="done">Give the guardian the code (print it, or send it by text).</li><li class="done">At pickup, ask for the code. Enter it, and only then release the child.</li></ol><p class="muted">Today: <b>${inNow().length}</b> in the building, <b>${C.rows.length}</b> checked in altogether.</p></div></div>`;
}
async function search(q){
  C.q=q;if(q.trim().length<2){C.results=[];const r=$('ccResults');if(r)r.innerHTML='';return}
  const {data,error}=await supabaseClient.rpc('child_lookup',{p_q:q.trim()});
  if(error){toast(error.message);return}C.results=data||[];
  const r=$('ccResults');if(r)r.innerHTML=C.results.map(x=>`<button type="button" class="fin-result" data-cc="pick" data-id="${x.id}"><b>${esc(x.first_name)} ${esc(x.last_name)}</b> <small>${esc(x.member_no)}${x.age_years!=null?' • age '+x.age_years:''}${x.guardian_name?' • guardian: '+esc(x.guardian_name):''}</small></button>`).join('')||'<small class="muted">No one found. Register the child below.</small>';
}
function checkinForm(c){
  const guardian=c.guardian_name||c.contacts?.[0]?.name||'';
  const phone=c.contacts?.find(x=>x.name===guardian)?.phone||c.family_phone||c.contacts?.[0]?.phone||c.emergency_phone||'';
  const name=c.id?`${c.first_name} ${c.last_name}`:(c.name||'');
  C.service=($('ccService')?.value||C.service).trim();C.room=($('ccRoom')?.value||C.room).trim();
  openModal('Check in — '+(name||'visiting child'),`<form id="ccForm"><div class="form-grid">${c.id?'':`<label class="fin-wide">Child’s name<input name="name" required value="${esc(name)}"></label>`}<label>Service<input name="service" required value="${esc(C.service)}"></label><label>Room<input name="room" list="ccRooms2" value="${esc(C.room)}"><datalist id="ccRooms2">${ROOMS.map(r=>`<option value="${r}">`).join('')}</datalist></label><label>Guardian name<input name="guardian" value="${esc(guardian)}"></label><label>Guardian phone<input name="phone" value="${esc(phone)}" inputmode="tel"></label><label class="fin-wide">Allergies or special care (printed on the label)<input name="notes" placeholder="e.g. peanut allergy"></label></div>${c.age_years!=null&&c.age_years>=13?`<p class="fin-callout">⚠ ${esc(name)} is ${c.age_years} years old. Check that this is the right person.</p>`:''}<div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Check in</button></div></form>`);
  $('ccForm').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('.primary');btn.disabled=true;try{
    const f=Object.fromEntries(new FormData(e.target));C.service=f.service.trim();C.room=(f.room||'').trim();
    const {data,error}=await supabaseClient.rpc('child_checkin',{p_person:c.id||null,p_name:c.id?null:f.name,p_date:today(),p_service:f.service,p_room:f.room,p_guardian:f.guardian,p_phone:f.phone,p_notes:f.notes});
    if(error)throw error;await loadToday();render();showCode(data)}catch(err){toast(err.message);btn.disabled=false}};
}
function smsText(r){return `MKC Amanuel Church: ${r.child_name} is checked in${r.room?' ('+r.room+')':''}. Pickup code: ${r.pickup_code}. Please show this code to collect your child.`}
function showCode(r){
  const ph=cleanPhone(r.guardian_phone);
  openModal(r.already?'Already checked in':'Checked in ✔',`<div class="cc-code-box">${r.already?'<p class="fin-callout">This child was already checked in. Here is the same code.</p>':''}<div class="cc-name">${esc(r.child_name)}</div><div class="muted">${esc(r.service_name)}${r.room?' • '+esc(r.room):''}</div><div class="cc-code">${esc(r.pickup_code)}</div><div class="muted">Pickup code — give this to ${esc(r.guardian_name||'the guardian')}</div>${r.notes?`<p class="fin-chosen">⚠ ${esc(r.notes)}</p>`:''}</div><div class="form-actions"><button type="button" class="secondary" data-cc="label" data-id="${r.id}">Print label</button>${ph?`<a class="call-btn alt" href="sms:${esc(ph)}?&body=${encodeURIComponent(smsText(r))}">Text the code</a>`:''}<button type="button" class="primary" onclick="closeModal()">Done</button></div>`);
}
function printLabel(r){
  const body=['CHILD','GUARDIAN COPY'].map(k=>`<div class="l"><div class="k">${k}</div><div class="n">${esc(r.child_name)}</div><div class="c">${esc(r.pickup_code)}</div><div class="s">${esc(r.service_name)} • ${esc(r.service_date)}${r.room?' • '+esc(r.room):''}</div>${r.notes?`<div class="w">⚠ ${esc(r.notes)}</div>`:''}</div>`).join('');
  mkcPrint('Child label',body,'.l{width:90mm;height:48mm;border:2px solid #000;border-radius:6px;padding:3mm;box-sizing:border-box;margin-bottom:4mm;text-align:center;page-break-inside:avoid}.k{font-size:11px;letter-spacing:.12em;color:#555}.n{font-size:20px;font-weight:700}.c{font-size:44px;font-weight:800;letter-spacing:.2em}.s{font-size:11px}.w{font-size:13px;font-weight:700;margin-top:2px}@page{margin:6mm}');
}

/* ---------- in the building / checkout ---------- */
function viewNow(){
  const list=inNow();const rooms={};list.forEach(r=>{const k=r.room||'No room';rooms[k]=(rooms[k]||0)+1});
  const chips=Object.entries(rooms).map(([k,v])=>`<span class="fin-chip">${esc(k)} <b>${v}</b></span>`).join('');
  const rows=list.map(r=>`<tr><td class="cc-codecell">${esc(r.pickup_code)}</td><td><b>${esc(r.child_name)}</b>${r.notes?`<br><small class="sv-need">⚠ ${esc(r.notes)}</small>`:''}</td><td>${esc(r.room||'—')}</td><td>${esc(r.guardian_name||'—')}${r.guardian_phone?`<br><a href="tel:${esc(cleanPhone(r.guardian_phone))}">${esc(r.guardian_phone)}</a>`:''}</td><td>${esc(hhmm(r.checked_in_at))}</td><td class="fin-actions"><button class="primary" data-cc="out" data-id="${r.id}">Check out</button><button class="text-btn" data-cc="label" data-id="${r.id}">Label</button></td></tr>`).join('');
  return `<div class="filter-panel"><span class="muted"><b>${list.length}</b> in the building • updates every few seconds</span>${chips}</div><div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Code</th><th>Child</th><th>Room</th><th>Guardian</th><th>In</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="6">No children are checked in right now.</td></tr>'}</tbody></table></div></div>`;
}
function checkoutForm(id){
  const r=C.rows.find(x=>x.id===id);if(!r)return;
  openModal('Check out — '+r.child_name,`<form id="coForm"><div class="fin-chosen"><b>${esc(r.child_name)}</b>${r.room?' • '+esc(r.room):''}<br><small>Guardian on file: ${esc(r.guardian_name||'—')} ${esc(r.guardian_phone||'')}</small></div><label class="fin-wide">Ask the person for the 4-digit pickup code<input name="code" class="cc-codeinput" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off" autofocus></label><label class="fin-wide">Name of the person collecting the child<input name="by" required value="${esc(r.guardian_name||'')}"></label><div id="coErr" class="sv-need"></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button>${isAdm()?`<button type="button" class="text-btn danger" data-cc="override" data-id="${r.id}">Lost the code? (office only)</button>`:''}<button class="primary">Release child</button></div></form>`);
  $('coForm').onsubmit=async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));const btn=e.target.querySelector('.primary');btn.disabled=true;
    const {error}=await supabaseClient.rpc('child_checkout',{p_id:id,p_code:f.code,p_picked_by:f.by});
    if(error){$('coErr').textContent='✖ '+error.message;btn.disabled=false;return}
    closeModal();await loadToday();render();toast(`${r.child_name} released to ${f.by}.`)};
}
function overrideForm(id){
  const r=C.rows.find(x=>x.id===id);if(!r)return;
  openModal('Release without the code — '+r.child_name,`<form id="ovForm"><p class="fin-callout">Only do this after checking the person’s identity and calling the guardian on file${r.guardian_phone?' ('+esc(r.guardian_phone)+')':''}. This is recorded.</p><label class="fin-wide">Name of the person collecting<input name="by" required></label><label class="fin-wide">Why was the code not used?<input name="reason" required minlength="3"></label><div id="ovErr" class="sv-need"></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Release child</button></div></form>`);
  $('ovForm').onsubmit=async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));const {error}=await supabaseClient.rpc('child_checkout_override',{p_id:id,p_picked_by:f.by,p_reason:f.reason});
    if(error){$('ovErr').textContent='✖ '+error.message;return}closeModal();await loadToday();render();toast('Child released. The reason has been recorded.')};
}

/* ---------- history ---------- */
function histRows(){
  const rows=C.histRows.map(r=>`<tr><td>${esc(r.child_name)}</td><td>${esc(r.room||'—')}</td><td>${esc(hhmm(r.checked_in_at))}<br><small>${esc(r.checked_in_by_name||'')}</small></td><td>${r.status==='out'?esc(hhmm(r.checked_out_at))+'<br><small>to '+esc(r.picked_up_by||'')+' • '+esc(r.checked_out_by_name||'')+'</small>'+(r.release_note?'<br><small class="sv-need">'+esc(r.release_note)+'</small>':''):'<span class="badge">Still in</span>'}</td></tr>`).join('');
  return rows||'<tr><td colspan="4">No check-ins on this day.</td></tr>';
}
function viewHist(){
  return `<div class="filter-panel"><label>Day <input type="date" id="ccHistDate" value="${esc(C.histDate||today())}"></label></div><div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Child</th><th>Room</th><th>Checked in</th><th>Checked out</th></tr></thead><tbody id="ccHistBody"><tr><td colspan="4">Loading…</td></tr></tbody></table></div></div>`;
}

/* ---------- new / visiting child ---------- */
function newChild(){
  C.service=($('ccService')?.value||C.service).trim();C.room=($('ccRoom')?.value||C.room).trim();
  const back=()=>{C.tab='in';render()};
  registerPerson({title:'Register New Child',prefill:{},onCancel:back,onSaved:async id=>{
    const p=people.find(x=>String(x.id)===String(id));
    if(!p){toast('The child was registered. Search for them to check in.');back();return}
    const age=p.dob?Math.floor((Date.now()-new Date(p.dob+'T00:00:00'))/31557600000):null;
    C.tab='in';render();checkinForm({id:p.id,first_name:p.first,last_name:p.last,guardian_name:p.guardian||'',age_years:age,contacts:[],family_phone:p.phone||''})}});
}

/* ---------- events ---------- */
function bind(){
  const root=$('childrenView');if(!root||root.dataset.bound)return;root.dataset.bound='1';
  document.addEventListener('click',e=>{
    const t=e.target.closest('[data-cc-tab],[data-cc]');if(!t)return;
    if(!(root.contains(t)||$('modal')?.contains(t)))return;
    if(t.dataset.ccTab){C.tab=t.dataset.ccTab;render();return}
    const a=t.dataset.cc,id=t.dataset.id;
    if(a==='retry'){window.renderChildren()}
    else if(a==='pick')checkinForm(C.results.find(r=>r.id===id));
    else if(a==='newChild')newChild();
    else if(a==='visitor')checkinForm({id:null,name:'',contacts:[]});
    else if(a==='out')checkoutForm(id);
    else if(a==='override')overrideForm(id);
    else if(a==='label'){const r=C.rows.find(x=>x.id===id);if(r)printLabel(r)}
  });
  root.addEventListener('input',e=>{
    if(e.target.id==='ccSearch'){clearTimeout(lookupTimer);const v=e.target.value;lookupTimer=setTimeout(()=>search(v),280)}
    if(e.target.id==='ccService')C.service=e.target.value;if(e.target.id==='ccRoom')C.room=e.target.value;
  });
  root.addEventListener('change',e=>{if(e.target.id==='ccHistDate'){C.histDate=e.target.value;loadHistory().then(()=>{$('ccHistBody').innerHTML=histRows()})}});
  document.addEventListener('click',e=>{const n=e.target.closest('.nav-item');if(n&&n.dataset.view!=='children')clearInterval(timer)});
}
window.setupChildrenAccess=function(){
  Object.assign(C,{tab:'in',q:'',results:[],rows:[],histRows:[],histDate:'',error:''});clearInterval(timer);
  if($('childrenView'))$('childrenView').innerHTML='';
  document.querySelectorAll('.children-nav').forEach(x=>x.classList.toggle('hidden',!canUse()));
  bind();
};
})();
