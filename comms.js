/* MKC Portal – Communication
   Announcements, birthdays & anniversaries, prayer requests, and a message helper.
   Announcements and prayer requests need supabase/schema_v27_communication.sql. */
(function(){
'use strict';
const C={ann:[],prayer:[],loaded:false,error:'',tab:'announcements',days:'14',kind:'both',prayerFilter:'open'};
const B={aud:'all',tpl:'service',text:'',sent:new Set()};
const role=()=>currentUser?.role||'';
const isAdminRole=()=>['super_admin','secretary','pastor'].includes(role());
const isDept=()=>role()==='department_user';
const canUse=()=>isAdminRole()||isDept();
const myId=()=>currentAuth?.user?.id;
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=()=>ymd(new Date());
const dateOf=ts=>ts?ymd(new Date(ts)):'';
function ec(s){try{if(!s||!window.EthiopianCalendar)return '';const [y,m,d]=String(s).slice(0,10).split('-').map(Number);const e=EthiopianCalendar.gregorianToEthiopian(y,m,d);return `${e.day} ${EthiopianCalendar.ETHIOPIAN_MONTHS[e.month-1].en} ${e.year}`}catch(e){return ''}}
const deptName=id=>departments.find(d=>String(d.id)===String(id))?.name||'Department';
const cleanPhone=s=>String(s||'').replace(/[^\d+]/g,'');
const go=url=>{const a=document.createElement('a');a.href=url;a.style.display='none';document.body.appendChild(a);a.click();a.remove()};
const smsUrl=(phone,body)=>'sms:'+cleanPhone(phone)+'?&body='+encodeURIComponent(body||'');
const store={get(k,d){try{return localStorage.getItem(k)||d}catch(e){return d}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
const visiblePeople=()=>people.filter(allowed);

/* ---------- data ---------- */
async function loadComms(){
  C.error='';
  try{
    const a=await supabaseClient.from('announcements').select('*').order('pinned',{ascending:false}).order('created_at',{ascending:false});
    const p=await supabaseClient.from('prayer_requests').select('*').order('created_at',{ascending:false});
    const bad=a.error||p.error;if(bad)throw bad;
    C.ann=a.data||[];C.prayer=p.data||[];C.loaded=true;
  }catch(e){C.error=/announcements|prayer_requests|relation|schema cache/i.test(e.message||'')?'Announcements and prayer requests are not set up yet. Run schema_v27_communication.sql in the Supabase SQL editor. Birthdays and messages still work.':(e.message||'Could not load communication data.')}
}
const activeAnn=a=>!a.expires_date||a.expires_date>=today();
async function reload(){await loadComms();render();renderDashBanner()}

/* ---------- shell ---------- */
const tabs=()=>[['announcements','Announcements'],['birthdays','Birthdays & Anniversaries'],['prayer','Prayer Requests'],['messages','Send Messages']];
window.renderComms=async function(){
  const root=$('commsView');if(!root)return;
  if(!canUse()){root.innerHTML='<div class="panel"><p>You do not have access to this section.</p></div>';return}
  render();
  await loadComms();render();renderDashBanner();
};
function render(){
  const root=$('commsView');if(!root)return;
  const nav=`<div class="fin-tabs">${tabs().map(t=>`<button class="fin-tab${C.tab===t[0]?' active':''}" data-ctab="${t[0]}">${t[1]}</button>`).join('')}</div>`;
  const head=`<div class="section-toolbar"><div><span class="eyebrow">CHURCH LIFE</span><h1>Communication</h1><p>Announcements, birthdays, prayer requests and messages to your people.</p></div><div class="toolbar-actions" id="commsActions"></div></div>`;
  const missing=C.error&&['announcements','prayer'].includes(C.tab)?`<div class="panel fin-error"><p>${esc(C.error)}</p></div>`:'';
  const body=missing||{announcements:viewAnnouncements,birthdays:viewBirthdays,prayer:viewPrayer,messages:viewMessages}[C.tab]();
  root.innerHTML=head+nav+body;
  const acts={announcements:!C.error?'<button class="primary" data-ca="newAnn">＋ New Announcement</button>':'',prayer:!C.error?'<button class="primary" data-ca="newPrayer">＋ New Prayer Request</button>':''};
  $('commsActions').innerHTML=acts[C.tab]||'';
  if(C.tab==='messages')updateMsgPreview();
}

/* ---------- announcements ---------- */
function canEditAnn(a){return isAdminRole()||a.created_by===myId()}
function viewAnnouncements(){
  const list=C.ann.filter(a=>isAdminRole()||activeAnn(a));
  const cards=list.map(a=>`<div class="panel comms-card${a.pinned?' pinned':''}${activeAnn(a)?'':' expired'}"><div class="comms-card-head"><h3>${a.pinned?'📌 ':''}${esc(a.title)}</h3><span class="badge ${a.audience==='all'?'green':''}">${a.audience==='all'?'Whole church':esc(deptName(a.department_id))}</span></div><p class="comms-body">${esc(a.body)}</p><small class="muted">${esc(a.created_by_name||'')} • ${esc(dateOf(a.created_at))} <span>(${esc(ec(dateOf(a.created_at)))})</span>${a.expires_date?` • until ${esc(a.expires_date)}`:''}${activeAnn(a)?'':' • <b>expired</b>'}</small>${canEditAnn(a)?`<div class="fin-actions"><button class="text-btn" data-ca="editAnn" data-id="${a.id}">Edit</button><button class="text-btn danger" data-ca="delAnn" data-id="${a.id}">Delete</button></div>`:''}</div>`).join('');
  return cards||'<div class="panel"><p>No announcements yet. Click “New Announcement” to post one.</p></div>';
}
function annForm(a){
  const deps=isDept()?departments.filter(d=>String(d.id)===String(currentUser.department_id)):departments.filter(d=>d.active!==false);
  const aud=a?(a.audience==='all'?'all':String(a.department_id)):(isDept()?String(currentUser.department_id):'all');
  openModal(a?'Edit Announcement':'New Announcement',`<form id="annForm"><div class="form-grid"><label class="fin-wide">Title<input name="title" required maxlength="120" value="${esc(a?.title||'')}"></label><label class="fin-wide">Message<textarea name="body" required rows="5" style="width:100%">${esc(a?.body||'')}</textarea></label><label>Who should see it<select name="aud">${isAdminRole()?`<option value="all"${aud==='all'?' selected':''}>Whole church</option>`:''}${deps.map(d=>`<option value="${d.id}"${aud===String(d.id)?' selected':''}>${esc(d.name)} only</option>`).join('')}</select></label><label>Show until (optional)<input type="date" name="expires_date" value="${esc(a?.expires_date||'')}"></label><label class="fin-wide"><span><input type="checkbox" name="pinned"${a?.pinned?' checked':''}> Pin to the top</span></label></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">${a?'Save Changes':'Post Announcement'}</button></div></form>`);
  $('annForm').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('.primary');btn.disabled=true;try{
    const fd=new FormData(e.target);const aud=fd.get('aud');
    const row={title:fd.get('title').trim(),body:fd.get('body').trim(),audience:aud==='all'?'all':'department',department_id:aud==='all'?null:aud,pinned:fd.get('pinned')==='on',expires_date:fd.get('expires_date')||null};
    const q=a?supabaseClient.from('announcements').update(row).eq('id',a.id):supabaseClient.from('announcements').insert(row);
    const {error}=await q;if(error)throw error;closeModal();await reload();toast(a?'Announcement updated.':'Announcement posted.')
  }catch(err){toast(err.message);btn.disabled=false}};
}
async function delAnn(id){if(!confirm('Delete this announcement?'))return;const {error}=await supabaseClient.from('announcements').delete().eq('id',id);if(error){toast(error.message);return}await reload()}

/* ---------- dashboard banner ---------- */
function renderDashBanner(){
  const el=$('commsDashboard');if(!el)return;
  const list=C.ann.filter(activeAnn).slice(0,3);
  el.innerHTML=list.length?`<div class="comms-banner"><div class="comms-banner-head"><b>📣 Announcements</b><button class="text-btn" data-ca="openComms">See all</button></div>${list.map(a=>`<div class="comms-banner-item"><b>${esc(a.title)}</b> <small class="muted">${a.audience==='all'?'Whole church':esc(deptName(a.department_id))}</small><br><span>${esc(a.body.length>160?a.body.slice(0,157)+'…':a.body)}</span></div>`).join('')}</div>`:`<div class="comms-banner"><div class="comms-banner-head"><b>📣 Announcements</b><button class="text-btn" data-ca="openComms">Add or see all</button></div><div class="comms-banner-item">${C.error?'Announcements could not be loaded: '+esc(C.error):'No current announcements.'}</div></div>`;
}

/* ---------- birthdays & anniversaries ---------- */
function nextOcc(dateStr,t0){
  const [y,m,d]=String(dateStr).slice(0,10).split('-').map(Number);if(!y||!m||!d)return null;
  const make=yr=>{let dd=d;if(m===2&&d===29&&!(yr%4===0&&(yr%100!==0||yr%400===0)))dd=28;return new Date(yr,m-1,dd)};
  let yr=t0.getFullYear(),dt=make(yr);if(dt<t0){yr++;dt=make(yr)}
  return {date:dt,iso:ymd(dt),years:yr-y,days:Math.round((dt-t0)/86400000)};
}
function upcoming(){
  const t0=new Date();t0.setHours(0,0,0,0);const lim=Number(C.days);const out=[];
  visiblePeople().forEach(p=>{
    if(C.kind!=='anniv'&&p.dob){const o=nextOcc(p.dob,t0);if(o&&o.days<=lim&&o.years>0)out.push({p,type:'bday',...o})}
    if(C.kind!=='bday'&&p.membership){const o=nextOcc(p.membership,t0);if(o&&o.days<=lim&&o.years>0)out.push({p,type:'anniv',...o})}
  });
  return out.sort((a,b)=>a.days-b.days||`${a.p.first}`.localeCompare(`${b.p.first}`));
}
const TPL={bday:'Happy birthday {name}! 🎂 May God bless you with another year full of His grace. — MKC Amanuel Church',anniv:'Dear {name}, thank you for {years} years with our church family. God bless you and your household! — MKC Amanuel Church'};
const tplText=(type,p,years)=>store.get('mkc_tpl_'+type,TPL[type]).replaceAll('{name}',p.first||'').replaceAll('{years}',String(years||''));
function viewBirthdays(){
  const list=upcoming();
  const rows=list.map((x,i)=>`<tr><td>${x.days===0?'<b>Today</b>':x.days===1?'Tomorrow':'In '+x.days+' days'}<br><small>${esc(x.iso)} • ${esc(ec(x.iso))}</small></td><td><b>${esc(x.p.first)} ${esc(x.p.last)}</b><br><small>${esc(x.p.dept||'')}</small></td><td>${x.type==='bday'?`🎂 Turns <b>${x.years}</b>`:`⛪ <b>${x.years}</b> year${x.years===1?'':'s'} as a member`}</td><td>${esc(x.p.phone||'—')}</td><td class="fin-actions">${x.p.phone?`<button class="text-btn good" data-ca="bdSms" data-i="${i}">Message</button><button class="text-btn" data-ca="bdCall" data-i="${i}">Call</button>`:''}<button class="text-btn" data-ca="bdCopy" data-i="${i}">Copy greeting</button></td></tr>`).join('');
  window.__bd=list;
  return `<div class="filter-panel"><label>Show <select data-cf="days">${[['7','Next 7 days'],['14','Next 14 days'],['30','Next 30 days'],['60','Next 60 days']].map(o=>`<option value="${o[0]}"${C.days===o[0]?' selected':''}>${o[1]}</option>`).join('')}</select></label><label>Type <select data-cf="kind"><option value="both"${C.kind==='both'?' selected':''}>Birthdays & anniversaries</option><option value="bday"${C.kind==='bday'?' selected':''}>Birthdays only</option><option value="anniv"${C.kind==='anniv'?' selected':''}>Membership anniversaries only</option></select></label><button class="secondary" data-ca="editTpl">Edit greeting messages</button><span class="muted">${list.length} coming up</span></div><div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>When</th><th>Person</th><th>What</th><th>Phone</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="5">Nobody has a birthday or anniversary in this period.</td></tr>'}</tbody></table></div></div>`;
}
function editTpl(){
  openModal('Greeting messages',`<form id="tplForm"><p class="muted">Use {name} for the person’s first name and {years} for the number of years. Saved on this device.</p><label>Birthday greeting<textarea name="bday" rows="3" style="width:100%">${esc(store.get('mkc_tpl_bday',TPL.bday))}</textarea></label><label>Membership anniversary greeting<textarea name="anniv" rows="3" style="width:100%">${esc(store.get('mkc_tpl_anniv',TPL.anniv))}</textarea></label><div class="form-actions"><button type="button" class="secondary" id="tplReset">Reset to default</button><button class="primary">Save</button></div></form>`);
  $('tplReset').onclick=()=>{store.set('mkc_tpl_bday',TPL.bday);store.set('mkc_tpl_anniv',TPL.anniv);closeModal();render();toast('Greetings reset.')};
  $('tplForm').onsubmit=e=>{e.preventDefault();const fd=new FormData(e.target);store.set('mkc_tpl_bday',fd.get('bday'));store.set('mkc_tpl_anniv',fd.get('anniv'));closeModal();toast('Greetings saved.')};
}
async function copyText(t,msg){try{await navigator.clipboard.writeText(t)}catch(e){const x=document.createElement('textarea');x.value=t;document.body.appendChild(x);x.select();document.execCommand('copy');x.remove()}toast(msg)}

/* ---------- prayer requests ---------- */
function viewPrayer(){
  const f=C.prayerFilter;const list=C.prayer.filter(r=>f==='all'||r.status===f);
  const chips=['open','answered','closed','all'].map(s=>`<button class="fin-chip${f===s?' active':''}" data-cf="prayerFilter" data-val="${s}">${s[0].toUpperCase()+s.slice(1)} <small>${s==='all'?C.prayer.length:C.prayer.filter(r=>r.status===s).length}</small></button>`).join('');
  const cards=list.map(r=>`<div class="panel comms-card"><div class="comms-card-head"><h3>🙏 ${esc(r.requester_name)}</h3><span class="badge ${r.status==='answered'?'green':r.status==='closed'?'red':''}">${r.status[0].toUpperCase()+r.status.slice(1)}</span></div><p class="comms-body">${esc(r.request)}</p>${r.answered_note?`<p class="comms-answer">✔ ${esc(r.answered_note)}</p>`:''}<small class="muted">Entered by ${esc(r.created_by_name||'—')} • ${esc(dateOf(r.created_at))} (${esc(ec(dateOf(r.created_at)))})</small>${isAdminRole()||r.created_by===myId()?`<div class="fin-actions">${r.status==='open'?`<button class="text-btn good" data-ca="prayAnswered" data-id="${r.id}">Mark answered</button><button class="text-btn" data-ca="prayClose" data-id="${r.id}">Close</button>`:`<button class="text-btn" data-ca="prayReopen" data-id="${r.id}">Reopen</button>`}</div>`:''}</div>`).join('');
  return `<div class="fin-callout">🔒 Prayer requests are private. Only the pastors, the church office and the person who entered the request can see them.</div><div class="fin-chips">${chips}</div>${cards||'<div class="panel"><p>No prayer requests here.</p></div>'}`;
}
function newPrayer(){
  const ppl=visiblePeople();
  openModal('New Prayer Request',`<form id="prayForm"><datalist id="prayPeople">${ppl.map(p=>`<option value="${esc(p.first+' '+p.last)}"></option>`).join('')}</datalist><div class="form-grid"><label class="fin-wide">Who is it for? (pick a member or type a name)<input name="name" list="prayPeople" required autocomplete="off"></label><label class="fin-wide">Prayer request<textarea name="request" rows="5" required style="width:100%" placeholder="Share what to pray for…"></textarea></label></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Save Request</button></div></form>`);
  $('prayForm').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('.primary');btn.disabled=true;try{
    const fd=new FormData(e.target);const name=fd.get('name').trim();const hit=ppl.find(p=>`${p.first} ${p.last}`.toLowerCase()===name.toLowerCase());
    const {error}=await supabaseClient.from('prayer_requests').insert({person_id:hit?.id||null,requester_name:name,request:fd.get('request').trim()});if(error)throw error;
    closeModal();await reload();toast('Prayer request saved.')}catch(err){toast(err.message);btn.disabled=false}};
}
async function setPrayer(id,patch,msg){const {error}=await supabaseClient.from('prayer_requests').update(patch).eq('id',id);if(error){toast(error.message);return}closeModal();await reload();toast(msg)}
function prayAnswered(id){
  openModal('Mark as answered',`<form id="ansForm"><label>Testimony / note (optional)<textarea name="note" rows="3" style="width:100%"></textarea></label><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Mark answered</button></div></form>`);
  $('ansForm').onsubmit=e=>{e.preventDefault();setPrayer(id,{status:'answered',answered_note:new FormData(e.target).get('note').trim()||null},'Marked as answered.')};
}

/* ---------- message helper ---------- */
const MSG={service:'Dear {name}, you are warmly invited to our service this Sunday. We would love to see you! — MKC Amanuel Church',event:'Dear {name}, please join us for our upcoming church event. Details: ',prayer:'Dear {name}, you are invited to our prayer meeting. Come and pray with us. — MKC Amanuel Church',welcome:'Dear {name}, thank you for visiting MKC Amanuel Church. We were blessed to have you and hope to see you again!',care:'Dear {name}, we missed you and are praying for you. Is there anything we can help with? — MKC Amanuel Church',custom:''};
function audience(){
  const base=visiblePeople().filter(p=>p.phone);const a=B.aud;
  if(a==='all')return base;
  if(a.startsWith('dept:'))return base.filter(p=>(p.department_ids||[p.department_id]).map(String).includes(a.slice(5)));
  if(a.startsWith('age:'))return base.filter(p=>ageGroup(ageOf(p.dob))===a.slice(4));
  return base;
}
function viewMessages(){
  if(!B.text&&B.tpl!=='custom')B.text=MSG[B.tpl];
  const deps=departments.filter(d=>d.active!==false&&(isAdminRole()||String(d.id)===String(currentUser.department_id)));
  const list=audience();
  return `<div class="fin-callout">📱 Messages go from <b>your own phone</b> using its normal messaging app, one person at a time with their name filled in. No SMS service is needed.</div><div class="fin-grid2"><div class="panel"><h3>1. Who</h3><label>Send to<select data-cm="aud"><option value="all"${B.aud==='all'?' selected':''}>Everyone I can see (with a phone)</option>${deps.map(d=>`<option value="dept:${d.id}"${B.aud==='dept:'+d.id?' selected':''}>${esc(d.name)}</option>`).join('')}${['Children','Youth','Adult','Senior'].map(g=>`<option value="age:${g}"${B.aud==='age:'+g?' selected':''}>${g}</option>`).join('')}</select></label><h3 style="margin-top:16px">2. Message</h3><label>Template<select data-cm="tpl">${[['service','Sunday service invitation'],['event','Event invitation'],['prayer','Prayer meeting'],['welcome','Welcome a visitor'],['care','We missed you'],['custom','Write my own']].map(o=>`<option value="${o[0]}"${B.tpl===o[0]?' selected':''}>${o[1]}</option>`).join('')}</select></label><label>Text (use {name} for the first name)<textarea id="msgText" rows="5" style="width:100%">${esc(B.text)}</textarea></label><p class="muted" id="msgPreview"></p><div class="fin-report-actions"><button class="secondary" data-ca="msgCopyText">Copy message</button><button class="secondary" data-ca="msgCopyNums">Copy all numbers</button></div></div><div class="panel"><h3>3. Send <span class="muted">(${list.length} people)</span></h3><p class="muted">Tap <b>Send</b> next to each name. Your messaging app opens with the message ready; press send there, then come back.</p><div class="msg-list">${list.map(p=>`<div class="fin-line${B.sent.has(String(p.id))?' sent':''}" data-pid="${p.id}"><span style="flex:1"><b>${esc(p.first)} ${esc(p.last)}</b><br><small>${esc(p.phone)}</small></span><button class="text-btn good" data-ca="msgSend" data-id="${p.id}">${B.sent.has(String(p.id))?'✔ Sent':'Send'}</button></div>`).join('')||'<p class="muted">No one with a phone number in this group.</p>'}</div></div></div>`;
}
function updateMsgPreview(){
  const t=$('msgText');if(!t)return;const first=audience()[0];
  $('msgPreview').textContent=first?'Preview: '+t.value.replaceAll('{name}',first.first||''):'';
  t.oninput=()=>{B.text=t.value;B.tpl=B.tpl;const f=audience()[0];$('msgPreview').textContent=f?'Preview: '+t.value.replaceAll('{name}',f.first||''):''};
}

/* ---------- events ---------- */
const act={
  newAnn:()=>annForm(null),editAnn:id=>annForm(C.ann.find(a=>a.id===id)),delAnn,newPrayer,editTpl,
  openComms:()=>{C.tab='announcements';showView('comms')},
  bdSms:i=>{const x=window.__bd[+i];go(smsUrl(x.p.phone,tplText(x.type,x.p,x.years)))},
  bdCall:i=>go('tel:'+cleanPhone(window.__bd[+i].p.phone)),
  bdCopy:i=>{const x=window.__bd[+i];copyText(tplText(x.type,x.p,x.years),'Greeting copied.')},
  prayAnswered,prayClose:id=>setPrayer(id,{status:'closed'},'Request closed.'),prayReopen:id=>setPrayer(id,{status:'open'},'Request reopened.'),
  msgCopyText:()=>copyText(B.text,'Message copied.'),
  msgCopyNums:()=>{const n=audience().map(p=>cleanPhone(p.phone));if(!n.length){toast('No numbers.');return}copyText(n.join(', '),n.length+' numbers copied.')},
  msgSend:id=>{const p=people.find(x=>String(x.id)===String(id));if(!p)return;const body=B.text.replaceAll('{name}',p.first||'');if(!body.trim()){toast('Write a message first.');return}
    B.sent.add(String(id));const row=document.querySelector(`#commsView [data-pid="${id}"]`);if(row){row.classList.add('sent');row.querySelector('button').textContent='✔ Sent'}go(smsUrl(p.phone,body))}
};
function bind(){
  if(document.body.dataset.commsBound)return;document.body.dataset.commsBound='1';
  document.addEventListener('click',e=>{
    const t=e.target.closest('[data-ctab],[data-ca],[data-cf][data-val]');if(!t)return;
    if(!($('commsView')?.contains(t)||$('modal')?.contains(t)||$('commsDashboard')?.contains(t)))return;
    if(t.dataset.ctab){C.tab=t.dataset.ctab;render();return}
    if(t.dataset.cf){C[t.dataset.cf]=t.dataset.val;render();return}
    act[t.dataset.ca]?.(t.dataset.id||t.dataset.i);
  });
  document.addEventListener('change',e=>{
    const t=e.target;if(!$('commsView')?.contains(t))return;
    if(t.dataset.cf){C[t.dataset.cf]=t.value;render()}
    if(t.dataset.cm==='aud'){B.aud=t.value;B.sent.clear();render()}
    if(t.dataset.cm==='tpl'){B.tpl=t.value;B.text=t.value==='custom'?'':MSG[t.value];render()}
  });
}
window.setupCommsAccess=function(){
  Object.assign(C,{ann:[],prayer:[],loaded:false,error:'',tab:'announcements'});B.sent.clear();B.text='';
  document.querySelectorAll('.comms-nav').forEach(x=>x.classList.toggle('hidden',!canUse()));
  bind();
  if(!canUse())return;
  const dv=$('dashboardView');if(dv&&!$('commsDashboard')){const el=document.createElement('div');el.id='commsDashboard';dv.insertBefore(el,dv.children[1]||null)}
  loadComms().then(renderDashBanner);
};
})();
