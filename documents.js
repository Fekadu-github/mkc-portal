/* Document library. Needs supabase/schema_v33_documents.sql */
(function(){
'use strict';
const role=()=>currentUser?.role||'';
const staff=()=>['super_admin','secretary','pastor','department_user','treasurer','elder'].includes(role());
const office=()=>['super_admin','secretary'].includes(role());
const sb=()=>supabaseClient;
const CATS=['Minutes','Policy','Form','Other'];
async function render(){
  const v=document.getElementById('documentsView');if(!v||!staff())return;
  const main=role()==='pastor'&&(await sb().rpc('is_main_pastor')).data===true;
  const dept=role()==='department_user';
  const choices=office()?[['leaders','Office and pastors only'],['staff','All staff']]:dept?[['department','Department report (to main pastor)']]:main?[['summary','Overall report (pastors, admins, elders)']]:[];
  const mine=d=>office()?['leaders','staff'].includes(d.audience):dept?d.audience==='department':main&&d.audience==='summary';
  const LABEL={leaders:'Office and pastors',staff:'All staff',department:'Department report',summary:'Overall report'};
  const {data,error}=await sb().from('documents').select('*,departments(name)').order('created_at',{ascending:false});
  if(error){v.innerHTML='<div class="empty">Not set up yet: '+esc(error.message)+'</div>';return}
  v.innerHTML=`${choices.length?`<div class="panel"><h3>Upload a document</h3><form id="docForm"><div class="form-grid">
    <label>Title<input name="title" required></label>
    <label>Category<select name="category">${(office()?CATS:['Report']).map(c=>`<option>${c}</option>`).join('')}</select></label>
    <label>Who can see it<select name="audience">${choices.map(c=>`<option value="${c[0]}">${c[1]}</option>`).join('')}</select></label>
    <label>File (up to 20 MB)<input type="file" name="file" required></label></div>
    <div class="form-actions"><button class="primary">Upload</button></div></form></div>`:''}
  <div class="panel table-panel"><input id="docQ" placeholder="Search by title or category"><div class="table-wrap"><table><tbody>${data.map(d=>`<tr><td>${esc(d.title)}</td><td>${esc(d.category)}</td><td>${LABEL[d.audience]}${d.audience==='department'?': '+esc(d.departments?.name||''):''}</td><td>${new Date(d.created_at).toLocaleDateString()}</td><td><button data-open="${d.id}">Open</button>${mine(d)?` <button data-del="${d.id}">Delete</button>`:''}</td></tr>`).join('')||'<tr><td>No documents yet.</td></tr>'}</tbody></table></div></div>`;
  document.getElementById('docQ').oninput=e=>{const q=e.target.value.toLowerCase();v.querySelectorAll('tbody tr').forEach(r=>r.hidden=!r.textContent.toLowerCase().includes(q))};
  const f=document.getElementById('docForm');
  if(f)f.onsubmit=async e=>{e.preventDefault();const fd=new FormData(f),file=fd.get('file'),btn=f.querySelector('button');
    if(file.size>20971520){toast('The file is larger than 20 MB');return}
    btn.disabled=true;
    const path=crypto.randomUUID()+'-'+file.name.replace(/[^a-zA-Z0-9.\-_]/g,'_');
    let r=await sb().storage.from('documents').upload(path,file);
    if(!r.error){r=await sb().from('documents').insert({title:fd.get('title'),category:fd.get('category'),audience:fd.get('audience'),path});
      if(r.error)await sb().storage.from('documents').remove([path])}
    btn.disabled=false;
    if(r.error){toast(r.error.message);return}
    toast('Document uploaded');render()};
  v.onclick=async e=>{const t=e.target,d=data.find(x=>x.id===(t.dataset.open||t.dataset.del));if(!d)return;
    if(t.dataset.open){const w=window.open('','_blank');const r=await sb().storage.from('documents').createSignedUrl(d.path,60);
      if(r.error){w?.close();toast(r.error.message)}else if(w)w.location=r.data.signedUrl;else toast('Allow pop-ups to open documents');return}
    if(!t.dataset.sure){t.dataset.sure=1;t.textContent='Click again to delete';return}
    let r=await sb().storage.from('documents').remove([d.path]);
    if(!r.error)r=await sb().from('documents').delete().eq('id',d.id);
    if(r.error)toast(r.error.message);else{toast('Deleted');render()}};
}
window.renderDocuments=render;
window.setupDocumentsAccess=()=>document.querySelector('.documents-nav')?.classList.toggle('hidden',!staff());
})();
