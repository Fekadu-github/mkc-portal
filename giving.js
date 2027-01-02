/* Giving: report a transfer; Treasurer/Super Admin confirms. Needs schema_v41 and v42. */
(function(){
'use strict';
// Put the church's real accounts here before publishing.
const ACCOUNTS=['Bank account: (add here)','telebirr: (add here)'];
const AMHARIC={'Tithe':'አስራት','Offering':'መባ','Love Gift':'የፍቅር ስጦታ','Building & Construction':'ሕንፃና ግንባታ','Special Offering':'ልዩ መባ','Donation':'እርዳታ','Pledge Payment':'የቃል ኪዳን ክፍያ','Other Income':'ሌላ ገቢ'};
const both=x=>AMHARIC[x]?`${x} / ${AMHARIC[x]}`:x;
const nav=document.querySelector('.nav-item[data-view="mine"]');
if(!nav)return;
const btn=document.createElement('button');
btn.type='button';btn.className='nav-item give-nav';btn.innerHTML='<svg class="ic" aria-hidden="true"><use href="#i-gift"/></svg> <span>Give</span>';
nav.after(btn);
const dlg=document.createElement('dialog');
dlg.style.cssText='width:min(94vw,520px);border:0;border-radius:14px;padding:18px';
document.body.appendChild(dlg);
const staff=()=>['super_admin','treasurer'].includes(currentUser?.role);
async function draw(msg){
  const me=(await supabaseClient.auth.getUser()).data.user?.id;
  const {data,error}=await supabaseClient.from('finance_gift_reports').select('*').order('created_at',{ascending:false}).limit(200);
  const rows=(data||[]).filter(g=>g.user_id===me||(staff()&&g.status==='pending'));
  const types=(await supabaseClient.from('finance_categories').select('name').eq('kind','income').eq('active',true).order('name')).data?.map(c=>c.name)||[];
  const today=new Date().toLocaleDateString('en-CA');
  const tithe=(await supabaseClient.rpc('my_tithe')).data;
  const card=window.mkcTitheCard?mkcTitheCard(tithe,true):'';
  dlg.innerHTML=`<h3>Give / ስጦታ</h3>${card}<p>${ACCOUNTS.map(esc).join('<br>')}</p>
  <p>Pay first, then enter the transaction number.</p>
  <form id="gf" style="display:grid;gap:8px">
  <fieldset style="border:0;padding:0;margin:0"><legend>What are you paying? / የሚከፍሉት</legend>${types.map(x=>`<label style="display:block;padding:4px 0"><input type="radio" name="t" value="${esc(x)}" required style="width:auto" ${x==='Tithe'&&['soon','today','late'].includes(tithe?.stage)?'checked':''}> ${esc(both(x))}</label>`).join('')}</fieldset>
  <input name="a" type="number" min="1" step="0.01" placeholder="Amount (ETB)" required>
  <select name="m"><option value="telebirr">telebirr</option><option value="cbe_birr">CBE Birr</option><option value="bank">Bank transfer</option></select>
  <input name="r" placeholder="Transaction number" minlength="6" required>
  <input name="d" type="date" value="${today}" max="${today}" required>
  <label>Payment screenshot (optional, max 5 MB)<input name="p" type="file" accept="image/jpeg,image/png,image/webp"></label>
  <button class="primary">Send</button></form>
  <p role="status">${esc(msg||error?.message||'')}</p>
  ${rows.map(g=>`<div style="border-top:1px solid #8885;padding:8px 0">${esc(both(g.gift_type))} · ETB ${Number(g.amount).toLocaleString()} · ${esc(g.method)} ${esc(g.reference)}<br>${esc(g.giver_name||'')} · ${esc(g.paid_on)} · <b>${esc(g.status)}</b> ${esc(g.reason||'')}
  ${g.proof_path?`<br><button type="button" class="text-btn" data-proof="${esc(g.proof_path)}">View screenshot</button>`:''}
  ${staff()&&g.status==='pending'?`<br><button type="button" class="secondary" data-ok="${esc(g.id)}">Confirm</button> <button type="button" class="text-btn" data-no="${esc(g.id)}">Reject</button>`:''}</div>`).join('')}
  <button type="button" class="text-btn" data-x>Close</button>`;
  if(window.mkcTitheBind)mkcTitheBind(dlg,async(m,ok)=>{await draw(m);if(ok)window.mkcRefreshMine?.()});
}
btn.onclick=async()=>{await draw();dlg.showModal()};
dlg.addEventListener('submit',async e=>{
  if(e.target.id!=='gf')return;
  e.preventDefault();const f=e.target.elements,b=e.target.querySelector('button');b.disabled=true;
  const fail=m=>{b.disabled=false;dlg.querySelector('[role=status]').textContent=m};
  const file=f.p.files[0];let path=null;
  if(file){
    if(file.size>5242880)return fail('The screenshot is larger than 5 MB.');
    const me=(await supabaseClient.auth.getUser()).data.user.id;
    path=me+'/'+crypto.randomUUID()+'.'+file.type.split('/')[1];
    const up=await supabaseClient.storage.from('gift-proofs').upload(path,file,{contentType:file.type});
    if(up.error)return fail(up.error.message);
  }
  const {error}=await supabaseClient.rpc('submit_gift',{p_proof:path,p_type:f.t.value,p_amount:+f.a.value,p_method:f.m.value,p_reference:f.r.value,p_date:f.d.value});
  if(error)fail(error.message);
  else{await draw('Thank you. The Treasurer will confirm it. / እናመሰግናለን።');window.mkcRefreshMine?.()}
});
dlg.addEventListener('click',async e=>{
  const t=e.target;
  if(t.hasAttribute('data-x'))return dlg.close();
  if(t.dataset.proof){
    const w=window.open('','_blank');
    const {data,error}=await supabaseClient.storage.from('gift-proofs').createSignedUrl(t.dataset.proof,120);
    if(error){w?.close();alert(error.message)}else if(w)w.location=data.signedUrl;
    return;
  }
  const ok=t.dataset.ok,id=ok||t.dataset.no;if(!id)return;
  let reason=null;
  if(ok){if(!confirm('Have you checked this payment on the statement?'))return}
  else{reason=prompt('Why is it rejected?');if(!reason)return}
  const {data,error}=await supabaseClient.rpc('decide_gift',{p_id:id,p_ok:!!ok,p_reason:reason});
  draw(error?error.message:ok?'Recorded. Receipt '+data:'Rejected.');
});
// The Give tab in My Portal opens the same window as the menu button.
document.addEventListener('click',e=>{if(e.target.closest('[data-mp-tab="give"]')){e.stopImmediatePropagation();btn.click()}},true);
})();
