/* MKC Portal – Member self-service ("My Portal")
   Members sign in with their own account and see only their own record: profile, giving, events, groups, QR card.
   Needs supabase/schema_v30a_member_role.sql and schema_v30_members_checkin.sql.
   Also holds small helpers shared by the check-in and children's screens (QR drawing, printing). */
(function(){
'use strict';
const M={data:null,loaded:false,error:'',tab:'home',year:'',giving:null,token:''};
const role=()=>currentUser?.role||'';
const isMember=()=>role()==='member';
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
function ec(s){try{if(!s||!window.EthiopianCalendar)return '';const [y,m,d]=String(s).slice(0,10).split('-').map(Number);const e=EthiopianCalendar.gregorianToEthiopian(y,m,d);return `${e.day} ${EthiopianCalendar.ETHIOPIAN_MONTHS[e.month-1].en} ${e.year}`}catch(e){return ''}}
const money=n=>'ETB '+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const cap=v=>String(v||'').replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());

/* ---------- shared helpers (used by checkin.js and children.js) ---------- */
window.mkcQr=function(text,cell){
  try{const q=qrcode(0,'M');q.addData(String(text));q.make();return q.createSvgTag({cellSize:cell||5,margin:2,scalable:true})}
  catch(e){return `<div class="muted">The QR picture could not be drawn.<br>Code: ${esc(text)}</div>`}
};
window.mkcPrint=function(title,body,css){
  const f=document.createElement('iframe');f.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0';document.body.appendChild(f);
  const d=f.contentWindow.document;d.open();
  d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:0;padding:16px}${css||''}</style></head><body>${body}</body></html>`);d.close();
  setTimeout(()=>{f.contentWindow.focus();f.contentWindow.print();setTimeout(()=>f.remove(),3000)},350);
};

/* ---------- data ---------- */
async function load(){
  M.error='';
  try{const {data,error}=await supabaseClient.rpc('member_portal');if(error)throw error;M.data=data;M.loaded=true;const t=await supabaseClient.rpc('my_tithe');M.tithe=t.error?null:t.data;if(!M.year&&data.giving_years?.length)M.year=String(data.giving_years[0])}
  catch(e){M.error=/member_portal|function|schema cache/i.test(e.message||'')?'My Portal is not set up yet. Ask the church office to run schema_v30_members_checkin.sql.':(e.message||'Could not load your information.')}
}
async function reload(){await load();render()}
window.renderMine=async function(){
  const root=$('mineView');if(!root)return;
  if(!isMember()){root.innerHTML='<div class="panel"><p>This page is for members.</p></div>';return}
  if(!M.loaded&&!M.error){root.innerHTML='<div class="panel"><p>Loading…</p></div>';await load()}
  render();
};
const TABS=[['home','Home'],['profile','My Profile'],['giving','My Giving'],['give','🎁 Give'],['serving','My Serving'],['telegram','Reminders'],['group','My Bible Study Group'],['prayer','Prayer'],['events','Events'],['card','My Card']];
function render(){
  const root=$('mineView');if(!root)return;
  const p=M.data?.person;
  const head=`<div class="section-toolbar"><div><span class="eyebrow">MY PORTAL</span><h1>${p?`Welcome, ${esc(p.first_name)}`:'My Portal'}</h1><p>Your own record at MKC Amanuel Church. Only you can see this.</p></div></div>`;
  if(M.error){$('mineView').innerHTML=head+`<div class="panel fin-error"><p>${esc(M.error)}</p><button class="secondary" data-mp="retry">Try again</button></div>`;return}
  const nav=`<div class="fin-tabs">${TABS.map(t=>`<button class="fin-tab${M.tab===t[0]?' active':''}" data-mp-tab="${t[0]}">${t[1]}</button>`).join('')}</div>`;
  root.innerHTML=head+nav+({home:viewHome,profile:viewProfile,giving:viewGiving,events:viewEvents,card:viewCard,serving:viewWait,telegram:viewWait,group:viewWait,prayer:viewWait}[M.tab])();
  if(M.tab==='home')mkcTitheBind(root,async(msg,ok)=>{toast(msg);if(ok)await reload()});
  if(M.tab==='card')drawCard();
  if(M.tab==='serving'||M.tab==='telegram')loadServing(M.tab);
  if(M.tab==='group')loadGroup();
  if(M.tab==='prayer')loadPrayer();
  if(M.tab==='giving'&&M.year&&(!M.giving||M.giving.year!==M.year))loadGiving();
  if(M.tab==='profile')bindProfileForms();
}

/* ---------- Serving and Telegram reminders ---------- */
function viewWait(){return '<div class="panel iv-panel" id="mpServe">Loading…</div>'}
async function loadServing(tab){
  const {data,error}=await supabaseClient.rpc('my_serving');
  const el=$('mpServe');if(!el||M.tab!==tab)return;
  if(error){el.textContent=error.message;return}
  if(!data.linked){el.textContent='Your account is not linked to a member record yet. Please contact the church office.';return}
  if(tab==='telegram'){
    const bot=CFG.telegramBot,url='https://t.me/'+bot;
    el.innerHTML=`<h3>Telegram reminders</h3><p><b>${data.telegram?'✅ Connected':'Not connected yet'}</b></p>${data.telegram?'':`<p>Open the bot, press Start, then share your phone number. Use the number the church has for you.</p><p><a class="primary" href="${esc(url)}" target="_blank" rel="noopener">Connect Telegram</a></p><div style="max-width:220px">${mkcQr(url,6)}</div>`}`;
    return;
  }
  el.innerHTML='<h3>My upcoming serving</h3>'+(data.duties.map(d=>`<div style="border-top:1px solid #8885;padding:10px 0"><b>${esc(d.duty_date)}</b> <span class="muted">(${esc(ec(d.duty_date))})</span><br>${esc(d.service_name)} · ${esc(d.role_name)} · ${esc(cap(d.status))}
    ${['assigned','confirmed'].includes(d.status)?`<br>${d.status==='assigned'?`<button class="secondary" data-duty="${esc(d.id)}" data-yes="1">Confirm</button> `:''}<button class="text-btn" data-duty="${esc(d.id)}">I can't make it</button>`:''}</div>`).join('')||'<p class="muted">No upcoming duties.</p>');
  el.onclick=async e=>{
    const b=e.target.closest('[data-duty]');if(!b)return;
    if(!b.dataset.yes&&!confirm('Tell your leader you cannot serve on this date?'))return;
    const {error}=await supabaseClient.rpc('my_duty_answer',{p_id:b.dataset.duty,p_yes:!!b.dataset.yes});
    if(error)toast(error.message);else loadServing('serving');
  };
}

/* ---------- Small group and prayer ---------- */
async function loadGroup(){
  const {data,error}=await supabaseClient.rpc('my_group');
  const el=$('mpServe');if(!el||M.tab!=='group')return;
  if(error){el.textContent=error.message;return}
  el.innerHTML=data.groups.map(g=>`<h3>${esc(g.name)}</h3><p>Leader: ${esc(g.leader_name||'—')}<br>Meets: ${esc([g.meeting_day,g.meeting_time,g.location].filter(Boolean).join(' · ')||'—')}</p>
    <h4>My attendance</h4>${g.attendance.map(a=>`<div>${esc(a.session_date)} · ${a.present?'✅ Present':'Absent'}</div>`).join('')||'<p class="muted">No records yet.</p>'}`).join('')
    ||`<p class="muted">${data.linked?'You are not in a Bible study group yet. Contact the church office to join one.':'Your account is not linked to a member record yet.'}</p>`;
}
async function loadPrayer(msg){
  const {data,error}=await supabaseClient.rpc('my_prayers');
  const el=$('mpServe');if(!el||M.tab!=='prayer')return;
  if(error){el.textContent=error.message;return}
  el.innerHTML=`<h3>Prayer request / የጸሎት ርዕስ</h3><p class="muted">Seen by the Pastor, Secretary and Super Admin.</p>
    <form><textarea name="t" rows="4" minlength="5" maxlength="2000" required style="width:100%"></textarea><button class="primary">Send</button></form>
    <p role="status">${esc(msg||'')}</p>${data.map(p=>`<div style="border-top:1px solid #8885;padding:8px 0">${esc(p.request)}<br><span class="muted">${esc(p.created_at.slice(0,10))} · ${esc(cap(p.status))}</span>${p.answered_note?`<br>${esc(p.answered_note)}`:''}</div>`).join('')}`;
  el.querySelector('form').onsubmit=async e=>{
    e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;
    const {error}=await supabaseClient.rpc('send_prayer',{p_text:e.target.elements.t.value});
    if(error){b.disabled=false;el.querySelector('[role=status]').textContent=error.message}
    else loadPrayer('Your request was sent.');
  };
}

/* ---------- Home ---------- */
const ecAm=s=>{try{const [y,mo,d]=String(s).slice(0,10).split('-').map(Number),e=EthiopianCalendar.gregorianToEthiopian(y,mo,d),n=EthiopianCalendar.ETHIOPIAN_MONTHS[e.month-1];return n.am?`${n.am} ${e.day} ${e.year}`:ec(s)}catch(x){return ec(s)}};
// The same bilingual card is shown on My Portal > Home and inside the Give window.
window.mkcTitheCard=function(t,inGive){
  if(!t||!t.stage||t.stage==='not_linked')return '';
  const n=Number(t.days),en=s=>s?`${esc(s)} (${esc(ec(s))})`:'',am=s=>s?`${esc(ecAm(s))} (${esc(s)})`:'';
  const [textEn,textAm]={
    not_set:['Choose the date you plan to pay your tithe each month, and we will remind you here.','በየወሩ አስራትዎን የሚከፍሉበትን ቀን ይምረጡ፤ እዚህ እናስታውስዎታለን።'],
    waiting:[`Your next tithe date is ${en(t.next_due)}.`,`ቀጣዩ የአስራት ቀንዎ ${am(t.next_due)} ነው።`],
    soon:[`Your tithe is due in ${n} day${n===1?'':'s'}, on ${en(t.due)}.`,`አስራትዎን ለመክፈል ${n} ቀን ቀርቷል፤ ቀኑ ${am(t.due)} ነው።`],
    today:n===0?['Your tithe is due today.','አስራትዎን የሚከፍሉበት ቀን ዛሬ ነው።']:[`Your tithe was due on ${en(t.due)}.`,`አስራትዎን የሚከፍሉበት ቀን ${am(t.due)} ነበር።`],
    late:[`Your tithe date, ${en(t.due)}, has passed. Please pay when you are able.`,`የአስራት ቀንዎ ${am(t.due)} አልፏል፤ እባክዎ ሲችሉ ይክፈሉ።`],
    paid:[`Thank you, your tithe for this month is recorded. Next date: ${en(t.next_due)}.`,`እናመሰግናለን፤ የዚህ ወር አስራትዎ ተመዝግቧል። ቀጣይ ቀን፦ ${am(t.next_due)}።`]}[t.stage];
  const due=['soon','today','late'].includes(t.stage);
  return `<div class="panel iv-panel tithe-card ${esc(t.stage)}"><h3>${due?'🔔 ':''}Tithe reminder / የአስራት ማስታወሻ</h3><p>${textEn}</p><p lang="am">${textAm}</p>
    ${due&&!inGive?'<button type="button" class="primary" data-mp-tab="give">Pay tithe / አስራት ይክፈሉ</button>':''}
    <form class="tithe-form"><label>${t.stage==='not_set'?'My payment date / የምከፍልበት ቀን':'Change my payment date / ቀኑን ይቀይሩ'}<input type="date" name="date" required min="${ymd(new Date())}" max="${ymd(new Date(Date.now()+62*864e5))}"></label><button class="secondary" type="submit">Save date / አስቀምጥ</button>${t.stage==='not_set'?'':'<button type="button" class="text-btn tithe-off">Stop reminders / ማስታወሻ አቁም</button>'}</form></div>`;
};
// done(message, ok) reports the result and redraws whichever screen holds the card.
window.mkcTitheBind=function(root,done){
  const save=async date=>{const {error}=await supabaseClient.rpc('set_my_tithe_date',{p_date:date});
    done(error?error.message:date?'Your tithe date is saved. / ቀኑ ተቀምጧል።':'Tithe reminders stopped. / ማስታወሻው ቆሟል።',!error)};
  const f=root.querySelector('.tithe-form');if(f)f.onsubmit=e=>{e.preventDefault();save(new FormData(f).get('date'))};
  const off=root.querySelector('.tithe-off');if(off)off.onclick=()=>save(null);
};
window.mkcRefreshMine=async()=>{if(M.loaded)await reload()};
function viewHome(){
  const d=M.data;const next=d.duties[0];
  const card=(l,v,s)=>`<div class="stat-card"><small>${l}</small><b>${v}</b><span>${s||''}</span></div>`;
  const evs=d.events.slice(0,3).map(e=>`<div class="fin-line"><span>${esc(e.event_date)}<br><small>${esc(ec(e.event_date))}</small></span><span style="flex:1"><b>${esc(e.title)}</b><br><small>${esc(e.location||'')}</small></span></div>`).join('')||'<p class="muted">No upcoming events yet.</p>';
  const ann=d.announcements.map(a=>`<article class="cm-card${a.pinned?' pinned':''}"><header><h3>${a.pinned?'📌 ':''}${esc(a.title)}</h3><small>${esc(String(a.created_at).slice(0,10))}</small></header><p class="cm-body">${esc(a.body)}</p></article>`).join('')||'<p class="muted">No announcements right now.</p>';
  return `${mkcTitheCard(M.tithe)}<div class="fin-cards">${card('Next time you serve',next?esc(next.role_name):'—',next?esc(next.duty_date)+' • '+esc(ec(next.duty_date)):'Nothing scheduled')}${card('Upcoming events',d.events.length,'open to everyone')}${card('My groups',d.groups.length+d.departments.length,[...d.departments,...d.groups.map(g=>g.name)].map(esc).join(', ')||'Not assigned yet')}</div>
  <div class="fin-grid2"><div class="panel iv-panel"><h3>Announcements</h3>${ann}</div><div class="panel iv-panel"><h3>Coming up</h3>${evs}<button class="secondary" data-mp-tab="events" style="margin-top:10px">All events</button></div></div>`;
}

/* ---------- Profile ---------- */
function viewProfile(){
  const p=M.data.person,d=M.data;
  const row=(l,v)=>`<tr><th>${l}</th><td>${v||'<span class="muted">—</span>'}</td></tr>`;
  return `<div class="fin-grid2"><div class="panel iv-panel"><h3>My details</h3><table class="fin-mini">${row('Name',esc([p.first_name,p.middle_name,p.last_name].filter(Boolean).join(' ')))}${row('Member number',esc(p.member_no))}${row('Date of birth',p.date_of_birth?esc(p.date_of_birth)+' <small class="muted">('+esc(ec(p.date_of_birth))+')</small>':'')}${row('Gender',esc(p.gender))}${row('Status',esc(cap(p.status)))}${row('Member since',p.membership_date?esc(p.membership_date)+' <small class="muted">('+esc(ec(p.membership_date))+')</small>':'')}${row('Baptised',p.baptism_date?esc(p.baptism_date):'')}${row('Departments',esc(d.departments.join(', ')))}${row('Bible study groups',esc(d.groups.map(g=>g.name+(g.leader?' (leader: '+g.leader+')':'')).join(', ')))}</table><p class="muted">If a detail here is wrong, please tell the church office.</p></div>
  <div class="panel iv-panel"><h3>My contact details</h3><form id="contactForm"><div class="form-grid"><label>Phone<input name="phone" value="${esc(p.phone||'')}" maxlength="30"></label><label>Email<input name="email" type="email" value="${esc(p.email||'')}" maxlength="120"></label><label class="fin-wide">Address<input name="address" value="${esc(p.address||'')}" maxlength="200"></label></div><div class="form-actions"><button class="primary">Save contact details</button></div></form>
  <h3 style="margin-top:22px">Change my password</h3><form id="pwForm"><div class="form-grid"><label>New password<input name="pw" type="password" minlength="8" required autocomplete="new-password"></label><label>Repeat it<input name="pw2" type="password" minlength="8" required autocomplete="new-password"></label></div><div class="form-actions"><button class="secondary">Change password</button></div></form></div></div>`;
}
function bindProfileForms(){
  const cf=$('contactForm');if(cf)cf.onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);const {error}=await supabaseClient.rpc('member_update_contact',{p_phone:f.get('phone'),p_email:f.get('email'),p_address:f.get('address')});if(error){toast(error.message);return}toast('Your contact details are saved.');await reload()};
  const pf=$('pwForm');if(pf)pf.onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);if(f.get('pw')!==f.get('pw2')){toast('The two passwords are not the same.');return}const {error}=await supabaseClient.auth.updateUser({password:f.get('pw')});if(error){toast(error.message);return}e.target.reset();toast('Your password was changed.')};
}

/* ---------- Giving ---------- */
function viewGiving(){
  const yrs=M.data.giving_years||[];
  if(!yrs.length)return '<div class="panel"><p>No gifts have been recorded for you yet. When the church office records your tithes and offerings, your statement appears here.</p></div>';
  const g=M.giving&&M.giving.year===M.year?M.giving.rows:null;
  const total=(g||[]).reduce((t,r)=>t+Number(r.amount),0);
  const rows=(g||[]).map(r=>`<tr><td>${esc(r.income_date)}<br><small>${esc(ec(r.income_date))}</small></td><td>${esc(r.receipt_no)}</td><td>${esc(r.category)}</td><td>${esc(r.fund)}</td><td class="r"><b>${esc(money(r.amount))}</b></td></tr>`).join('');
  return `<div class="filter-panel"><label>Year <select data-mp="year">${yrs.map(y=>`<option${String(y)===M.year?' selected':''}>${y}</option>`).join('')}</select></label><span class="muted">${g?g.length+' gifts • Total <b>'+esc(money(total))+'</b>':'Loading…'}</span><button class="secondary" data-mp="printGiving">Print statement</button></div><div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Receipt</th><th>Category</th><th>Fund</th><th class="r">Amount</th></tr></thead><tbody>${rows||(g?'<tr><td colspan="5">No gifts in this year.</td></tr>':'<tr><td colspan="5">Loading…</td></tr>')}</tbody></table></div></div><p class="muted">Thank you for your faithful giving. Questions about a receipt? Please ask the church treasurer.</p>`;
}
async function loadGiving(){
  const y=M.year;const {data,error}=await supabaseClient.rpc('member_giving',{p_year:Number(y)});
  if(error){toast(error.message);return}
  M.giving={year:y,rows:data||[]};if(M.tab==='giving'&&M.year===y)render();
}
function printGiving(){
  if(!M.giving)return;const p=M.data.person;const rows=M.giving.rows;
  mkcPrint('Giving statement',`<h1 style="margin:0">MKC Amanuel Church</h1><p style="color:#555">Giving statement for <b>${esc([p.first_name,p.last_name].join(' '))}</b> (${esc(p.member_no)}) — year ${esc(M.year)}</p><table style="width:100%;border-collapse:collapse"><tr><th>Date</th><th>Receipt</th><th>Category</th><th>Fund</th><th style="text-align:right">Amount</th></tr>${rows.map(r=>`<tr><td>${esc(r.income_date)}</td><td>${esc(r.receipt_no)}</td><td>${esc(r.category)}</td><td>${esc(r.fund)}</td><td style="text-align:right">${esc(money(r.amount))}</td></tr>`).join('')}<tr><th colspan="4" style="text-align:right">Total</th><th style="text-align:right">${esc(money(rows.reduce((t,r)=>t+Number(r.amount),0)))}</th></tr></table><p style="color:#555;margin-top:24px">Thank you for your faithful giving. Printed ${ymd(new Date())}.</p>`,'th,td{border:1px solid #bbb;padding:6px 8px;text-align:left;font-size:13px}th{background:#f1f1f1}');
}

/* ---------- Events ---------- */
function viewEvents(){
  const list=M.data.events;
  return list.length?`<div class="cm-cards">${list.map(e=>`<article class="cm-card"><header><div><h3>${esc(e.title)}</h3><small>${esc(e.event_date)} <span class="muted">(${esc(ec(e.event_date))})</span>${e.start_time?' • '+esc(String(e.start_time).slice(0,5)):''}${e.location?' • '+esc(e.location):''}</small></div></header>${e.description?`<p class="cm-body">${esc(e.description)}</p>`:''}<footer>${e.registered?`<span class="badge green">You are registered ✓</span><button class="text-btn danger" data-mp="leave" data-id="${e.id}">Cancel my registration</button>`:`<button class="primary" data-mp="join" data-id="${e.id}">I will attend</button>`}</footer></article>`).join('')}</div>`:'<div class="panel"><p>No upcoming events yet.</p></div>';
}
async function setEvent(id,join){const {error}=await supabaseClient.rpc('member_set_event',{p_event:id,p_join:join});if(error){toast(error.message);return}toast(join?'You are registered. See you there!':'Registration cancelled.');await reload()}

/* ---------- Card ---------- */
function viewCard(){
  const p=M.data.person;
  return `<div class="panel iv-panel mp-card-wrap"><div class="mp-card"><div class="mp-card-head">MKC Amanuel Church</div><div class="mp-card-qr" id="mpQr">Preparing…</div><div class="mp-card-name">${esc([p.first_name,p.last_name].join(' '))}</div><div class="mp-card-no">${esc(p.member_no)}</div></div><p class="muted">Show this QR code at the entrance and the welcome team will check you in. Keep your screen bright. Please don't share a picture of it.</p><button class="secondary" data-mp="printCard">Print my card</button></div>`;
}
async function drawCard(){
  if(!M.token){const {data,error}=await supabaseClient.rpc('my_card_token');if(error){$('mpQr').textContent=error.message;return}M.token=data}
  const el=$('mpQr');if(el&&M.tab==='card')el.innerHTML=mkcQr('MKC1:'+M.token,6);
}
function printCard(){
  const p=M.data.person;if(!M.token)return;
  mkcPrint('Member card',`<div class="c"><div class="h">MKC Amanuel Church</div><div class="q">${mkcQr('MKC1:'+M.token,5)}</div><div class="n">${esc([p.first_name,p.last_name].join(' '))}</div><div class="m">${esc(p.member_no)}</div></div>`,'.c{width:85.6mm;height:54mm;border:1px solid #333;border-radius:8px;padding:6mm;box-sizing:border-box;text-align:center}.h{font-weight:700;font-size:13px}.q svg{width:28mm;height:28mm}.n{font-weight:700;margin-top:2mm}.m{color:#555;font-size:12px}@page{margin:10mm}');
}

