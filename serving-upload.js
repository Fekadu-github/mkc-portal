/* Upload a department schedule (CSV), week/month list and Telegram links */
(function(){
const BOT='';  /* put your bot username here, without @ */
let span=7;
async function draw(box){
  const role=currentUser?.role,dept=role==='department_user';
  const day=n=>new Date(Date.now()+n*864e5).toLocaleDateString('en-CA');
  const [d,deps]=await Promise.all([
    supabaseClient.from('duties').select('duty_date,service_name,role_name,person_name,person_id').gte('duty_date',day(0)).lte('duty_date',day(span)).order('duty_date'),
    supabaseClient.from('departments').select('id,name').order('name')]);
  const rows=d.data||[];
  box.innerHTML=`<h3>Schedule upload</h3><p class="muted">CSV columns: date (2027-01-03), service, role, full name</p>
    ${dept?'':`<select id="suDep">${(deps.data||[]).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>`}
    <input type="file" id="suFile" accept=".csv">
    <p><button data-span="7">This week</button> <button data-span="31">This month</button></p>
    <div class="table-wrap"><table><tbody>${rows.map(x=>`<tr><td>${esc(x.duty_date)}</td><td>${esc(x.service_name)}</td><td>${esc(x.role_name)}</td><td>${esc(x.person_name)}</td><td>${BOT&&x.person_id?`<button data-tg="${x.person_id}">Telegram link</button>`:''}</td></tr>`).join('')||'<tr><td>No duties in this period.</td></tr>'}</tbody></table></div>`;
  box.onclick=async e=>{const t=e.target.dataset;
    if(t.span){span=+t.span;draw(box)}
    if(t.tg){await supabaseClient.from('telegram_links').insert({person_id:t.tg});
      const {data,error}=await supabaseClient.from('telegram_links').select('code').eq('person_id',t.tg).single();
      if(error){toast(error.message);return}
      const link=`https://t.me/${BOT}?start=${data.code}`;e.target.outerHTML=`<input readonly value="${link}">`}};
  box.querySelector('#suFile').onchange=async e=>{
    const file=e.target.files[0];if(!file)return;
    const department_id=dept?(await supabaseClient.rpc('current_department_id')).data:box.querySelector('#suDep').value;
    const lines=(await file.text()).replace(/^\ufeff/,'').split(/\r?\n/).filter(x=>x.trim()).map(x=>x.split(/[,;]/).map(c=>c.trim().replace(/^"|"$/g,'')));
    if(!/^\d{4}-/.test(lines[0]?.[0]||''))lines.shift();
    const bad=[],add=lines.map((c,i)=>{const [duty_date,service_name,role_name,person_name]=c;
      if(!/^\d{4}-\d\d-\d\d$/.test(duty_date)||!service_name||!role_name||!person_name){bad.push(i+1);return null}
      const p=people.find(p=>`${p.first||''} ${p.last||''}`.trim().toLowerCase()===person_name.toLowerCase());
      return {duty_date,service_name,role_name,person_name,person_id:p?.id||null,department_id}});
    if(bad.length||!add.length){toast('Check the file. Bad rows: '+(bad.join(', ')||'no data'));return}
    const {error}=await supabaseClient.from('duties').insert(add);
    if(error){toast(error.message);return}
    toast(`${add.length} duties added. ${add.filter(x=>!x.person_id).length} names not matched to People.`);draw(box)};
}
function attach(){const v=document.getElementById('servingView');
  if(!v||v.classList.contains('hidden')||document.getElementById('suBox')||!currentUser)return;
  const box=document.createElement('div');box.id='suBox';box.className='panel';v.appendChild(box);draw(box)}
const v=document.getElementById('servingView');
if(v)new MutationObserver(attach).observe(v,{childList:true,attributes:true});
})();
