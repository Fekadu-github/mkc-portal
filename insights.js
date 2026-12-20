/* MKC Portal – Insights
   Charts and numbers built from data the portal already holds (people, attendance). No extra database setup. */
(function(){
'use strict';
const I={weeks:'12'};
const COLORS=['#083b5c','#2e9e57','#d6a528','#d6563f','#4a9fd8','#8a63c9','#7a8c99'];
const role=()=>currentUser?.role||'';
const canUse=()=>['super_admin','secretary','pastor','department_user'].includes(role());
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const deptName=id=>departments.find(d=>String(d.id)===String(id))?.name||'Other';
const visible=()=>people.filter(allowed);
const fmt=n=>Number(n||0).toLocaleString('en-US');
const cap=v=>String(v).replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

/* ---------- data builders ---------- */
function weekStart(s){const d=new Date(String(s).slice(0,10)+'T00:00:00');d.setDate(d.getDate()-d.getDay());return ymd(d)}
function weeklyAttendance(n){
  const totals={};attendance.forEach(a=>{if(!a.attendance_date)return;const k=weekStart(a.attendance_date);totals[k]=(totals[k]||0)+Number(a.present_count||0)});
  const out=[];const now=new Date();now.setDate(now.getDate()-now.getDay());
  for(let i=n-1;i>=0;i--){const d=new Date(now);d.setDate(d.getDate()-7*i);const k=ymd(d);out.push({key:k,label:k.slice(5),v:totals[k]||0})}
  return out;
}
function monthlyJoins(n){
  const counts={};visible().forEach(p=>{const m=String(p.membership||p.membership_date||'').slice(0,7);if(m)counts[m]=(counts[m]||0)+1});
  const out=[];const now=new Date();
  for(let i=n-1;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1);const k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');out.push({key:k,label:MONTHS[d.getMonth()],v:counts[k]||0})}
  return out;
}
function tally(list,keyFn){const m={};list.forEach(x=>{const k=keyFn(x);m[k]=(m[k]||0)+1});return Object.entries(m).sort((a,b)=>b[1]-a[1])}

/* ---------- chart helpers (plain SVG, no libraries) ---------- */
function niceMax(v){if(v<=5)return 5;const p=Math.pow(10,Math.floor(Math.log10(v)));const f=v/p;return (f<=1?1:f<=2?2:f<=5?5:10)*p}
function lineChart(items,color){
  const W=640,H=230,L=40,R=14,T=14,B=30;const max=niceMax(Math.max(1,...items.map(i=>i.v)));
  const x=i=>L+(items.length===1?0:i*(W-L-R)/(items.length-1)),y=v=>T+(H-T-B)*(1-v/max);
  const pts=items.map((it,i)=>`${x(i).toFixed(1)},${y(it.v).toFixed(1)}`).join(' ');
  const grid=[0,.25,.5,.75,1].map(f=>{const v=Math.round(max*f);return `<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(8,59,92,.12)"/><text x="${L-6}" y="${y(v)+4}" text-anchor="end" font-size="11" fill="#5d6c76">${v}</text>`}).join('');
  const step=Math.ceil(items.length/8);
  const labels=items.map((it,i)=>i%step===0||i===items.length-1?`<text x="${x(i)}" y="${H-10}" text-anchor="middle" font-size="11" fill="#5d6c76">${esc(it.label)}</text>`:'').join('');
  const dots=items.map((it,i)=>`<circle cx="${x(i)}" cy="${y(it.v)}" r="4" fill="${color}"><title>${esc(it.key)}: ${it.v}</title></circle>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="iv-svg" role="img">${grid}<polygon points="${L},${y(0)} ${pts} ${x(items.length-1)},${y(0)}" fill="${color}" opacity=".12"/><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>${dots}${labels}</svg>`;
}
function barChart(items,color){
  const W=640,H=230,L=40,R=14,T=14,B=30;const max=niceMax(Math.max(1,...items.map(i=>i.v)));
  const bw=(W-L-R)/items.length,y=v=>T+(H-T-B)*(1-v/max);
  const grid=[0,.5,1].map(f=>{const v=Math.round(max*f);return `<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(8,59,92,.12)"/><text x="${L-6}" y="${y(v)+4}" text-anchor="end" font-size="11" fill="#5d6c76">${v}</text>`}).join('');
  const bars=items.map((it,i)=>`<rect x="${L+i*bw+bw*.18}" y="${y(it.v)}" width="${bw*.64}" height="${Math.max(0,y(0)-y(it.v))}" rx="5" fill="${color}"><title>${esc(it.key)}: ${it.v}</title></rect><text x="${L+i*bw+bw/2}" y="${H-10}" text-anchor="middle" font-size="11" fill="#5d6c76">${esc(it.label)}</text>${it.v?`<text x="${L+i*bw+bw/2}" y="${y(it.v)-5}" text-anchor="middle" font-size="11" fill="#102a3a" font-weight="700">${it.v}</text>`:''}`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="iv-svg" role="img">${grid}${bars}</svg>`;
}
function donut(rows){
  const total=rows.reduce((t,r)=>t+r[1],0);if(!total)return '<p class="muted">No data yet.</p>';
  const R=70,C=2*Math.PI*R;let off=0;
  const segs=rows.map((r,i)=>{const len=r[1]/total*C;const s=`<circle r="${R}" cx="100" cy="100" fill="none" stroke="${COLORS[i%COLORS.length]}" stroke-width="30" stroke-dasharray="${len} ${C-len}" stroke-dashoffset="${-off}" transform="rotate(-90 100 100)"><title>${esc(r[0])}: ${r[1]}</title></circle>`;off+=len;return s}).join('');
  const legend=rows.map((r,i)=>`<div class="iv-leg"><i style="background:${COLORS[i%COLORS.length]}"></i><span>${esc(r[0])}</span><b>${r[1]}</b><small>${Math.round(r[1]/total*100)}%</small></div>`).join('');
  return `<div class="iv-donut"><svg viewBox="0 0 200 200" role="img">${segs}<text x="100" y="98" text-anchor="middle" font-size="26" font-weight="800" fill="#102a3a">${fmt(total)}</text><text x="100" y="118" text-anchor="middle" font-size="12" fill="#5d6c76">people</text></svg><div>${legend}</div></div>`;
}
function hbars(rows,color){
  const max=Math.max(1,...rows.map(r=>r[1]));
  return rows.length?rows.map(r=>`<div class="fin-line"><span>${esc(r[0])}</span><div class="fin-meter"><i style="width:${Math.round(r[1]/max*100)}%;background:${color}"></i></div><b>${fmt(r[1])}</b></div>`).join(''):'<p class="muted">No data yet.</p>';
}

/* ---------- view ---------- */
window.renderInsights=function(){
  const root=$('insightsView');if(!root)return;
  if(!canUse()){root.innerHTML='<div class="panel"><p>You do not have access to Insights.</p></div>';return}
  const ppl=visible();const wk=weeklyAttendance(Number(I.weeks));const last4=weeklyAttendance(4);
  const avg4=Math.round(last4.reduce((t,x)=>t+x.v,0)/4);const best=wk.reduce((b,x)=>x.v>b.v?x:b,{v:0,key:''});
  const joins=monthlyJoins(12);const thisMonth=joins[joins.length-1].v;const joined12=joins.reduce((t,x)=>t+x.v,0);
  const ages=tally(ppl,p=>ageGroup(ageOf(p.dob)));
  const genders=tally(ppl,p=>cap(p.gender||'Not set'));
  const statuses=tally(ppl,p=>cap(p.status||'Member'));
  const deptCount={};ppl.forEach(p=>{const ids=(p.department_ids||[p.department_id]).filter(Boolean);ids.forEach(id=>{const n=deptName(id);deptCount[n]=(deptCount[n]||0)+1})});
  const depts=Object.entries(deptCount).sort((a,b)=>b[1]-a[1]).slice(0,10);
  const since=ymd(new Date(Date.now()-30*864e5));const attDept={};attendance.filter(a=>a.attendance_date>=since).forEach(a=>{const n=deptName(a.department_id);attDept[n]=(attDept[n]||0)+Number(a.present_count||0)});
  const attDeptRows=Object.entries(attDept).sort((a,b)=>b[1]-a[1]).slice(0,10);
  const hasAtt=attendance.length>0;
  const card=(l,v,s)=>`<div class="stat-card"><small>${l}</small><b>${v}</b><span>${s||''}</span></div>`;
  const noAtt='<p class="muted">No attendance recorded yet. Use Attendance → Take Attendance to start building this chart.</p>';
  root.innerHTML=`<div class="section-toolbar"><div><span class="eyebrow">OVERVIEW</span><h1>Insights</h1><p>How your church is growing and who is attending — drawn from the records you already keep.</p></div><div class="toolbar-actions"><button class="secondary" data-ia="export">Export to Excel</button></div></div>
  <div class="fin-cards">${card('People',fmt(ppl.length),'in your records')}${card('Joined this month',thisMonth,joined12+' in the last 12 months')}${card('Avg weekly attendance',fmt(avg4),'last 4 weeks')}${card('Best recent week',fmt(best.v),best.key?('week of '+best.key):'—')}${card('Departments',Object.keys(deptCount).length,'with members')}</div>
  <div class="panel iv-panel"><div class="iv-head"><h3>Attendance by week</h3><label>Show <select data-iv="weeks"><option value="8"${I.weeks==='8'?' selected':''}>8 weeks</option><option value="12"${I.weeks==='12'?' selected':''}>12 weeks</option><option value="26"${I.weeks==='26'?' selected':''}>26 weeks</option><option value="52"${I.weeks==='52'?' selected':''}>1 year</option></select></label></div>${hasAtt?lineChart(wk,COLORS[0]):noAtt}</div>
  <div class="fin-grid2"><div class="panel iv-panel"><h3>New members each month</h3>${ppl.some(p=>p.membership||p.membership_date)?barChart(joins,COLORS[1]):'<p class="muted">Add membership dates to member records to see growth here.</p>'}</div>
  <div class="panel iv-panel"><h3>Age groups</h3>${donut(ages)}</div></div>
  <div class="fin-grid2"><div class="panel iv-panel"><h3>Members by status</h3>${hbars(statuses,COLORS[4])}<h3 style="margin-top:18px">Gender</h3>${hbars(genders,COLORS[5])}</div>
  <div class="panel iv-panel"><h3>Largest departments</h3>${hbars(depts,COLORS[0])}<h3 style="margin-top:18px">Attendance by department (last 30 days)</h3>${attDeptRows.length?hbars(attDeptRows,COLORS[1]):'<p class="muted">No recent attendance.</p>'}</div></div>`;
};

/* ---------- events ---------- */
function exportExcel(){
  if(typeof XLSX==='undefined'){toast('Excel library did not load. Check your internet connection.');return}
  const wb=XLSX.utils.book_new();const ppl=visible();
  const add=(n,rows)=>XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows.length?rows:[{'':'No data'}]),n);
  add('Weekly attendance',weeklyAttendance(Number(I.weeks)).map(x=>({'Week starting':x.key,Attendance:x.v})));
  add('New members',monthlyJoins(12).map(x=>({Month:x.key,'New members':x.v})));
  add('Age groups',tally(ppl,p=>ageGroup(ageOf(p.dob))).map(r=>({Group:r[0],People:r[1]})));
  add('Status',tally(ppl,p=>cap(p.status||'Member')).map(r=>({Status:r[0],People:r[1]})));
  XLSX.writeFile(wb,`MKC_insights_${ymd(new Date())}.xlsx`);
}
function bind(){
  const root=$('insightsView');if(!root||root.dataset.bound)return;root.dataset.bound='1';
  root.addEventListener('change',e=>{if(e.target.dataset.iv==='weeks'){I.weeks=e.target.value;window.renderInsights()}});
  root.addEventListener('click',e=>{if(e.target.closest('[data-ia="export"]'))exportExcel()});
}
window.setupInsightsAccess=function(){
  document.querySelectorAll('.insights-nav').forEach(x=>x.classList.toggle('hidden',!canUse()));
  bind();
};
})();