/* ---------- events ---------- */
function bind(){
  const root=$('mineView');if(!root||root.dataset.bound)return;root.dataset.bound='1';
  root.addEventListener('click',e=>{
    const t=e.target.closest('[data-mp-tab],[data-mp]');if(!t)return;
    if(t.dataset.mpTab){M.tab=t.dataset.mpTab;render();return}
    const a=t.dataset.mp;
    if(a==='retry'){M.error='';M.loaded=false;window.renderMine()}
    else if(a==='join')setEvent(t.dataset.id,true);
    else if(a==='leave')setEvent(t.dataset.id,false);
    else if(a==='printGiving')printGiving();
    else if(a==='printCard')printCard();
  });
  root.addEventListener('change',e=>{if(e.target.dataset.mp==='year'){M.year=e.target.value;render()}});
}

/* ---------- access ---------- */
window.setupMemberAccess=function(){
  Object.assign(M,{data:null,loaded:false,error:'',tab:'home',year:'',giving:null,token:''});
  if($('mineView'))$('mineView').innerHTML='';
  document.querySelectorAll('.member-nav').forEach(x=>x.classList.toggle('hidden',!isMember()));
  bind();
  if(isMember()){
    document.querySelectorAll('.nav-item').forEach(n=>{if(n.dataset.view!=='mine'&&!n.classList.contains('give-nav'))n.classList.add('hidden')});
    ['quickAdd','addPerson','globalSearch','topSearch'].forEach(id=>$(id)?.classList.add('hidden'));
    showView('mine');
  }
};

