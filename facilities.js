/* Assets and facility booking. Needs supabase/schema_v32_facilities.sql */
(function(){
'use strict';
const role=()=>currentUser?.role||'';
const staff=()=>['super_admin','secretary','pastor','department_user','treasurer','elder'].includes(role());
const approver=()=>['super_admin','pastor'].includes(role());
const office=()=>['super_admin','secretary'].includes(role());
const sb=()=>supabaseClient;
const day=s=>{const d=new Date(s);let et='';try{const x=window.EthiopianCalendar;const e=x.gregorianToEthiopian(d.getFullYear(),d.getMonth()+1,d.getDate());et=e.day+' '+x.ETHIOPIAN_MONTHS[e.month-1].en+' '+e.year}catch(e){}
  return d.toLocaleString([], {dateStyle:'medium',timeStyle:'short'})+(et?' ('+et+')':'')};
const view=()=>document.getElementById('facilitiesView');
async function run(q,msg){const {error}=await q;if(error){toast(error.code==='23P01'?'That room is already booked for this time.':error.message);return}toast(msg);render()}
async function render(){
  const v=view();if(!v||!staff())return;
  const [r,b,a,q,reg]=await Promise.all([
    sb().from('rooms').select('*').order('name'),
    sb().from('room_bookings').select('*').gte('ends_at',new Date().toISOString()).order('starts_at'),
    sb().from('assets').select('*').order('name'),
    sb().from('asset_requests').select('*,assets(name)').order('created_at',{ascending:false}).limit(100),
    sb().rpc('is_asset_registrar')]);
  const err=r.error||b.error||a.error||q.error||reg.error;const keeper=reg.data===true;
  if(err){v.innerHTML='<div class="empty">Not set up yet: '+esc(err.message)+'</div>';return}
  const room=id=>r.data.find(x=>x.id===id)?.name||'';
  v.innerHTML=`<div class="panel"><h3>Book a room</h3><form id="bkForm"><div class="form-grid">
    <label>Room<select name="room_id" required>${r.data.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
    <label>Purpose<input name="purpose" required></label>
    <label>From<input type="datetime-local" name="starts_at" required></label>
    <label>To<input type="datetime-local" name="ends_at" required></label></div>
    <div class="form-actions"><button class="primary">Request booking</button></div></form></div>
  <div class="panel table-panel"><h3>Upcoming bookings</h3><div class="table-wrap"><table><tbody>${b.data.map(x=>`<tr><td>${esc(room(x.room_id))}</td><td>${esc(x.purpose)}</td><td>${esc(day(x.starts_at))} – ${esc(day(x.ends_at))}</td><td>${x.status}</td><td>${approver()&&x.status==='pending'?`<button data-id="${x.id}" data-s="approved">Approve</button> <button data-id="${x.id}" data-s="rejected">Reject</button>`:''}${(approver()||x.requested_by===currentAuth.user.id)&&['pending','approved'].includes(x.status)?` <button data-id="${x.id}" data-s="cancelled">Cancel</button>`:''}</td></tr>`).join('')||'<tr><td>No upcoming bookings.</td></tr>'}</tbody></table></div></div>
  <div class="panel table-panel"><h3>Assets and inventory</h3>${keeper?'<button type="button" id="asExport">Export to Excel</button>':''}${keeper?`<form id="asForm"><div class="form-grid"><label>Item<input name="name" required></label><label>Quantity<input type="number" name="quantity" value="1" min="0" required></label><label>Location<input name="location"></label><label>Condition<select name="condition"><option>good</option><option>needs repair</option><option>broken</option></select></label></div><div class="form-actions"><button class="primary">Add item</button></div></form><form id="rmForm"><label>New room<input name="name" required></label><button>Add room</button></form>`:''}
    <div class="table-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Location</th><th>Condition</th><th></th></tr></thead><tbody>${a.data.map(x=>`<tr><td>${esc(x.name)}</td><td>${x.quantity}</td><td>${esc(x.location||'')}</td><td>${esc(x.condition)}</td><td>${keeper?`<button data-del="${x.id}">Remove</button>`:''}</td></tr>`).join('')}</tbody></table></div></div>
  <div class="panel table-panel"><h3>Request an item</h3><form id="arForm"><div class="form-grid">
    <label>Item<select name="asset_id" required><option value="">Choose…</option>${a.data.filter(x=>x.quantity>0&&x.condition!=='broken').map(x=>`<option value="${x.id}">${esc(x.name)} (${x.quantity})</option>`).join('')}</select></label>
    <label>Quantity<input type="number" name="quantity" value="1" min="1" required></label>
    <label>Needed on<input type="date" name="needed_on" required></label>
    <label>Purpose<input name="purpose" required></label></div>
    <div class="form-actions"><button class="primary">Send request</button></div></form>
    <div class="table-wrap"><table><tbody>${q.data.map(x=>`<tr><td>${esc(x.assets?.name||'')} × ${x.quantity}</td><td>${esc(x.purpose)}</td><td>${esc(x.needed_on)}</td><td>${x.status}</td><td>${keeper&&x.status==='pending'?`<button data-rid="${x.id}" data-rs="approved">Approve</button> <button data-rid="${x.id}" data-rs="rejected">Reject</button>`:''}${keeper&&x.status==='approved'?`<button data-rid="${x.id}" data-rs="returned">Returned</button>`:''}${x.requested_by===currentAuth.user.id&&x.status==='pending'?` <button data-rid="${x.id}" data-rs="cancelled">Cancel</button>`:''}</td></tr>`).join('')||'<tr><td>No item requests.</td></tr>'}</tbody></table></div></div>`;
  const submit=(id,table,fix,msg)=>{const f=document.getElementById(id);if(f)f.onsubmit=e=>{e.preventDefault();const o=Object.fromEntries(new FormData(f));try{fix(o)}catch(x){toast('Check the dates');return}run(sb().from(table).insert(o),msg)}};
  submit('bkForm','room_bookings',o=>{o.starts_at=new Date(o.starts_at).toISOString();o.ends_at=new Date(o.ends_at).toISOString()},'Booking requested');
  submit('arForm','asset_requests',()=>{},'Request sent');
  submit('asForm','assets',()=>{},'Item added');
  submit('rmForm','rooms',()=>{},'Room added');
  if(keeper)document.getElementById('asExport').onclick=()=>{
    if(!a.data.length){toast('No assets to export yet');return}
    const cell=x=>{let s=String(x??'');if(/^[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
    const rows=[['Item','Quantity','Location','Condition','Registered'],...a.data.map(x=>[x.name,x.quantity,x.location,x.condition,String(x.created_at||'').slice(0,10)])];
    const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const l=document.createElement('a');l.href=url;l.download='mkc-assets-'+new Date().toLocaleDateString('en-CA')+'.csv';document.body.appendChild(l);l.click();l.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  v.onclick=e=>{const t=e.target.dataset;
    if(t.s)run(sb().from('room_bookings').update({status:t.s}).eq('id',t.id),'Booking '+t.s);
    if(t.rs)run(sb().from('asset_requests').update({status:t.rs}).eq('id',t.rid),'Request '+t.rs);
    if(t.del){if(!t.sure){t.sure='1';e.target.textContent='Click again to remove';return}run(sb().from('assets').delete().eq('id',t.del),'Item removed')}};
}
window.renderFacilities=render;
window.setupFacilitiesAccess=()=>document.querySelector('.facilities-nav')?.classList.toggle('hidden',!staff());
})();
