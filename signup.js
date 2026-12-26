/* Sign up on the login screen (account waits for approval), and Approve buttons for the Super Admin. */
(function(){
const link=document.getElementById('forgotPassword'),err=document.getElementById('loginError');
if(link){
  const box=document.createElement('div');
  box.innerHTML=`<label class="hidden">Full name<input id="suName" autocomplete="name"></label>
    <button type="button" class="secondary full" id="suBtn">Create account</button>`;
  link.parentElement.after(box);
  const label=box.querySelector('label'),name=box.querySelector('input'),btn=box.querySelector('button');
  btn.onclick=async()=>{
    if(label.classList.contains('hidden')){label.classList.remove('hidden');err.textContent='Enter your email or phone number, a password (8 or more characters) and your full name, then press Create account.';name.focus();return}
    const email=document.getElementById('username').value.trim(),password=document.getElementById('password').value,full_name=name.value.trim();
    if(!email||password.length<8||!full_name){err.textContent='Enter your full name, email or phone number, and a password of at least 8 characters.';return}
    btn.disabled=true;
    if(!email.includes('@')){
      const {error}=await supabaseClient.functions.invoke('phone-login',{body:{action:'signup',phone:email,password,full_name}});
      btn.disabled=false;
      const body=await error?.context?.json?.().catch(()=>null);
      err.textContent=error?(body?.error||'Could not create the account. Check the phone number.'):'Request received. Wait for the church office to approve your account.';
      return;
    }
    const {data,error}=await supabaseClient.auth.signUp({email,password,options:{data:{full_name},emailRedirectTo:location.href.split('#')[0]}});
    btn.disabled=false;
    if(error){err.textContent=error.message;return}
    if(data.session)await supabaseClient.auth.signOut();
    err.textContent='Request received. Check your email if asked to confirm, then wait for the church office to approve your account.';
  };
}
const table=document.getElementById('usersTable');if(!table)return;
function buttons(){
  if(currentUser?.role!=='super_admin')return;
  [...table.rows].forEach((row,i)=>{const p=profiles[i];
    if(!p||p.active||row.querySelector('[data-approve]'))return;
    const b=document.createElement('button');b.type='button';b.dataset.approve=p.id;b.textContent='Approve';b.onclick=()=>approve(p);
    row.cells[row.cells.length-1].appendChild(b)});
}
function approve(p){
  const taken=new Set(profiles.map(x=>String(x.person_id)));
  openModal('Approve account',`<form id="apForm"><p><b>${esc(p.full_name)}</b></p>
    <label>Link to member record<select name="person" required><option value="">Choose…</option>${people.filter(x=>!taken.has(String(x.id))).map(x=>`<option value="${x.id}">${esc(x.first)} ${esc(x.last)} — ${esc(x.member_no)}</option>`).join('')}</select></label>
    <div class="form-actions"><button type="submit" class="primary">Approve as member</button></div></form>`);
  document.getElementById('apForm').onsubmit=async e=>{e.preventDefault();
    const {error}=await supabaseClient.from('profiles').update({active:true,role:'member',person_id:e.target.person.value,department_id:null}).eq('id',p.id);
    if(error){toast(error.message);return}
    Object.assign(p,{active:true,role:'member',person_id:e.target.person.value});closeModal();renderUsers();toast('Account approved.')};
}
new MutationObserver(buttons).observe(table,{childList:true});
})();