/* ---------- Users & Permissions: give a member a sign-in ---------- */
window.enhanceCreateUser=function(){
  const form=$('createUserForm');if(!form)return;
  const sel=form.querySelector('select[name="role"]');if(!sel||sel.querySelector('option[value="member"]'))return;
  sel.insertAdjacentHTML('beforeend','<option value="member">Member (self-service sign-in)</option>');
  const dept=form.querySelector('select[name="department_id"]')?.closest('label');
  const box=document.createElement('div');box.className='fin-wide hidden';box.id='cuMember';
  box.innerHTML='<label>Which member is this? Search by name or number<input id="cuSearch" autocomplete="off" placeholder="Type at least 2 letters…"></label><div id="cuResults" class="fin-results"></div><div id="cuChosen" class="fin-chosen hidden"></div><input type="hidden" name="person_id" id="cuPid"><small class="muted">If the member has no email, use a made-up one such as 0911000000@mkc-members.local. They sign in with it and the password you set, and can change the password later.</small>';
  dept.parentNode.insertBefore(box,dept);
  sel.addEventListener('change',()=>{const m=sel.value==='member';box.classList.toggle('hidden',!m);dept.classList.toggle('hidden',m);if(!m)$('cuPid').value=''});
  $('cuSearch').addEventListener('input',e=>{const q=e.target.value.trim().toLowerCase();if(q.length<2){$('cuResults').innerHTML='';return}
    const hits=people.filter(p=>`${p.first} ${p.last} ${p.member_no||''} ${p.phone||''}`.toLowerCase().includes(q)).slice(0,8);
    $('cuResults').innerHTML=hits.map(p=>`<button type="button" class="fin-result" data-pid="${p.id}"><b>${esc(p.first)} ${esc(p.last)}</b> <small>${esc(p.member_no||'')}${p.phone?' • '+esc(p.phone):''}</small></button>`).join('')||'<small class="muted">No member found.</small>'});
  $('cuResults').addEventListener('click',e=>{const b=e.target.closest('.fin-result');if(!b)return;const p=people.find(x=>String(x.id)===b.dataset.pid);$('cuPid').value=p.id;$('cuResults').innerHTML='';$('cuSearch').value='';
    $('cuChosen').classList.remove('hidden');$('cuChosen').innerHTML=`✔ <b>${esc(p.first)} ${esc(p.last)}</b> (${esc(p.member_no||'')})`;
    const nm=form.querySelector('input[name="full_name"]');if(nm)nm.value=`${p.first} ${p.last}`;const em=form.querySelector('input[name="email"]');if(em&&!em.value&&p.email)em.value=p.email});
};
})();
