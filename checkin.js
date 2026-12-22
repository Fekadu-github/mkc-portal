/* MKC Portal – QR check-in
   Scan member QR cards with the phone camera (or type the member number) to record attendance, and print member cards.
   Needs supabase/schema_v30_members_checkin.sql and the helpers in member.js. */
(function(){
'use strict';
const K={tab:'scan',service:'Sunday Worship',date:'',count:0,recent:[],dept:'',q:'',sel:new Set(),running:false};
const role=()=>currentUser?.role||'';
const isAdm=()=>['super_admin','secretary','pastor'].includes(role());
const canUse=()=>isAdm()||role()==='department_user';
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const fullName=p=>`${p.first||''} ${p.last||''}`.trim();
let stream=null,timer=0,lastCode='',lastAt=0,busy=false;

window.renderCheckin=function(){
  const root=$('checkinView');if(!root)return;
  if(!canUse()){root.innerHTML='<div class="panel"><p>You do not have access to check-in.</p></div>';return}
  if(!K.date)K.date=ymd(new Date());
  render();
};
function render(){
  stopCamera();
  const root=$('checkinView');
  const head=`<div class="section-toolbar"><div><span class="eyebrow">WELCOME TEAM</span><h1>Check-in</h1><p>Scan a member’s QR card to record their attendance, and print cards for your members.</p></div></div>`;
  const nav=`<div class="fin-tabs"><button class="fin-tab${K.tab==='scan'?' active':''}" data-ck-tab="scan">Scan &amp; check in</button><button class="fin-tab${K.tab==='cards'?' active':''}" data-ck-tab="cards">Print member cards</button></div>`;
  root.innerHTML=head+nav+(K.tab==='scan'?viewScan():viewCards());
  if(K.tab==='cards')drawCardList();
}

/* ---------- scan ---------- */
function viewScan(){
  const recent=K.recent.map(r=>`<div class="fin-line"><span>${esc(r.time)}</span><span style="flex:1"><b>${esc(r.name)}</b></span><span class="badge ${r.result==='ok'?'green':''}">${r.result==='ok'?'Checked in':'Already in'}</span></div>`).join('');
  return `<div class="fin-grid2"><div class="panel iv-panel"><h3>1. Which service?</h3><div class="form-grid"><label>Service<input id="ckService" value="${esc(K.service)}"></label><label>Date<input id="ckDate" type="date" value="${esc(K.date)}"></label></div>
  <h3 style="margin-top:16px">2. Scan the card</h3><div class="ck-cam"><video id="ckVideo" playsinline muted></video><canvas id="ckCanvas" class="hidden"></canvas><div class="ck-frame"></div></div><div class="form-actions" style="justify-content:flex-start"><button class="primary" data-ck="start" id="ckStart">Start camera</button><button class="secondary hidden" data-ck="stop" id="ckStop">Stop camera</button></div>
  <h3 style="margin-top:16px">No camera? Type the member number</h3><div class="ck-manual"><input id="ckNo" placeholder="e.g. M-0001" autocomplete="off"><button class="secondary" data-ck="manual">Check in</button></div></div>
  <div class="panel iv-panel"><div id="ckResult" class="ck-result idle">Ready. Start the camera and hold a card in front of it.</div><h3 style="margin-top:16px">Checked in now: <span id="ckCount">${K.count}</span></h3><div id="ckRecent">${recent||'<p class="muted">Nobody yet.</p>'}</div></div></div>`;
}
function showResult(kind,title,sub){
  const el=$('ckResult');if(!el)return;el.className='ck-result '+kind;el.innerHTML=`<div class="ck-big">${kind==='ok'?'✔':kind==='already'?'↺':'✖'}</div><div><b>${esc(title)}</b><br><small>${esc(sub||'')}</small></div>`;
  try{navigator.vibrate&&navigator.vibrate(kind==='ok'?60:[80,60,80])}catch(e){}
  try{const a=new (window.AudioContext||window.webkitAudioContext)();const o=a.createOscillator(),g=a.createGain();o.connect(g);g.connect(a.destination);o.frequency.value=kind==='ok'?880:260;g.gain.value=.08;o.start();setTimeout(()=>{o.stop();a.close()},kind==='ok'?110:260)}catch(e){}
}
function addRecent(name,result){
  const t=new Date().toTimeString().slice(0,5);K.recent.unshift({name,result,time:t});K.recent=K.recent.slice(0,12);if(result==='ok')K.count++;
  const c=$('ckCount');if(c)c.textContent=K.count;const r=$('ckRecent');if(r)r.innerHTML=K.recent.map(x=>`<div class="fin-line"><span>${esc(x.time)}</span><span style="flex:1"><b>${esc(x.name)}</b></span><span class="badge ${x.result==='ok'?'green':''}">${x.result==='ok'?'Checked in':'Already in'}</span></div>`).join('');
}
function params(){K.service=($('ckService')?.value||'').trim();K.date=$('ckDate')?.value||K.date;if(!K.service){showResult('bad','Enter the service name first','');return null}return {p_service:K.service,p_date:K.date}}
async function doCheckin(fn,args){
  if(busy)return;busy=true;
  try{const {data,error}=await supabaseClient.rpc(fn,args);if(error)throw error;
    if(data.result==='ok'){showResult('ok',data.name,`${data.member_no||''}${data.department?' • '+data.department:''} — checked in`);addRecent(data.name,'ok')}
    else if(data.result==='already'){showResult('already',data.name,'Already checked in for this service');addRecent(data.name,'already')}
    else showResult('bad','Card not recognised','Ask the member to show their card again or use their member number.');
  }catch(e){showResult('bad','Could not check in',e.message||'')}
  finally{busy=false}
}
function handleCode(text){
  const now=Date.now();if(text===lastCode&&now-lastAt<5000)return;lastCode=text;lastAt=now;
  if(!text.startsWith('MKC1:')){showResult('bad','This is not a church card','');return}
  const a=params();if(!a)return;doCheckin('checkin_by_token',{p_token:text.slice(5),...a});
}
async function startCamera(){
  if(typeof jsQR==='undefined'){showResult('bad','The scanner did not load','Use the member number box instead.');return}
  if(!navigator.mediaDevices?.getUserMedia){showResult('bad','This browser cannot use the camera','Open the portal in Chrome or Safari, or use the member number box.');return}
  try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})}
  catch(e){showResult('bad','The camera could not start','Allow camera access in your browser settings, then try again.');return}
  const v=$('ckVideo');v.srcObject=stream;await v.play().catch(()=>{});K.running=true;
  $('ckStart').classList.add('hidden');$('ckStop').classList.remove('hidden');showResult('idle','Scanning…','Hold a card in front of the camera.');
  const tick=()=>{if(!K.running)return;const v=$('ckVideo');
    if(v&&v.readyState===v.HAVE_ENOUGH_DATA&&v.videoWidth){const c=$('ckCanvas'),s=Math.min(1,640/v.videoWidth);c.width=Math.round(v.videoWidth*s);c.height=Math.round(v.videoHeight*s);
      const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(v,0,0,c.width,c.height);const img=ctx.getImageData(0,0,c.width,c.height);
      const res=jsQR(img.data,img.width,img.height,{inversionAttempts:'dontInvert'});if(res&&res.data)handleCode(res.data)}
    timer=setTimeout(tick,130)};
  tick();
}
function stopCamera(){
  K.running=false;clearTimeout(timer);
  if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}
  const v=$('ckVideo');if(v)v.srcObject=null;
  $('ckStart')?.classList.remove('hidden');$('ckStop')?.classList.add('hidden');
}
function manual(){const no=($('ckNo').value||'').trim();if(!no){showResult('bad','Type a member number','');return}const a=params();if(!a)return;doCheckin('checkin_by_member_no',{p_no:no,...a}).then(()=>{$('ckNo').value='';$('ckNo').focus()})}

