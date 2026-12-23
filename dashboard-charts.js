/* Dashboard charts: attendance, giving and growth by Ethiopian month */
(function(){
'use strict';
let last=0;
async function all(make){let out=[];for(let i=0;;i+=1000){const {data,error}=await make().range(i,i+999);if(error)return null;out=out.concat(data);if(data.length<1000)return out}}
const et=d=>{const [y,m,day]=String(d).slice(0,10).split('-').map(Number);return EthiopianCalendar.gregorianToEthiopian(y,m,day)};
const key=e=>e.year*100+e.month;
function months(){const e=et(new Date().toLocaleDateString('en-CA'));let y=e.year,m=e.month;const out=[];
  for(let i=0;i<6;i++){out.unshift({k:y*100+m,label:EthiopianCalendar.ETHIOPIAN_MONTHS[m-1].en});if(--m<1){m=13;y--}}return out}
function chart(title,ms,values){const max=Math.max(1,...values);
  return `<div class="panel" style="flex:1 1 280px;min-width:0"><h3>${title}</h3><div style="display:flex;align-items:flex-end;gap:8px;height:180px">${values.map((v,i)=>`<div style="flex:1;min-width:0;text-align:center;font-size:11px;display:flex;flex-direction:column;justify-content:flex-end;height:100%"><b>${Math.round(v).toLocaleString()}</b><div style="height:${v/max*130}px;background:#3b6ea5;border-radius:4px 4px 0 0"></div><span style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${ms[i].label}</span></div>`).join('')}</div></div>`}
window.renderDashCharts=async function(){
  const host=document.getElementById('dashboardView'),role=currentUser?.role;
  if(!host||!role||role==='member'||!window.EthiopianCalendar||Date.now()-last<60000)return;
  last=Date.now();
  const ms=months(),from=new Date(Date.now()-220*864e5).toISOString().slice(0,10);
  const money=['super_admin','pastor','treasurer','elder'].includes(role);
  const [att,inc,ppl]=await Promise.all([
    all(()=>supabaseClient.from('attendance').select('attendance_date,present_count').gte('attendance_date',from).order('id')),
    money?all(()=>supabaseClient.from('finance_income').select('income_date,amount').eq('status','posted').gte('income_date',from).order('id')):null,
    all(()=>supabaseClient.from('people').select('membership_date,created_at').eq('status','member').order('id'))]);
  const sum=(rows,date,val)=>ms.map(m=>rows.filter(r=>key(et(r[date]))===m.k).reduce((t,r)=>t+Number(r[val]),0));
  let box=document.getElementById('dashCharts');
  if(!box){box=document.createElement('div');box.id='dashCharts';box.style.cssText='display:flex;flex-wrap:wrap;gap:16px;margin-top:16px';host.appendChild(box)}
  box.innerHTML=(att?chart('Attendance (total present)',ms,sum(att,'attendance_date','present_count')):'')
    +(money&&inc?chart('Giving (ETB)',ms,sum(inc,'income_date','amount')):'')
    +(money&&!inc?'<div class="panel">Giving could not be loaded.</div>':'')
    +(ppl?chart('Members (growth)',ms,ms.map(m=>ppl.filter(p=>key(et(p.membership_date||p.created_at))<=m.k).length)):'');
};
})();
