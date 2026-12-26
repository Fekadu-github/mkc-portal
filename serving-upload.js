/* Upload a department schedule (CSV), week/month list and Telegram links */
(function(){
const BOT=window.MKC_SUPABASE_CONFIG?.telegramBot||'';  /* set in supabase-config.js */
let span=7;
async function draw(box){
  const role=currentUser?.role,dept=role==='department_user';
  const day=n=>new Date(Date.now()+n*864e5).toLocaleDateString('en-CA');
  const [d,deps]=await Promise.all([
    supabaseClient.from('duties').select('duty_date,service_name,role_name,person_name').gte('duty_date',day(0)).lte('duty_date',day(span)).order('duty_date'),
    supabaseClient.from('departments').select('id,name').order('name')]);
  const rows=d.data||[];
  box.innerHTML=`<h3>Schedule upload</h3><p class="muted">CSV columns: date (2027-01-03), service, role, full name</p>
    ${dept?'':`<select id="suDep">${(deps.data||[]).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>`}
    <input type="file" id="suFile" accept=".csv">
    ${BOT?`<div style="max-width:220px"><p><b>Telegram reminders:</b> scan, press Start, share your phone.<br><a href="https://t.me/${BOT}" target="_blank" rel="noopener">t.me/${BOT}</a></p><div id="suQr" style="background:#fff;padding:8px"></div></div>`:''}
    <p><button data-span="7">This week</button> <button data-span="31">This month</button></p>
    <div class="table-wrap"><table><tbody>${rows.map(x=>`<tr><td>${esc(x.duty_date)}</td><td>${esc(x.service_name)}</td><td>${esc(x.role_name)}</td><td>${esc(x.person_name)}</td></tr>`).join('')||'<tr><td>No duties in this period.</td></tr>'}</tbody></table></div>`;
  box.onclick=async e=>{const t=e.target.dataset;
    if(t.span){span=+t.span;draw(box)}};
  if(BOT&&window.qrcode){const q=qrcode(0,'M');q.addData('https://t.me/'+BOT);q.make();box.querySelector('#suQr').innerHTML=q.createSvgTag({scalable:true})}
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
