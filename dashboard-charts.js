/* Dashboard charts: attendance, giving and growth by Ethiopian month */
(function(){
'use strict';
let last=0;
async function all(make){let out=[];for(let i=0;;i+=1000){const {data,error}=await make().range(i,i+999);if(error)return null;out=out.concat(data);if(data.length<1000)return out}}
const et=d=>{const [y,m,day]=String(d).slice(0,10).split('-').map(Number);return EthiopianCalendar.gregorianToEthiopian(y,m,day)};
const key=e=>e.year*100+e.month;
function months(){const e=et(new Date().toLocaleDateString('en-CA'));let y=e.year,m=e.month;const out=[];
  for(let i=0;i<6;i++){out.unshift({k:y*100+m,label:EthiopianCalendar.ETHIOPIAN_MONTHS[m-1].en});if(--m<1){m=13;y--}}return out}
const card=(title,body)=>`<div class="panel" style="flex:1 1 300px;min-width:0"><h3>${title}</h3>${body}</div>`;
const COLORS=['#2563eb','#16a34a','#f59e0b','#dc2626','#7c3aed','#0891b2','#db2777','#65a30d'];
const heat=(v,max)=>v<=max/3?'#dc2626':v<=max*2/3?'#eab308':'#16a34a';
function chart(title,ms,values){const max=Math.max(1,...values);
  const spark=`<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="#22d3ee" stroke-width="2" vector-effect="non-scaling-stroke" points="${values.map((v,i)=>i*100/Math.max(1,values.length-1)+','+(28-v/max*26)).join(' ')}"/></svg>`;
  const d=values.at(-1)-values.at(-2),trend=d>0?'▲':d<0?'▼':'●';
  return card(title+' '+trend,spark+`<div style="display:flex;align-items:flex-end;gap:8px;height:180px">${values.map((v,i)=>`<div style="flex:1;min-width:0;text-align:center;font-size:11px;display:flex;flex-direction:column;justify-content:flex-end;height:100%"><b>${Math.round(v).toLocaleString()}</b><div style="height:${v/max*130}px;background:${heat(v,max)};border-radius:6px 6px 0 0"></div><span style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${ms[i].label}</span></div>`).join('')}</div>`)}
function bars(title,items){const max=Math.max(1,...items.map(x=>x[1]));
  return card(title,items.map(([n,v])=>`<div style="margin:8px 0;font-size:13px"><div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(n)}</span><b>${v}</b></div><div style="height:10px;width:${v/max*100}%;background:${heat(v,max)};border-radius:6px"></div></div>`).join('')||'<p>0</p>')}
function rates(title,items){return card(title,items.map(([n,p,t])=>{const r=t?Math.round(p/t*100):0,c=!t?'#94a3b8':r<50?'#dc2626':r<=80?'#eab308':'#16a34a';
  return `<div style="margin:8px 0;font-size:13px"><div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(n)}</span><b style="color:${c}">${t?r+'%':'0% (no records)'}</b></div><div style="height:10px;background:#94a3b833;border-radius:6px"><div style="height:10px;width:${r}%;background:${c};border-radius:6px"></div></div></div>`}).join('')||'<p>0</p>')}
function pie(title,items,colors=COLORS){const total=items.reduce((t,x)=>t+x[1],0);let at=0;
  const stops=items.map(([,v],i)=>{const a=at;at+=total?v/total*100:0;return `${colors[i%8]} ${a}% ${at}%`}).join(',');
  return card(title,`<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div style="width:130px;height:130px;border-radius:50%;background:${total?`conic-gradient(${stops})`:'#cbd5e1'}"></div><div style="font-size:13px">${items.map(([n,v],i)=>`<div><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${colors[i%8]}"></span> ${esc(n)}: <b>${v}</b> (${total?Math.round(v/total*100):0}%)</div>`).join('')||'0'}</div></div>`)}
window.renderDashCharts=async function(){
  const host=document.getElementById('dashboardView'),role=currentUser?.role;
  if(!host||!role||role==='member'||!window.EthiopianCalendar||Date.now()-last<60000)return;
  last=Date.now();
  const ms=months(),from=new Date(Date.now()-220*864e5).toISOString().slice(0,10);
  const money=['super_admin','pastor','treasurer','elder'].includes(role);
  const [att,inc,ppl,groups,gm,pd,rec]=await Promise.all([
    all(()=>supabaseClient.from('attendance').select('attendance_date,present_count').gte('attendance_date',from).order('id')),
    money?all(()=>supabaseClient.from('finance_income').select('income_date,amount').eq('status','posted').gte('income_date',from).order('id')):null,
    all(()=>supabaseClient.from('people').select('*').eq('status','member').order('id')),
    all(()=>supabaseClient.from('small_groups').select('id,name').order('id')),
    all(()=>supabaseClient.from('small_group_members').select('small_group_id,person_id').order('small_group_id').order('person_id')),
    all(()=>supabaseClient.from('person_departments').select('person_id,departments(name)').order('person_id')),
    all(()=>supabaseClient.from('small_group_attendance_records').select('present,small_group_attendance_sessions(small_group_id)').order('session_id').order('person_id'))]);
  const rate=(label,rows)=>[label,rows.filter(r=>r.present).length,rows.length];
  const members=ppl||[],ids=new Set(members.map(p=>p.id)),mine=(gm||[]).filter(x=>ids.has(x.person_id));
  const inGroup=new Set(mine.map(x=>x.person_id)).size;
  const age=p=>{const b=p.date_of_birth||p.birth_date||p.dob;return b?Math.floor((Date.now()-new Date(b))/31557600000):null};
  const ages=[['Children 0–12',0,12],['Youth 13–30',13,30],['Adults 31–59',31,59],['Seniors 60+',60,200]].map(([n,a,z])=>[n,members.filter(p=>age(p)!==null&&age(p)>=a&&age(p)<=z).length]);
  ages.push(['No birth date',members.filter(p=>age(p)===null).length]);
  const depts={};(pd||[]).filter(x=>ids.has(x.person_id)).forEach(x=>{const n=x.departments?.name;if(n)depts[n]=(depts[n]||0)+1});
  const sum=(rows,date,val)=>ms.map(m=>rows.filter(r=>key(et(r[date]))===m.k).reduce((t,r)=>t+Number(r[val]),0));
  let box=document.getElementById('dashCharts');
  if(!box){box=document.createElement('div');box.id='dashCharts';box.style.cssText='display:flex;flex-wrap:wrap;gap:16px;margin-top:16px';host.appendChild(box)}
  box.innerHTML=(att?chart('Attendance (total present)',ms,sum(att,'attendance_date','present_count')):'')
    +(money&&inc?chart('Giving (ETB)',ms,sum(inc,'income_date','amount')):'')
    +(money&&!inc?'<div class="panel">Giving could not be loaded.</div>':'')
    +(ppl?chart('Members (growth)',ms,ms.map(m=>ppl.filter(p=>key(et(p.membership_date||p.created_at))<=m.k).length)):'')
    +(ppl&&gm?pie('Members in Bible study',[['In a group',inGroup],['Not in a group',members.length-inGroup]],['#16a34a','#dc2626']):'')
    +(groups&&gm?bars('Bible study group sizes',groups.map(g=>[g.name,mine.filter(x=>x.small_group_id===g.id).length])):'')
    +(rec&&groups?rates('Bible study attendance',[rate('All groups',rec),...groups.map(g=>rate(g.name,rec.filter(r=>r.small_group_attendance_sessions?.small_group_id===g.id)))]):'')
    +(ppl?pie('Age groups',ages):'')
    +(pd&&ppl?bars('Members by department',Object.entries(depts).sort((a,b)=>b[1]-a[1])):'');
};
})();
