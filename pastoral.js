/* MKC Portal – Pastoral Care
   Private visit / counselling notes with follow-up reminders. Pastors only (Super Admin sees their own notes).
   Needs supabase/schema_v29_pastoral_care.sql to be run first. */
(function(){
'use strict';
const P={notes:[],loaded:false,error:'',tab:'follow',kind:'',q:''};
const KINDS=[['visit','Home visit'],['counselling','Counselling'],['hospital','Hospital visit'],['phone','Phone call'],['prayer','Prayer with'],['other','Other']];
const role=()=>currentUser?.role||'';
const isPastor=()=>role()==='pastor';
const canUse=()=>['pastor','super_admin'].includes(role());
const myId=()=>currentAuth?.user?.id;
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=()=>ymd(new Date());
function ec(s){try{if(!s||!window.EthiopianCalendar)return '';const [y,m,d]=String(s).slice(0,10).split('-').map(Number);const e=EthiopianCalendar.gregorianToEthiopian(y,m,d);return `${e.day} ${EthiopianCalendar.ETHIOPIAN_MONTHS[e.month-1].en} ${e.year}`}catch(e){return ''}}
const kindLabel=k=>KINDS.find(x=>x[0]===k)?.[1]||k;
const fullName=p=>`${p.first||''} ${p.last||''}`.trim();
const personOf=id=>people.find(p=>String(p.id)===String(id));
const due=n=>n.follow_up_date&&!n.follow_up_done;

async function load(){
  P.error='';
  try{const {data,error}=await supabaseClient.from('pastoral_notes').select('*').order('note_date',{ascending:false}).order('created_at',{ascending:false});if(error)throw error;P.notes=data||[];P.loaded=true}
  catch(e){P.error=/pastoral_notes|relation|schema cache/i.test(e.message||'')?'Pastoral Care is not set up yet. Run schema_v29_pastoral_care.sql in the Supabase SQL editor.':(e.message||'Could not load notes.')}
}
async function reload(){await load();render()}

window.renderPastoral=async function(){
  const root=$('pastoralView');if(!root)return;
  if(!canUse()){root.innerHTML='<div class="panel"><p>You do not have access to Pastoral Care.</p></div>';return}
  if(!P.loaded&&!P.error){root.innerHTML='<div class="panel"><p>Loading…</p></div>';await load();render();return}
  render();
  if(P.loaded)load().then(()=>{if(!$('modal')||$('modal').classList.contains('hidden'))render()});
};

function render(){
  const root=$('pastoralView');if(!root)return;
  const head=`<div class="section-toolbar"><div><span class="eyebrow">PRIVATE</span><h1>Pastoral Care</h1><p>${isPastor()?'Visits, counselling and follow-ups. You can see all notes.':'Your own visit notes. Only you and the pastors can see them.'}</p></div><div class="toolbar-actions"><button class="primary" data-pa="newNote">＋ New note</button></div></div><div class="fin-callout">🔒 These notes are private. They are visible only to the person who wrote them${isPastor()?' and to you as pastor':' and to the pastors'}. Never put notes in a shared chat or screenshot.</div>`;
  if(P.error){root.innerHTML=head+`<div class="panel fin-error"><p>${esc(P.error)}</p><button class="secondary" data-pa="retry">Try again</button></div>`;return}
  const dueList=P.notes.filter(due);const overdue=dueList.filter(n=>n.follow_up_date<today()).length;
  const nav=`<div class="fin-tabs"><button class="fin-tab${P.tab==='follow'?' active':''}" data-pc-tab="follow">Follow-ups${dueList.length?` <b class="fin-dot">${dueList.length}</b>`:''}</button><button class="fin-tab${P.tab==='all'?' active':''}" data-pc-tab="all">All notes</button></div>`;
  root.innerHTML=head+nav+(P.tab==='follow'?viewFollow(dueList,overdue):viewAll());
}
function viewFollow(list,overdue){
  const t=today();
  const rows=list.sort((a,b)=>a.follow_up_date.localeCompare(b.follow_up_date)).map(n=>{const p=personOf(n.person_id);const ph=p?cleanPhone(p.phone):'';const late=n.follow_up_date<t;
    return `<tr class="${late?'sv-declined':''}"><td>${esc(n.follow_up_date)}<br><small>${esc(ec(n.follow_up_date))}</small>${late?'<br><small class="sv-need">overdue</small>':n.follow_up_date===t?'<br><span class="badge green">Today</span>':''}</td><td><b>${esc(n.person_name)}</b><br><small>${esc(kindLabel(n.kind))} on ${esc(n.note_date)}</small></td><td>${esc(n.summary)}</td><td class="fin-actions"><button class="text-btn" data-pa="openNote" data-id="${n.id}">Open</button>${ph?`<a class="text-btn" href="tel:${esc(ph)}">Call</a>`:''}<button class="text-btn good" data-pa="doneFollow" data-id="${n.id}">Done</button></td></tr>`}).join('');
  return `<div class="filter-panel"><span class="muted">${list.length} follow-up${list.length===1?'':'s'} waiting${overdue?` • <b>${overdue} overdue</b>`:''}</span></div><div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>When</th><th>Person</th><th>About</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="4">No follow-ups waiting. Add a follow-up date when you write a note.</td></tr>'}</tbody></table></div></div>`;
}
function viewAll(){
  const q=P.q.trim().toLowerCase();
  const list=P.notes.filter(n=>(!P.kind||n.kind===P.kind)&&(!q||`${n.person_name} ${n.summary} ${n.details||''}`.toLowerCase().includes(q)));
  const rows=list.map(n=>`<tr><td>${esc(n.note_date)}<br><small>${esc(ec(n.note_date))}</small></td><td><b>${esc(n.person_name)}</b></td><td>${esc(kindLabel(n.kind))}</td><td>${esc(n.summary)}${n.details?' <small class="muted">🔒 details inside</small>':''}</td><td class="fin-actions"><button class="text-btn" data-pa="openNote" data-id="${n.id}">Open</button></td></tr>`).join('');
  return `<div class="filter-panel"><label>Type <select data-pc="kind"><option value="">All</option>${KINDS.map(k=>`<option value="${k[0]}"${P.kind===k[0]?' selected':''}>${k[1]}</option>`).join('')}</select></label><input data-pc="q" value="${esc(P.q)}" placeholder="Search name or summary…"><span class="muted">${list.length} notes</span></div><div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Person</th><th>Type</th><th>Summary</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="5">No notes yet.</td></tr>'}</tbody></table></div></div>`;
}

/* ---------- note form ---------- */
let picked=null;
function noteForm(n){
  picked=n&&n.person_id?{id:n.person_id,name:n.person_name}:(n?{id:null,name:n.person_name}:null);
  openModal(n?'Edit note':'New pastoral note',`<form id="pcForm"><label class="fin-wide">Person — search a member<input id="pcSearch" autocomplete="off" placeholder="Type at least 2 letters…"></label><div id="pcResults" class="fin-results"></div><div id="pcChosen" class="fin-chosen${picked?'':' hidden'}">${picked?`✔ <b>${esc(picked.name)}</b>`:''}</div><div class="form-grid"><label class="fin-wide">Or type a name (not a member)<input id="pcName" placeholder="Name"></label><label>Type<select name="kind">${KINDS.map(k=>`<option value="${k[0]}"${(n?.kind||'visit')===k[0]?' selected':''}>${k[1]}</option>`).join('')}</select></label><label>Date<input type="date" name="note_date" required value="${esc(n?.note_date||today())}"></label><label class="fin-wide">Summary (shown in the list)<input name="summary" required maxlength="140" value="${esc(n?.summary||'')}" placeholder="e.g. Hospital visit after surgery"></label><label class="fin-wide">Private details<textarea name="details" rows="6" placeholder="What was shared, prayer needs, what you agreed to do…">${esc(n?.details||'')}</textarea></label><label>Follow up on (optional)<input type="date" name="follow_up_date" value="${esc(n?.follow_up_date||'')}"></label></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Save note</button></div></form>`);
  $('pcSearch').addEventListener('input',e=>{const q=e.target.value.trim().toLowerCase();if(q.length<2){$('pcResults').innerHTML='';return}
    const hits=people.filter(allowed).filter(p=>`${fullName(p)} ${p.phone||''}`.toLowerCase().includes(q)).slice(0,8);
    $('pcResults').innerHTML=hits.map(p=>`<button type="button" class="fin-result" data-pid="${p.id}"><b>${esc(fullName(p))}</b> <small>${esc(p.member_no||'')}</small></button>`).join('')||'<small class="muted">No member found — type the name below.</small>'});
  $('pcResults').addEventListener('click',e=>{const b=e.target.closest('.fin-result');if(!b)return;const p=personOf(b.dataset.pid);picked={id:p.id,name:fullName(p)};$('pcResults').innerHTML='';$('pcSearch').value='';$('pcName').value='';$('pcChosen').classList.remove('hidden');$('pcChosen').innerHTML=`✔ <b>${esc(picked.name)}</b>`});
  $('pcForm').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('.primary');btn.disabled=true;try{
    const f=new FormData(e.target);const typed=$('pcName').value.trim();const who=picked&&!typed?picked:(typed?{id:null,name:typed}:picked);if(!who||!who.name)throw new Error('Choose a member or type a name.');
    const row={person_id:who.id,person_name:who.name,kind:f.get('kind'),note_date:f.get('note_date'),summary:f.get('summary').trim(),details:f.get('details').trim()||null,follow_up_date:f.get('follow_up_date')||null};
    if(n&&row.follow_up_date!==n.follow_up_date)row.follow_up_done=false;
    const {error}=await (n?supabaseClient.from('pastoral_notes').update(row).eq('id',n.id):supabaseClient.from('pastoral_notes').insert(row));if(error)throw error;
    closeModal();await reload();toast('Note saved.')}catch(err){toast(err.message);btn.disabled=false}};
}
function openNote(id){
  const n=P.notes.find(x=>x.id===id);if(!n)return;
  const others=P.notes.filter(x=>x.id!==id&&(n.person_id?x.person_id===n.person_id:x.person_name===n.person_name)).slice(0,6);
  openModal(`${n.person_name} — ${kindLabel(n.kind)}`,`<p class="muted">${esc(n.note_date)} (${esc(ec(n.note_date))}) • written by ${esc(n.created_by_name||'—')}</p><p><b>${esc(n.summary)}</b></p><p class="cm-body">${n.details?esc(n.details):'<span class="muted">No private details.</span>'}</p>${n.follow_up_date?`<p class="fin-chosen">Follow-up: <b>${esc(n.follow_up_date)}</b> ${n.follow_up_done?'— done ✓':''}</p>`:''}${others.length?`<h3 style="margin-top:14px">Earlier notes for this person</h3>${others.map(o=>`<div class="fin-line"><span>${esc(o.note_date)}</span><span style="flex:1">${esc(kindLabel(o.kind))}: ${esc(o.summary)}</span></div>`).join('')}`:''}<div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Close</button>${due(n)?`<button type="button" class="secondary" data-pa="doneFollow" data-id="${n.id}">Follow-up done</button>`:''}<button type="button" class="secondary" data-pa="editNote" data-id="${n.id}">Edit</button><button type="button" class="text-btn danger" data-pa="delNote" data-id="${n.id}">Delete</button></div>`);
}
async function doneFollow(id){const {error}=await supabaseClient.from('pastoral_notes').update({follow_up_done:true}).eq('id',id);if(error){toast(error.message);return}closeModal();await reload();toast('Follow-up marked done.')}
async function delNote(id){if(!confirm('Delete this note permanently?'))return;const {error}=await supabaseClient.from('pastoral_notes').delete().eq('id',id);if(error){toast(error.message);return}closeModal();await reload()}

/* ---------- events ---------- */
const actions={retry:()=>{P.error='';P.loaded=false;window.renderPastoral()},newNote:()=>noteForm(null),openNote,editNote:id=>noteForm(P.notes.find(n=>n.id===id)),doneFollow,delNote};
function bind(){
  const root=$('pastoralView');if(!root||root.dataset.bound)return;root.dataset.bound='1';
  document.addEventListener('click',e=>{const t=e.target.closest('[data-pc-tab],[data-pa]');if(!t)return;if(!(root.contains(t)||$('modal')?.contains(t)))return;
    if(t.dataset.pcTab){P.tab=t.dataset.pcTab;render();return}actions[t.dataset.pa]?.(t.dataset.id)});
  root.addEventListener('change',e=>{if(e.target.dataset.pc==='kind'){P.kind=e.target.value;render()}});
  root.addEventListener('input',e=>{if(e.target.dataset.pc!=='q')return;P.q=e.target.value;const pos=e.target.selectionStart;render();const el=root.querySelector('[data-pc="q"]');if(el){el.focus();el.setSelectionRange(pos,pos)}});
}
window.setupPastoralAccess=function(){
  Object.assign(P,{notes:[],loaded:false,error:'',tab:'follow',kind:'',q:''});if($('pastoralView'))$('pastoralView').innerHTML='';
  document.querySelectorAll('.pastoral-nav').forEach(x=>x.classList.toggle('hidden',!canUse()));
  bind();
};
})();