/* ---------- member cards ---------- */
function cardPeople(){
  const q=K.q.trim().toLowerCase();
  return people.filter(allowed).filter(p=>(!K.dept||(p.department_ids||[p.department_id]).map(String).includes(K.dept))&&(!q||`${fullName(p)} ${p.member_no||''}`.toLowerCase().includes(q))).sort((a,b)=>fullName(a).localeCompare(fullName(b)));
}
function viewCards(){
  const deps=isAdm()?departments.filter(d=>d.active!==false):departments.filter(d=>String(d.id)===String(currentUser.department_id));
  return `<div class="filter-panel">${isAdm()?`<label>Department <select id="ckDept"><option value="">All</option>${deps.map(d=>`<option value="${d.id}"${K.dept===String(d.id)?' selected':''}>${esc(d.name)}</option>`).join('')}</select></label>`:''}<input id="ckSearch" placeholder="Search name or member number…" value="${esc(K.q)}"><label class="cm-check"><input type="checkbox" id="ckAll"> Tick all shown</label><span id="ckSelCount" class="muted"></span><button class="primary" data-ck="printCards">Print cards</button></div><div class="panel"><div id="ckCardList" class="roster-list"></div></div><p class="muted">Each card has a private QR code for one member. Print on card stock or normal paper and cut. Up to 400 cards at once.</p>`;
}
function drawCardList(){
  const list=cardPeople().slice(0,300);
  $('ckCardList').innerHTML=list.length?list.map(p=>`<label class="roster-row"><input type="checkbox" data-id="${esc(p.id)}" ${K.sel.has(String(p.id))?'checked':''}><span><b>${esc(fullName(p))}</b><small>${esc(p.member_no||'')}${p.dept?' • '+esc(p.dept):''}</small></span></label>`).join(''):'<div class="empty">No members found.</div>';
  const c=$('ckSelCount');if(c)c.textContent=`${K.sel.size} selected`+(cardPeople().length>300?' • showing first 300, use search':'');
}
async function printCards(){
  const ids=[...K.sel];if(!ids.length){toast('Tick the members whose cards you want to print.');return}
  if(ids.length>400){toast('Choose 400 members or fewer at a time.');return}
  const {data,error}=await supabaseClient.rpc('staff_card_tokens',{p_ids:ids});if(error){toast(error.message);return}
  if(!data?.length){toast('No cards could be made for the selected members.');return}
  const cards=data.map(r=>`<div class="c"><div class="h">MKC Amanuel Church</div><div class="q">${mkcQr('MKC1:'+r.token,5)}</div><div class="n">${esc(r.first_name)} ${esc(r.last_name)}</div><div class="m">${esc(r.member_no)}${r.department?' • '+esc(r.department):''}</div></div>`).join('');
  mkcPrint('Member cards',`<div class="g">${cards}</div>`,'.g{display:flex;flex-wrap:wrap;gap:4mm}.c{width:85.6mm;height:54mm;border:1px solid #333;border-radius:8px;padding:4mm;box-sizing:border-box;text-align:center;page-break-inside:avoid}.h{font-weight:700;font-size:12px}.q svg{width:27mm;height:27mm}.n{font-weight:700;font-size:14px;margin-top:1mm}.m{color:#555;font-size:11px}@page{margin:8mm}');
}

