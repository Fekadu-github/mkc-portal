/* Sign up on the login screen (account waits for approval), and Approve buttons for the Super Admin. */
(function(){
const link=document.getElementById('forgotPassword');
if(link){
  const form=document.getElementById('loginForm'),signIn=form.querySelector('button[type=submit]'),forgot=link.parentElement;
  const title=form.parentElement.querySelector('h1'),intro=title.nextElementSibling,loginMsg=document.getElementById('loginError');
  const row=document.createElement('div');row.style.cssText='display:flex;gap:10px';
  signIn.before(row);
  const open=document.createElement('button');open.type='button';open.className='secondary full';open.textContent='Sign up';
  row.append(signIn,open);
  const box=document.createElement('div');box.className='hidden';
  box.innerHTML=`<label>Full name<input id="suName" autocomplete="name"></label>
    <label>Phone number or email<input id="suUser" autocomplete="username" placeholder="09… or name@example.com"></label>
    <label>New password (8 or more characters)<input id="suPass" type="password" autocomplete="new-password"></label>
    <button type="button" class="primary full" id="suBtn">Create account</button>
    <div id="suMsg" role="status" style="margin:8px 0"></div>
    <button type="button" class="secondary full" id="suBack">Back to sign in</button>`;
  form.after(box);
  const $s=id=>box.querySelector('#'+id),btn=$s('suBtn'),msg=$s('suMsg'),heading=title.textContent,text=intro.textContent;
  function show(signUp){
    box.classList.toggle('hidden',!signUp);form.classList.toggle('hidden',signUp);forgot.classList.toggle('hidden',signUp);
    title.textContent=signUp?'Create your account':heading;
    intro.textContent=signUp?'The church office approves each new account before first sign-in.':text;
    msg.textContent='';
  }
  open.onclick=()=>{loginMsg.textContent='';show(true);$s('suName').focus()};
  $s('suBack').onclick=()=>show(false);
  function done(user,message){
    box.querySelectorAll('input').forEach(i=>i.value='');show(false);
    document.getElementById('username').value=user;loginMsg.textContent=message;
  }
  btn.onclick=async()=>{
    const email=$s('suUser').value.trim(),password=$s('suPass').value,full_name=$s('suName').value.trim();
    if(!email||password.length<8||!full_name){msg.textContent='Fill in all three boxes. The password needs at least 8 characters.';return}
    btn.disabled=true;
    try{
      if(!email.includes('@')){
        const {error}=await supabaseClient.functions.invoke('phone-login',{body:{action:'signup',phone:email,password,full_name}});
        if(error){const body=await error.context?.json?.().catch(()=>null);msg.textContent=body?.error||'Could not create the account. Check the phone number.';return}
        done(email,'Account created. Sign in after the church office approves it.');
      }else{
        const {data,error}=await supabaseClient.auth.signUp({email,password,options:{data:{full_name},emailRedirectTo:location.href.split('#')[0]}});
        if(error){msg.textContent=error.message;return}
        if(data.session)await supabaseClient.auth.signOut();
        done(email,'Account created. Confirm your email if asked, then sign in after the church office approves it.');
      }
    }finally{btn.disabled=false}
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