/* ---------- events ---------- */
function bind(){
  const root=$('checkinView');if(!root||root.dataset.bound)return;root.dataset.bound='1';
  root.addEventListener('click',e=>{
    const t=e.target.closest('[data-ck-tab],[data-ck]');if(!t)return;
    if(t.dataset.ckTab){K.tab=t.dataset.ckTab;render();return}
    const a=t.dataset.ck;
    if(a==='start')startCamera();else if(a==='stop'){stopCamera();showResult('idle','Camera stopped','')}
    else if(a==='manual')manual();else if(a==='printCards')printCards();
  });
  root.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='ckNo'){e.preventDefault();manual()}});
  root.addEventListener('change',e=>{
    if(e.target.id==='ckDept'){K.dept=e.target.value;drawCardList()}
    else if(e.target.id==='ckAll'){cardPeople().slice(0,300).forEach(p=>e.target.checked?K.sel.add(String(p.id)):K.sel.delete(String(p.id)));drawCardList()}
    else if(e.target.dataset.id){e.target.checked?K.sel.add(e.target.dataset.id):K.sel.delete(e.target.dataset.id);drawCardList()}
  });
  root.addEventListener('input',e=>{if(e.target.id==='ckSearch'){K.q=e.target.value;drawCardList()}});
  document.addEventListener('click',e=>{const n=e.target.closest('.nav-item');if(n&&n.dataset.view!=='checkin')stopCamera()});
  window.addEventListener('pagehide',stopCamera);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCamera()});
}
window.setupCheckinAccess=function(){
  Object.assign(K,{tab:'scan',count:0,recent:[],dept:'',q:'',sel:new Set(),date:''});stopCamera();
  if($('checkinView'))$('checkinView').innerHTML='';
  document.querySelectorAll('.checkin-nav').forEach(x=>x.classList.toggle('hidden',!canUse()));
  bind();
};
})();
