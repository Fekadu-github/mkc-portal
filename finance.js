/* MKC Portal – Finance department
   Income & receipts, pledges, expense requests with elder approval, budgets, reports.
   Needs supabase/schema_v26a_finance_roles.sql and schema_v26_finance.sql to be run first. */
(function(){
'use strict';
const F={funds:[],cats:[],income:[],pledges:[],reqs:[],budgets:[],loaded:false,loading:false,error:'',tab:'',range:'month',from:'',to:'',reqFilter:'all',incSearch:'',budgetPeriod:'',stmtPerson:'',stmtYear:String(new Date().getFullYear())};
const role=()=>currentUser?.role||'';
const canManage=()=>['super_admin','treasurer'].includes(role());
const canApprove=()=>['super_admin','elder','pastor'].includes(role());
const canRead=()=>['super_admin','treasurer','elder','pastor'].includes(role());
const isDept=()=>role()==='department_user';
const hasFinance=()=>canRead()||isDept();
const myId=()=>currentAuth?.user?.id;
const money=n=>'ETB '+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=()=>ymd(new Date());
const dateOf=ts=>ts?ymd(new Date(ts)):'';
function ec(s){try{if(!s||!window.EthiopianCalendar)return '';const [y,m,d]=String(s).slice(0,10).split('-').map(Number);const e=EthiopianCalendar.gregorianToEthiopian(y,m,d);return `${e.day} ${EthiopianCalendar.ETHIOPIAN_MONTHS[e.month-1].en} ${e.year}`}catch(e){return ''}}
const dateCell=s=>s?`${esc(String(s).slice(0,10))}<br><small>${esc(ec(s))}</small>`:'';
const methodLabel=m=>({cash:'Cash',bank:'Bank transfer',telebirr:'Telebirr',cbe_birr:'CBE Birr',cheque:'Cheque',other:'Other'}[m]||m||'');
const catName=id=>F.cats.find(c=>c.id===id)?.name||'—';
const fundName=id=>F.funds.find(f=>f.id===id)?.name||'—';
const deptName=id=>id?(departments.find(d=>String(d.id)===String(id))?.name||'Department'):'Whole church';
const statusBadge=s=>({pending:'<span class="badge">Pending</span>',approved:'<span class="badge green">Approved</span>',rejected:'<span class="badge red">Rejected</span>',paid:'<span class="badge green">Paid</span>',cancelled:'<span class="badge">Cancelled</span>',posted:'<span class="badge green">Posted</span>',void:'<span class="badge red">Void</span>',active:'<span class="badge green">Active</span>',fulfilled:'<span class="badge green">Fulfilled</span>'}[s]||esc(s));
const sum=(a,f)=>a.reduce((t,x)=>t+Number(f(x)||0),0);

/* ---------- period ---------- */
function ecYearRange(offset=0){const t=new Date();const e=EthiopianCalendar.gregorianToEthiopian(t.getFullYear(),t.getMonth()+1,t.getDate());const y=e.year+offset;const a=EthiopianCalendar.ethiopianToGregorian(y,1,1);const b=EthiopianCalendar.ethiopianToGregorian(y,13,EthiopianCalendar.daysInEthiopianMonth(y,13));const iso=g=>EthiopianCalendar.toIsoDateString(g.year,g.month,g.day);return [iso(a),iso(b)]}
function range(){const n=new Date(),y=n.getFullYear(),m=n.getMonth();switch(F.range){
  case 'month':return [ymd(new Date(y,m,1)),ymd(new Date(y,m+1,0))];
  case 'lastmonth':return [ymd(new Date(y,m-1,1)),ymd(new Date(y,m,0))];
  case 'year':return [y+'-01-01',y+'-12-31'];
  case 'ecyear':return ecYearRange();
  case 'custom':return [F.from||'',F.to||''];
  default:return ['',''];}}
const inRange=d=>{const [a,b]=range();return !!d&&(!a||d>=a)&&(!b||d<=b)};
function rangeBar(){return `<div class="filter-panel fin-range"><label>Period <select data-fin="range"><option value="month"${F.range==='month'?' selected':''}>This month</option><option value="lastmonth"${F.range==='lastmonth'?' selected':''}>Last month</option><option value="year"${F.range==='year'?' selected':''}>This year (Jan–Dec)</option><option value="ecyear"${F.range==='ecyear'?' selected':''}>This Ethiopian year</option><option value="all"${F.range==='all'?' selected':''}>All time</option><option value="custom"${F.range==='custom'?' selected':''}>Custom dates</option></select></label>${F.range==='custom'?`<label>From <input type="date" data-fin="from" value="${esc(F.from)}"></label><label>To <input type="date" data-fin="to" value="${esc(F.to)}"></label>`:''}<span class="muted">${esc(range()[0]||'start')} → ${esc(range()[1]||'today')}</span></div>`}
const rangeLabel=()=>{const [a,b]=range();return (a||'the beginning')+' to '+(b||'today')};

/* ---------- data ---------- */
async function loadFinance(){
  F.loading=true;F.error='';
  try{
    const sel=(t,o,asc)=>supabaseClient.from(t).select('*').order(o,{ascending:!!asc});
    const r=await Promise.all([sel('finance_funds','name',true),sel('finance_categories','name',true),sel('finance_income','income_date'),sel('finance_pledges','created_at'),sel('finance_expense_requests','created_at'),sel('finance_budgets','period_start')]);
    const bad=r.find(x=>x.error);if(bad)throw bad.error;
    [F.funds,F.cats,F.income,F.pledges,F.reqs,F.budgets]=r.map(x=>x.data||[]);
    F.loaded=true;
  }catch(e){F.error=/finance_|relation|schema cache/i.test(e.message||'')?'The Finance tables are not set up yet. Run schema_v26a_finance_roles.sql and then schema_v26_finance.sql in the Supabase SQL editor.':(e.message||'Could not load finance data.')}
  F.loading=false;
}
async function reload(){await loadFinance();render()}

/* ---------- main render ---------- */
function tabsForRole(){if(canRead()){const t=[['overview','Overview'],['income','Income'],['pledges','Pledges'],['expenses','Expenses'],['budgets','Budgets'],['reports','Reports']];if(canManage())t.push(['setup','Setup']);return t}return [['expenses','Expense Requests'],['budgets','My Budget']]}
window.renderFinance=async function(){
  const root=$('financeView');if(!root)return;
  if(!hasFinance()){root.innerHTML='<div class="panel"><p>You do not have access to the Finance department.</p></div>';return}
  const tabs=tabsForRole();if(!tabs.some(t=>t[0]===F.tab))F.tab=tabs[0][0];
  if(!F.loaded&&!F.error){root.innerHTML='<div class="panel"><p>Loading finance data…</p></div>';await loadFinance();render();return}
  render();
  if(F.loaded)loadFinance().then(()=>{if(!$('modal')||$('modal').classList.contains('hidden'))render()});
};
function render(){
  const root=$('financeView');if(!root)return;
  const tabs=tabsForRole();
  const head=`<div class="section-toolbar"><div><span class="eyebrow">FINANCE DEPARTMENT</span><h1>Finance</h1><p>${canRead()?'Income, pledges, spending approvals, budgets and reports.':'Request money for your department and follow its budget.'}</p></div><div class="toolbar-actions" id="finActions"></div></div>`;
  if(F.error){root.innerHTML=head+`<div class="panel fin-error"><p>${esc(F.error)}</p><button class="secondary" data-fa="retry">Try again</button></div>`;return}
  const nav=`<div class="fin-tabs">${tabs.map(t=>`<button class="fin-tab${F.tab===t[0]?' active':''}" data-fin-tab="${t[0]}">${t[1]}${t[0]==='expenses'&&canApprove()&&pendingForMe().length?` <b class="fin-dot">${pendingForMe().length}</b>`:''}</button>`).join('')}</div>`;
  const body={overview:viewOverview,income:viewIncome,pledges:viewPledges,expenses:viewExpenses,budgets:viewBudgets,reports:viewReports,setup:viewSetup}[F.tab]();
  root.innerHTML=head+nav+body;
  const acts={income:canManage()?'<button class="primary" data-fa="newIncome">＋ Record Income</button>':'',pledges:canManage()?'<button class="primary" data-fa="newPledge">＋ New Pledge</button>':'',expenses:(canManage()||isDept())?'<button class="primary" data-fa="newRequest">＋ New Expense Request</button>':'',budgets:canManage()?'<button class="primary" data-fa="newBudget">＋ Set Budget</button>':''};
  $('finActions').innerHTML=acts[F.tab]||'';
}
const pendingForMe=()=>F.reqs.filter(r=>r.status==='pending'&&r.requested_by!==myId());

/* ---------- Overview ---------- */
function monthKey(d){return d.slice(0,7)}
function viewOverview(){
  const inc=F.income.filter(i=>i.status==='posted'&&inRange(i.income_date));
  const paid=F.reqs.filter(r=>r.status==='paid'&&inRange(dateOf(r.paid_at)));
  const tin=sum(inc,i=>i.amount),tex=sum(paid,r=>r.paid_amount);
  const pend=F.reqs.filter(r=>r.status==='pending'),appr=F.reqs.filter(r=>r.status==='approved');
  const outstanding=sum(F.pledges.filter(p=>p.status==='active'),p=>Math.max(0,p.amount-pledgePaid(p)));
  const card=(l,v,s,c)=>`<div class="stat-card ${c||''}"><small>${l}</small><b>${v}</b><span>${s||''}</span></div>`;
  // last 6 months bars
  const months=[];const n=new Date();for(let k=5;k>=0;k--){const d=new Date(n.getFullYear(),n.getMonth()-k,1);months.push(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'))}
  const mi=months.map(m=>sum(F.income.filter(i=>i.status==='posted'&&monthKey(i.income_date)===m),i=>i.amount));
  const me=months.map(m=>sum(F.reqs.filter(r=>r.status==='paid'&&monthKey(dateOf(r.paid_at))===m),r=>r.paid_amount));
  const max=Math.max(1,...mi,...me);
  const bars=months.map((m,i)=>`<div class="fin-bar-col"><div class="fin-bars"><i class="in" style="height:${Math.round(mi[i]/max*100)}%" title="Income ${esc(money(mi[i]))}"></i><i class="ex" style="height:${Math.round(me[i]/max*100)}%" title="Spent ${esc(money(me[i]))}"></i></div><small>${m.slice(5)}/${m.slice(2,4)}</small></div>`).join('');
  const byCat=(list,key,val)=>{const m={};list.forEach(x=>{const k=key(x);m[k]=(m[k]||0)+Number(val(x)||0)});return Object.entries(m).sort((a,b)=>b[1]-a[1])};
  const bl=(rows,total,cls)=>rows.length?rows.map(([k,v])=>`<div class="fin-line"><span>${esc(k)}</span><div class="fin-meter"><i class="${cls}" style="width:${total?Math.round(v/total*100):0}%"></i></div><b>${esc(money(v))}</b></div>`).join(''):'<p class="muted">Nothing in this period.</p>';
  const callout=canApprove()&&pendingForMe().length?`<div class="fin-callout">📝 <b>${pendingForMe().length}</b> spending request${pendingForMe().length===1?'':'s'} waiting for your decision. <button class="secondary" data-fin-tab="expenses" data-fin-filter="pending">Review now</button></div>`:(canManage()&&appr.length?`<div class="fin-callout">💳 <b>${appr.length}</b> approved request${appr.length===1?'':'s'} ready to be paid (${esc(money(sum(appr,r=>r.amount)))}). <button class="secondary" data-fin-tab="expenses" data-fin-filter="approved">Open</button></div>`:'');
  return rangeBar()+callout+`<div class="fin-cards">${card('Income',esc(money(tin)),inc.length+' receipts','good')}${card('Spent (paid)',esc(money(tex)),paid.length+' payments','bad')}${card('Net',esc(money(tin-tex)),tin-tex>=0?'Surplus':'Deficit',tin-tex>=0?'good':'bad')}${card('Awaiting approval',pend.length,esc(money(sum(pend,r=>r.amount))))}${card('Approved, unpaid',appr.length,esc(money(sum(appr,r=>r.amount))))}${card('Pledges outstanding',esc(money(outstanding)),'active pledges')}</div>
  <div class="fin-grid2"><div class="panel"><h3>Last 6 months</h3><div class="fin-legend"><span><i class="in"></i> Income</span><span><i class="ex"></i> Spent</span></div><div class="fin-chart">${bars}</div></div>
  <div class="panel"><h3>Income by category</h3>${bl(byCat(inc,i=>catName(i.category_id),i=>i.amount),tin,'in')}<h3 style="margin-top:18px">Spending by category</h3>${bl(byCat(paid,r=>catName(r.category_id),r=>r.paid_amount),tex,'ex')}</div></div>`;
}

/* ---------- Income ---------- */
function viewIncome(){
  const q=F.incSearch.trim().toLowerCase();
  const list=F.income.filter(i=>inRange(i.income_date)).filter(i=>!q||`${i.receipt_no} ${i.giver_name||''} ${catName(i.category_id)} ${fundName(i.fund_id)} ${methodLabel(i.method)} ${i.reference||''}`.toLowerCase().includes(q));
  const total=sum(list.filter(i=>i.status==='posted'),i=>i.amount);
  const rows=list.map(i=>`<tr class="${i.status==='void'?'fin-void':''}"><td><b>${esc(i.receipt_no)}</b></td><td>${dateCell(i.income_date)}</td><td>${esc(i.giver_name||'Anonymous / visitor')}</td><td>${esc(catName(i.category_id))}</td><td>${esc(fundName(i.fund_id))}</td><td>${esc(methodLabel(i.method))}${i.reference?`<br><small>${esc(i.reference)}</small>`:''}</td><td class="r"><b>${esc(money(i.amount))}</b></td><td>${statusBadge(i.status)}${i.status==='void'&&i.void_reason?`<br><small>${esc(i.void_reason)}</small>`:''}</td><td class="fin-actions"><button class="text-btn" data-fa="receipt" data-id="${i.id}">Receipt</button>${canManage()&&i.status==='posted'?`<button class="text-btn danger" data-fa="voidIncome" data-id="${i.id}">Void</button>`:''}</td></tr>`).join('');
  return rangeBar()+`<div class="filter-panel"><input data-fin="incSearch" value="${esc(F.incSearch)}" placeholder="Search receipt, giver, category, fund…"><button class="secondary" data-fa="exportIncome">Export Excel</button><span class="muted">${list.length} records • Total posted <b>${esc(money(total))}</b></span></div><div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Receipt</th><th>Date</th><th>Given by</th><th>Category</th><th>Fund</th><th>Method</th><th class="r">Amount</th><th>Status</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="9">No income recorded in this period.</td></tr>'}</tbody></table></div></div>`;
}
let pickedPerson=null,lookupTimer=null;
function personPicker(){return `<label class="fin-wide">Member (search by name, phone or ID)<input id="fpSearch" autocomplete="off" placeholder="Type at least 2 letters…"></label><div id="fpResults" class="fin-results"></div><div id="fpChosen" class="fin-chosen hidden"></div>`}
function bindPicker(onPick){
  pickedPerson=null;const s=$('fpSearch');if(!s)return;
  s.addEventListener('input',()=>{clearTimeout(lookupTimer);const v=s.value.trim();if(v.length<2){$('fpResults').innerHTML='';return}
    lookupTimer=setTimeout(async()=>{const {data,error}=await supabaseClient.rpc('finance_member_lookup',{q:v});if(error){$('fpResults').innerHTML=`<small class="muted">${esc(error.message)}</small>`;return}
      $('fpResults').innerHTML=(data||[]).map(p=>`<button type="button" class="fin-result" data-pid="${p.id}" data-name="${esc(p.first_name+' '+p.last_name)}"><b>${esc(p.first_name)} ${esc(p.last_name)}</b> <small>${esc(p.member_no)}${p.phone?' • '+esc(p.phone):''}</small></button>`).join('')||'<small class="muted">No member found. You can type a name below for a visitor.</small>'},280)});
  $('fpResults').addEventListener('click',e=>{const b=e.target.closest('.fin-result');if(!b)return;pickedPerson={id:b.dataset.pid,name:b.dataset.name};$('fpResults').innerHTML='';s.value='';
    $('fpChosen').classList.remove('hidden');$('fpChosen').innerHTML=`✔ <b>${esc(pickedPerson.name)}</b> <button type="button" class="text-btn" id="fpClear">change</button>`;
    $('fpClear').onclick=()=>{pickedPerson=null;$('fpChosen').classList.add('hidden');if(onPick)onPick(null)};if(onPick)onPick(pickedPerson)});
}
const opts=(list,sel)=>list.filter(x=>x.active!==false||x.id===sel).map(x=>`<option value="${x.id}"${x.id===sel?' selected':''}>${esc(x.name)}</option>`).join('');
function newIncome(){
  const inc=F.cats.filter(c=>c.kind==='income');
  openModal('Record Income',`<form id="incForm"><div class="form-grid"><label>Date<input type="date" name="income_date" required value="${today()}"></label><label>Amount (ETB)<input type="number" name="amount" min="0.01" step="0.01" required inputmode="decimal"></label><label>Category<select name="category_id" required>${opts(inc)}</select></label><label>Fund<select name="fund_id" required>${opts(F.funds)}</select></label><label>Payment method<select name="method" id="incMethod"><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="telebirr">Telebirr</option><option value="cbe_birr">CBE Birr</option><option value="cheque">Cheque</option><option value="other">Other</option></select></label><label id="incRefWrap" class="hidden">Reference / slip number<input name="reference"></label></div>${personPicker()}<div class="form-grid"><label class="fin-wide">Or type a name (visitor). Leave empty for anonymous.<input name="giver_name" id="incGiver" placeholder="Visitor name (optional)"></label><label id="incPledgeWrap" class="fin-wide hidden">Counts toward pledge<select name="pledge_id" id="incPledge"><option value="">— none —</option></select></label><label class="fin-wide">Note<input name="note" placeholder="Optional"></label></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Save & Create Receipt</button></div></form>`);
  $('incMethod').onchange=e=>$('incRefWrap').classList.toggle('hidden',e.target.value==='cash');
  bindPicker(p=>{const w=$('incPledgeWrap');const ps=p?F.pledges.filter(x=>x.status==='active'&&x.person_id===p.id):[];w.classList.toggle('hidden',!ps.length);$('incPledge').innerHTML='<option value="">— none —</option>'+ps.map(x=>`<option value="${x.id}">${esc(fundName(x.fund_id))} • pledged ${esc(money(x.amount))}, balance ${esc(money(Math.max(0,x.amount-pledgePaid(x))))}</option>`).join('')});
  $('incForm').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('.primary');btn.disabled=true;try{
    const fd=Object.fromEntries(new FormData(e.target));const amount=Number(fd.amount);if(!(amount>0))throw new Error('Enter an amount greater than zero.');
    const row={income_date:fd.income_date,category_id:fd.category_id,fund_id:fd.fund_id,amount,method:fd.method,reference:fd.reference||null,note:fd.note||null,person_id:pickedPerson?.id||null,giver_name:pickedPerson?pickedPerson.name:(fd.giver_name||'').trim()||null,pledge_id:fd.pledge_id||null};
    const {data,error}=await supabaseClient.from('finance_income').insert(row).select().single();if(error)throw error;
    await loadFinance();render();showReceipt(data,true);
  }catch(err){toast(err.message);btn.disabled=false}};
}
function receiptHtml(i){return `<div class="box"><h1>MKC Amanuel Church</h1><p class="muted">Official Receipt${i.status==='void'?' — <b>VOID</b>':''}</p><table><tr><th>Receipt No.</th><td>${esc(i.receipt_no)}</td><th>Date</th><td>${esc(i.income_date)} <span class="muted">(${esc(ec(i.income_date))})</span></td></tr><tr><th>Received from</th><td colspan="3">${esc(i.giver_name||'Anonymous / visitor')}</td></tr><tr><th>Amount</th><td colspan="3"><b style="font-size:18px">${esc(money(i.amount))}</b></td></tr><tr><th>Category</th><td>${esc(catName(i.category_id))}</td><th>Fund</th><td>${esc(fundName(i.fund_id))}</td></tr><tr><th>Payment method</th><td>${esc(methodLabel(i.method))}${i.reference?' • '+esc(i.reference):''}</td><th>Received by</th><td>${esc(i.recorded_by_name||'')}</td></tr></table><p style="margin-top:36px">Signature: ____________________________</p><p class="muted">Thank you for your faithful giving.</p></div>`}
function showReceipt(i,fresh){
  openModal('Receipt '+i.receipt_no,`<div class="fin-receipt">${receiptHtml(i)}</div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Close</button>${fresh&&canManage()?'<button type="button" class="secondary" data-fa="newIncome">Record another</button>':''}<button type="button" class="primary" data-fa="printReceipt" data-id="${i.id}">Print receipt</button></div>`);
}
function printDoc(title,body){
  const f=document.createElement('iframe');f.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0';document.body.appendChild(f);
  const d=f.contentWindow.document;d.open();d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:Arial,Helvetica,sans-serif;color:#111;padding:24px}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px}.muted{color:#555}table{width:100%;border-collapse:collapse;margin-top:10px}th,td{border:1px solid #bbb;padding:6px 8px;text-align:left;font-size:13px}th{background:#f1f1f1}.r{text-align:right}.box{border:2px solid #111;padding:18px;border-radius:8px}</style></head><body>${body}</body></html>`);d.close();
  setTimeout(()=>{f.contentWindow.focus();f.contentWindow.print();setTimeout(()=>f.remove(),3000)},300);
}
function voidIncome(id){
  const i=F.income.find(x=>x.id===id);if(!i)return;
  openModal('Void receipt '+i.receipt_no,`<form id="voidForm"><p>This cancels <b>${esc(money(i.amount))}</b> from <b>${esc(i.giver_name||'Anonymous')}</b>. The record stays in the books marked VOID. If the amount was wrong, enter the income again afterwards.</p><label>Reason (required)<input name="reason" required minlength="3"></label><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Void receipt</button></div></form>`);
  $('voidForm').onsubmit=async e=>{e.preventDefault();try{const reason=new FormData(e.target).get('reason').trim();const {error}=await supabaseClient.from('finance_income').update({status:'void',void_reason:reason}).eq('id',id);if(error)throw error;closeModal();await reload();toast('Receipt voided.')}catch(err){toast(err.message)}};
}

/* ---------- Pledges ---------- */
const pledgePaid=p=>sum(F.income.filter(i=>i.pledge_id===p.id&&i.status==='posted'),i=>i.amount);
function viewPledges(){
  const rows=F.pledges.map(p=>{const paid=pledgePaid(p),pct=Math.min(100,Math.round(paid/p.amount*100));return `<tr><td><b>${esc(p.giver_name)}</b></td><td>${esc(fundName(p.fund_id))}</td><td class="r">${esc(money(p.amount))}</td><td class="r">${esc(money(paid))}</td><td class="r">${esc(money(Math.max(0,p.amount-paid)))}</td><td style="min-width:120px"><div class="fin-meter"><i class="${pct>=100?'in':'mid'}" style="width:${pct}%"></i></div><small>${pct}%</small></td><td>${esc(p.start_date)}${p.end_date?'<br><small>to '+esc(p.end_date)+'</small>':''}</td><td>${statusBadge(p.status)}</td><td class="fin-actions">${canManage()&&p.status==='active'?`<button class="text-btn" data-fa="pledgeDone" data-id="${p.id}">Mark fulfilled</button><button class="text-btn danger" data-fa="pledgeCancel" data-id="${p.id}">Cancel</button>`:''}</td></tr>`}).join('');
  const act=F.pledges.filter(p=>p.status==='active');
  return `<div class="filter-panel"><span class="muted">${act.length} active pledges • Pledged <b>${esc(money(sum(act,p=>p.amount)))}</b> • Received <b>${esc(money(sum(act,pledgePaid)))}</b></span></div><div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Member</th><th>Fund</th><th class="r">Pledged</th><th class="r">Paid</th><th class="r">Balance</th><th>Progress</th><th>Period</th><th>Status</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="9">No pledges yet.</td></tr>'}</tbody></table></div></div><p class="muted">Payments count toward a pledge when the treasurer picks it while recording income.</p>`;
}
function newPledge(){
  openModal('New Pledge',`<form id="pledgeForm">${personPicker()}<div class="form-grid"><label class="fin-wide">Or type a name<input name="giver_name" placeholder="Name (if not a registered member)"></label><label>Fund<select name="fund_id" required>${opts(F.funds)}</select></label><label>Total pledged (ETB)<input type="number" name="amount" min="1" step="0.01" required></label><label>Start date<input type="date" name="start_date" value="${today()}" required></label><label>Promised by (optional)<input type="date" name="end_date"></label><label class="fin-wide">Note<input name="note"></label></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Save Pledge</button></div></form>`);
  bindPicker();
  $('pledgeForm').onsubmit=async e=>{e.preventDefault();try{const fd=Object.fromEntries(new FormData(e.target));const name=pickedPerson?pickedPerson.name:(fd.giver_name||'').trim();if(!name)throw new Error('Choose a member or type a name.');
    const {error}=await supabaseClient.from('finance_pledges').insert({person_id:pickedPerson?.id||null,giver_name:name,fund_id:fd.fund_id,amount:Number(fd.amount),start_date:fd.start_date,end_date:fd.end_date||null,note:fd.note||null});if(error)throw error;closeModal();await reload();toast('Pledge saved.')}catch(err){toast(err.message)}};
}
async function setPledge(id,status){if(!confirm(status==='fulfilled'?'Mark this pledge as fulfilled?':'Cancel this pledge?'))return;const {error}=await supabaseClient.from('finance_pledges').update({status}).eq('id',id);if(error){toast(error.message);return}await reload()}

/* ---------- Expense requests ---------- */
function viewExpenses(){
  const flt=F.reqFilter;const list=F.reqs.filter(r=>flt==='all'||r.status===flt);
  const chips=['all','pending','approved','paid','rejected','cancelled'].map(s=>`<button class="fin-chip${flt===s?' active':''}" data-fin-filter="${s}">${s==='all'?'All':s[0].toUpperCase()+s.slice(1)} <small>${s==='all'?F.reqs.length:F.reqs.filter(r=>r.status===s).length}</small></button>`).join('');
  const rows=list.map(r=>`<tr><td><b>${esc(r.request_no)}</b></td><td>${dateCell(dateOf(r.created_at))}</td><td>${esc(deptName(r.department_id))}</td><td><b>${esc(r.title)}</b><br><small>${esc(catName(r.category_id))} • ${esc(fundName(r.fund_id))}</small></td><td class="r"><b>${esc(money(r.status==='paid'?r.paid_amount:r.amount))}</b></td><td>${statusBadge(r.status)}</td><td class="fin-actions"><button class="text-btn" data-fa="viewRequest" data-id="${r.id}">Open</button>${requestButtons(r)}</td></tr>`).join('');
  return `<div class="fin-chips">${chips}</div><div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>No.</th><th>Date</th><th>Department</th><th>Request</th><th class="r">Amount</th><th>Status</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="7">No requests here.</td></tr>'}</tbody></table></div></div>`;
}
function requestButtons(r){let b='';
  if(r.status==='pending'&&canApprove()&&r.requested_by!==myId())b+=`<button class="text-btn good" data-fa="approve" data-id="${r.id}">Approve</button><button class="text-btn danger" data-fa="reject" data-id="${r.id}">Reject</button>`;
  if(r.status==='approved'&&canManage())b+=`<button class="text-btn good" data-fa="pay" data-id="${r.id}">Mark paid</button>`;
  return b}
function budgetHint(deptId){
  const t=today();const b=F.budgets.filter(x=>x.period_start<=t&&x.period_end>=t&&(!x.department_id||String(x.department_id)===String(deptId))&&!x.category_id).sort((a,c)=>(c.department_id?1:0)-(a.department_id?1:0))[0];
  if(!b)return '';const u=usage(b);return `Budget “${esc(b.period_name)}” for ${esc(deptName(b.department_id))}: ${esc(money(b.amount))} • used ${esc(money(u.paid+u.committed))} • remaining <b>${esc(money(b.amount-u.paid-u.committed))}</b>`}
function newRequest(){
  const deps=isDept()?departments.filter(d=>String(d.id)===String(currentUser.department_id)):departments.filter(d=>d.active!==false);
  if(!deps.length){toast('No department found for this request.');return}
  const ex=F.cats.filter(c=>c.kind==='expense');
  openModal('New Expense Request',`<form id="reqForm"><div class="form-grid"><label>Department<select name="department_id" id="reqDept" required>${deps.map(d=>`<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select></label><label>Amount needed (ETB)<input type="number" name="amount" min="1" step="0.01" required inputmode="decimal"></label><label class="fin-wide">What is it for? (short title)<input name="title" required minlength="3" maxlength="120"></label><label class="fin-wide">Details / reason<input name="description" placeholder="Who, what, where, quotes if any"></label><label>Category<select name="category_id" required>${opts(ex)}</select></label><label>Fund<select name="fund_id" required>${opts(F.funds)}</select></label><label>Needed by<input type="date" name="needed_by"></label></div><p class="muted" id="reqHint"></p><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Send for approval</button></div></form>`);
  const hint=()=>{$('reqHint').innerHTML=budgetHint($('reqDept').value)};hint();$('reqDept').onchange=hint;
  $('reqForm').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('.primary');btn.disabled=true;try{const fd=Object.fromEntries(new FormData(e.target));
    const {error}=await supabaseClient.from('finance_expense_requests').insert({department_id:fd.department_id,title:fd.title.trim(),description:fd.description||null,category_id:fd.category_id,fund_id:fd.fund_id,amount:Number(fd.amount),needed_by:fd.needed_by||null});if(error)throw error;
    closeModal();F.reqFilter='all';await reload();toast('Request sent. An elder will review it.')}catch(err){toast(err.message);btn.disabled=false}};
}
function viewRequest(id){
  const r=F.reqs.find(x=>x.id===id);if(!r)return;
  const step=(done,txt)=>`<li class="${done?'done':''}">${txt}</li>`;
  const steps=step(true,`Requested by <b>${esc(r.requested_by_name||'—')}</b> on ${esc(dateOf(r.created_at))}`)+(r.decided_at?step(true,`${r.status==='rejected'?'Rejected':'Approved'} by <b>${esc(r.decided_by_name||'—')}</b> on ${esc(dateOf(r.decided_at))}${r.decision_note?` — “${esc(r.decision_note)}”`:''}`):(r.status==='cancelled'?step(true,'Cancelled'):step(false,'Waiting for an elder’s decision')))+(r.status==='paid'?step(true,`Paid ${esc(money(r.paid_amount))} by <b>${esc(r.paid_by_name||'—')}</b> on ${esc(dateOf(r.paid_at))} (${esc(methodLabel(r.paid_method))}${r.paid_reference?' • '+esc(r.paid_reference):''})`):(r.status==='approved'?step(false,'Approved — waiting for the treasurer to pay'):''));
  const acts=[];
  if(r.status==='pending'&&canApprove()&&r.requested_by!==myId())acts.push(`<button class="primary" data-fa="approve" data-id="${r.id}">Approve</button><button class="secondary" data-fa="reject" data-id="${r.id}">Reject</button>`);
  if(r.status==='approved'&&canManage())acts.push(`<button class="primary" data-fa="pay" data-id="${r.id}">Mark paid</button>`);
  if((r.status==='pending'&&r.requested_by===myId())||(canManage()&&['pending','approved'].includes(r.status)))acts.push(`<button class="secondary" data-fa="cancelRequest" data-id="${r.id}">Cancel request</button>`);
  openModal(r.request_no+' • '+r.title,`<div class="fin-detail"><p><b>${esc(money(r.amount))}</b> • ${esc(deptName(r.department_id))} • ${statusBadge(r.status)}</p><p>${esc(r.description||'No extra details.')}</p><p class="muted">${esc(catName(r.category_id))} • ${esc(fundName(r.fund_id))}${r.needed_by?' • needed by '+esc(r.needed_by):''}</p><ol class="fin-steps">${steps}</ol></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Close</button>${acts.join('')}</div>`);
}
async function updateReq(id,patch,msg){const {error}=await supabaseClient.from('finance_expense_requests').update(patch).eq('id',id);if(error){toast(error.message);return false}closeModal();await reload();toast(msg);return true}
function approve(id){const r=F.reqs.find(x=>x.id===id);if(r&&confirm(`Approve ${money(r.amount)} for “${r.title}”?`))updateReq(id,{status:'approved'},'Request approved.')}
function reject(id){
  openModal('Reject request',`<form id="rejForm"><label>Reason (the requester will see this)<input name="note" required minlength="3"></label><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Back</button><button class="primary">Reject request</button></div></form>`);
  $('rejForm').onsubmit=e=>{e.preventDefault();updateReq(id,{status:'rejected',decision_note:new FormData(e.target).get('note').trim()},'Request rejected.')};
}
function cancelRequest(id){if(confirm('Cancel this request?'))updateReq(id,{status:'cancelled'},'Request cancelled.')}
function pay(id){
  const r=F.reqs.find(x=>x.id===id);if(!r)return;
  openModal('Mark as paid — '+r.request_no,`<form id="payForm"><p><b>${esc(r.title)}</b> — approved ${esc(money(r.amount))}</p><div class="form-grid"><label>Amount actually paid (ETB)<input type="number" name="amt" min="0.01" step="0.01" required value="${r.amount}"></label><label>Method<select name="method"><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="telebirr">Telebirr</option><option value="cbe_birr">CBE Birr</option><option value="cheque">Cheque</option></select></label><label class="fin-wide">Reference / voucher number<input name="ref"></label></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Confirm payment</button></div></form>`);
  $('payForm').onsubmit=e=>{e.preventDefault();const fd=Object.fromEntries(new FormData(e.target));updateReq(id,{status:'paid',paid_amount:Number(fd.amt),paid_method:fd.method,paid_reference:fd.ref||null},'Payment recorded.')};
}

/* ---------- Budgets ---------- */
function usage(b){
  const inB=d=>d>=b.period_start&&d<=b.period_end;const match=r=>(!b.department_id||String(r.department_id)===String(b.department_id))&&(!b.category_id||r.category_id===b.category_id);
  return {paid:sum(F.reqs.filter(r=>r.status==='paid'&&inB(dateOf(r.paid_at))&&match(r)),r=>r.paid_amount),committed:sum(F.reqs.filter(r=>r.status==='approved'&&inB(dateOf(r.decided_at))&&match(r)),r=>r.amount)}}
function viewBudgets(){
  const periods=[...new Map(F.budgets.map(b=>[b.period_name,b.period_start])).entries()].sort((a,b)=>b[1].localeCompare(a[1])).map(x=>x[0]);
  if(!periods.length)return `<div class="panel"><p>${canManage()?'No budget yet. Click “Set Budget” to plan the year for a department.':'No budget has been set for your department yet.'}</p></div>`;
  if(!periods.includes(F.budgetPeriod)){const t=today();F.budgetPeriod=(F.budgets.find(b=>b.period_start<=t&&b.period_end>=t)||{}).period_name||periods[0]}
  const list=F.budgets.filter(b=>b.period_name===F.budgetPeriod);
  const rows=list.map(b=>{const u=usage(b),used=u.paid+u.committed,pct=b.amount?Math.round(used/b.amount*100):0;const cls=pct>100?'ex':pct>=80?'mid':'in';return `<tr><td><b>${esc(deptName(b.department_id))}</b></td><td>${esc(b.category_id?catName(b.category_id):'All spending')}</td><td class="r">${esc(money(b.amount))}</td><td class="r">${esc(money(u.paid))}</td><td class="r">${esc(money(u.committed))}</td><td class="r ${b.amount-used<0?'fin-neg':''}"><b>${esc(money(b.amount-used))}</b></td><td style="min-width:130px"><div class="fin-meter"><i class="${cls}" style="width:${Math.min(100,pct)}%"></i></div><small>${pct}% used</small></td><td class="fin-actions">${canManage()?`<button class="text-btn" data-fa="editBudget" data-id="${b.id}">Edit</button><button class="text-btn danger" data-fa="delBudget" data-id="${b.id}">Delete</button>`:''}</td></tr>`}).join('');
  const first=list[0];
  return `<div class="filter-panel"><label>Budget year <select data-fin="budgetPeriod">${periods.map(p=>`<option${p===F.budgetPeriod?' selected':''}>${esc(p)}</option>`).join('')}</select></label><span class="muted">${esc(first.period_start)} → ${esc(first.period_end)} • Used = paid + approved-but-unpaid requests</span></div><div class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Department</th><th>Applies to</th><th class="r">Budget</th><th class="r">Paid</th><th class="r">Approved, unpaid</th><th class="r">Remaining</th><th>Usage</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function budgetForm(b){
  const ex=F.cats.filter(c=>c.kind==='expense');const [es,ee]=ecYearRange();
  openModal(b?'Edit Budget':'Set Budget',`<form id="budForm"><div class="form-grid"><label class="fin-wide">Budget year name<input name="period_name" required value="${esc(b?.period_name||('EC '+(EthiopianCalendar.gregorianToEthiopian(new Date().getFullYear(),new Date().getMonth()+1,new Date().getDate()).year)))}"><small>Use the same name for every department in the same year.</small></label><label>Starts<input type="date" name="period_start" id="bs" required value="${b?.period_start||es}"></label><label>Ends<input type="date" name="period_end" id="be" required value="${b?.period_end||ee}"></label><div class="fin-wide"><button type="button" class="text-btn" id="bEc">Use this Ethiopian year (Meskerem 1 – Pagume)</button> <button type="button" class="text-btn" id="bGc">Use this calendar year</button></div><label>Department<select name="department_id"><option value="">Whole church</option>${departments.filter(d=>d.active!==false).map(d=>`<option value="${d.id}"${b&&String(b.department_id)===String(d.id)?' selected':''}>${esc(d.name)}</option>`).join('')}</select></label><label>Category (optional)<select name="category_id"><option value="">All spending</option>${ex.map(c=>`<option value="${c.id}"${b&&b.category_id===c.id?' selected':''}>${esc(c.name)}</option>`).join('')}</select></label><label class="fin-wide">Budget amount (ETB)<input type="number" name="amount" min="0" step="0.01" required value="${b?b.amount:''}"></label></div><div class="form-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary">Save Budget</button></div></form>`);
  $('bEc').onclick=()=>{$('bs').value=es;$('be').value=ee};$('bGc').onclick=()=>{const y=new Date().getFullYear();$('bs').value=y+'-01-01';$('be').value=y+'-12-31'};
  $('budForm').onsubmit=async e=>{e.preventDefault();try{const fd=Object.fromEntries(new FormData(e.target));const row={period_name:fd.period_name.trim(),period_start:fd.period_start,period_end:fd.period_end,department_id:fd.department_id||null,category_id:fd.category_id||null,amount:Number(fd.amount)};
    const q=b?supabaseClient.from('finance_budgets').update(row).eq('id',b.id):supabaseClient.from('finance_budgets').insert(row);const {error}=await q;if(error)throw error;F.budgetPeriod=row.period_name;closeModal();await reload();toast('Budget saved.')}catch(err){toast(err.message)}};
}
async function delBudget(id){if(!confirm('Delete this budget line?'))return;const {error}=await supabaseClient.from('finance_budgets').delete().eq('id',id);if(error){toast(error.message);return}await reload()}

/* ---------- Reports ---------- */
function groupRows(map,total){const e=Object.entries(map).sort((a,b)=>b[1]-a[1]);return e.map(([k,v])=>`<tr><td>${esc(k)}</td><td class="r">${esc(money(v))}</td><td class="r">${total?Math.round(v/total*100):0}%</td></tr>`).join('')||'<tr><td colspan="3">None</td></tr>'}
function group(list,key,val){const m={};list.forEach(x=>{const k=key(x);m[k]=(m[k]||0)+Number(val(x)||0)});return m}
function reportData(){
  const inc=F.income.filter(i=>i.status==='posted'&&inRange(i.income_date));const paid=F.reqs.filter(r=>r.status==='paid'&&inRange(dateOf(r.paid_at)));
  return {inc,paid,tin:sum(inc,i=>i.amount),tex:sum(paid,r=>r.paid_amount)}}
function viewReports(){
  const {inc,paid,tin,tex}=reportData();
  const givers=[...new Map(F.income.filter(i=>i.person_id).map(i=>[i.person_id,i.giver_name||'Member'])).entries()].sort((a,b)=>a[1].localeCompare(b[1]));
  const years=[...new Set(F.income.map(i=>i.income_date.slice(0,4)).concat([String(new Date().getFullYear())]))].sort().reverse();
  return rangeBar()+`<div class="fin-grid2"><div class="panel"><h3>Income vs spending</h3><table class="fin-mini"><tr><td>Total income</td><td class="r"><b>${esc(money(tin))}</b></td></tr><tr><td>Total spent</td><td class="r"><b>${esc(money(tex))}</b></td></tr><tr><td>${tin-tex>=0?'Surplus':'Deficit'}</td><td class="r"><b>${esc(money(Math.abs(tin-tex)))}</b></td></tr></table><div class="fin-report-actions"><button class="primary" data-fa="printSummary">Print summary</button><button class="secondary" data-fa="exportAll">Export all to Excel</button></div></div>
  <div class="panel"><h3>Member giving statement</h3><p class="muted">A yearly statement of what one member gave, to print or hand to them.</p><div class="form-grid"><label>Member<select data-fin="stmtPerson"><option value="">Choose…</option>${givers.map(g=>`<option value="${g[0]}"${F.stmtPerson===g[0]?' selected':''}>${esc(g[1])}</option>`).join('')}</select></label><label>Year<select data-fin="stmtYear">${years.map(y=>`<option${y===F.stmtYear?' selected':''}>${y}</option>`).join('')}</select></label></div><button class="secondary" data-fa="printStatement">Print statement</button></div></div>
  <div class="fin-grid2"><div class="panel"><h3>Income by category</h3><table class="fin-mini">${groupRows(group(inc,i=>catName(i.category_id),i=>i.amount),tin)}</table><h3>Income by fund</h3><table class="fin-mini">${groupRows(group(inc,i=>fundName(i.fund_id),i=>i.amount),tin)}</table><h3>Income by method</h3><table class="fin-mini">${groupRows(group(inc,i=>methodLabel(i.method),i=>i.amount),tin)}</table></div>
  <div class="panel"><h3>Spending by category</h3><table class="fin-mini">${groupRows(group(paid,r=>catName(r.category_id),r=>r.paid_amount),tex)}</table><h3>Spending by department</h3><table class="fin-mini">${groupRows(group(paid,r=>deptName(r.department_id),r=>r.paid_amount),tex)}</table><h3>Spending by fund</h3><table class="fin-mini">${groupRows(group(paid,r=>fundName(r.fund_id),r=>r.paid_amount),tex)}</table></div></div>`;
}
function printSummary(){
  const {inc,paid,tin,tex}=reportData();const t=(m,total)=>`<table>${Object.entries(m).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`<tr><td>${esc(k)}</td><td class="r">${esc(money(v))}</td><td class="r">${total?Math.round(v/total*100):0}%</td></tr>`).join('')||'<tr><td>None</td></tr>'}</table>`;
  printDoc('Finance summary',`<h1>MKC Amanuel Church — Finance Summary</h1><p class="muted">Period: ${esc(rangeLabel())}</p><table><tr><th>Total income</th><td class="r">${esc(money(tin))}</td></tr><tr><th>Total spent</th><td class="r">${esc(money(tex))}</td></tr><tr><th>${tin-tex>=0?'Surplus':'Deficit'}</th><td class="r"><b>${esc(money(Math.abs(tin-tex)))}</b></td></tr></table><h2>Income by category</h2>${t(group(inc,i=>catName(i.category_id),i=>i.amount),tin)}<h2>Income by fund</h2>${t(group(inc,i=>fundName(i.fund_id),i=>i.amount),tin)}<h2>Spending by category</h2>${t(group(paid,r=>catName(r.category_id),r=>r.paid_amount),tex)}<h2>Spending by department</h2>${t(group(paid,r=>deptName(r.department_id),r=>r.paid_amount),tex)}<p class="muted" style="margin-top:30px">Prepared by: ${esc(currentUser?.full_name||'')} on ${today()}<br><br>Treasurer: ______________________ &nbsp;&nbsp; Elder: ______________________</p>`);
}
function printStatement(){
  if(!F.stmtPerson){toast('Choose a member first.');return}
  const rows=F.income.filter(i=>i.status==='posted'&&i.person_id===F.stmtPerson&&i.income_date.startsWith(F.stmtYear)).sort((a,b)=>a.income_date.localeCompare(b.income_date));
  const name=rows[0]?.giver_name||'Member';
  printDoc('Giving statement',`<h1>MKC Amanuel Church</h1><p class="muted">Giving statement for <b>${esc(name)}</b> — year ${esc(F.stmtYear)}</p><table><tr><th>Date</th><th>Receipt</th><th>Category</th><th>Fund</th><th class="r">Amount</th></tr>${rows.map(i=>`<tr><td>${esc(i.income_date)}</td><td>${esc(i.receipt_no)}</td><td>${esc(catName(i.category_id))}</td><td>${esc(fundName(i.fund_id))}</td><td class="r">${esc(money(i.amount))}</td></tr>`).join('')||'<tr><td colspan="5">No gifts recorded this year.</td></tr>'}<tr><th colspan="4" class="r">Total</th><th class="r">${esc(money(sum(rows,i=>i.amount)))}</th></tr></table><p class="muted" style="margin-top:24px">Thank you for your faithful giving. Prepared ${today()}.</p>`);
}
function exportIncome(){const rows=F.income.filter(i=>inRange(i.income_date)).map(i=>({Receipt:i.receipt_no,Date:i.income_date,'Given by':i.giver_name||'Anonymous',Category:catName(i.category_id),Fund:fundName(i.fund_id),Method:methodLabel(i.method),Reference:i.reference||'',Amount:Number(i.amount),Status:i.status,'Void reason':i.void_reason||''}));xlsx({Income:rows},'MKC_income')}
function exportAll(){
  const {inc,paid}=reportData();
  xlsx({Income:inc.map(i=>({Receipt:i.receipt_no,Date:i.income_date,'Given by':i.giver_name||'Anonymous',Category:catName(i.category_id),Fund:fundName(i.fund_id),Method:methodLabel(i.method),Amount:Number(i.amount)})),
    Spending:paid.map(r=>({Request:r.request_no,'Paid on':dateOf(r.paid_at),Department:deptName(r.department_id),Title:r.title,Category:catName(r.category_id),Fund:fundName(r.fund_id),'Paid (ETB)':Number(r.paid_amount),Method:methodLabel(r.paid_method),Reference:r.paid_reference||'','Approved by':r.decided_by_name||'','Paid by':r.paid_by_name||''})),
    Pledges:F.pledges.map(p=>({Member:p.giver_name,Fund:fundName(p.fund_id),Pledged:Number(p.amount),Paid:pledgePaid(p),Balance:Math.max(0,p.amount-pledgePaid(p)),Status:p.status})),
    Budgets:F.budgets.map(b=>{const u=usage(b);return {Year:b.period_name,Department:deptName(b.department_id),Category:b.category_id?catName(b.category_id):'All',Budget:Number(b.amount),Paid:u.paid,Committed:u.committed,Remaining:b.amount-u.paid-u.committed}})},'MKC_finance');
}
function xlsx(sheets,name){if(typeof XLSX==='undefined'){toast('Excel library did not load. Check your internet connection.');return}const wb=XLSX.utils.book_new();Object.entries(sheets).forEach(([n,rows])=>XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows.length?rows:[{'':'No data'}]),n));XLSX.writeFile(wb,`${name}_${today()}.xlsx`)}

/* ---------- Setup (treasurer) ---------- */
function viewSetup(){
  const list=(items,kind)=>items.map(x=>`<div class="fin-line"><span>${esc(x.name)}</span><span class="badge ${x.active?'green':'red'}">${x.active?'In use':'Hidden'}</span><button class="text-btn" data-fa="toggleItem" data-kind="${kind}" data-id="${x.id}">${x.active?'Hide':'Show'}</button></div>`).join('');
  return `<div class="fin-grid2"><div class="panel"><h3>Funds</h3><p class="muted">Where money is kept for a purpose (General, Building…).</p>${list(F.funds,'fund')}<form class="fin-add" data-add="fund"><input name="name" placeholder="New fund name" required><button class="secondary">Add</button></form></div><div class="panel"><h3>Income categories</h3>${list(F.cats.filter(c=>c.kind==='income'),'cat')}<form class="fin-add" data-add="income"><input name="name" placeholder="New income category" required><button class="secondary">Add</button></form><h3 style="margin-top:18px">Expense categories</h3>${list(F.cats.filter(c=>c.kind==='expense'),'cat')}<form class="fin-add" data-add="expense"><input name="name" placeholder="New expense category" required><button class="secondary">Add</button></form></div></div>`;
}
async function toggleItem(kind,id){const t=kind==='fund'?'finance_funds':'finance_categories';const it=(kind==='fund'?F.funds:F.cats).find(x=>x.id===id);const {error}=await supabaseClient.from(t).update({active:!it.active}).eq('id',id);if(error){toast(error.message);return}await reload()}
async function addItem(kind,name){const {error}=kind==='fund'?await supabaseClient.from('finance_funds').insert({name}):await supabaseClient.from('finance_categories').insert({kind,name});if(error){toast(error.message);return}await reload();toast('Added.')}

/* ---------- events ---------- */
const actions={
  retry:()=>{F.error='';F.loaded=false;window.renderFinance()},
  newIncome:()=>{closeModal();newIncome()},newPledge,newRequest,newBudget:()=>budgetForm(null),
  receipt:id=>{const i=F.income.find(x=>x.id===id);if(i)showReceipt(i,false)},
  printReceipt:id=>{const i=F.income.find(x=>x.id===id);if(i)printDoc('Receipt '+i.receipt_no,receiptHtml(i))},
  voidIncome,exportIncome,exportAll,printSummary,printStatement,
  pledgeDone:id=>setPledge(id,'fulfilled'),pledgeCancel:id=>setPledge(id,'cancelled'),
  viewRequest,approve,reject,pay,cancelRequest,
  editBudget:id=>budgetForm(F.budgets.find(b=>b.id===id)),delBudget
};
function bind(){
  const root=$('financeView');if(!root||root.dataset.bound)return;root.dataset.bound='1';
  document.addEventListener('click',e=>{
    const t=e.target.closest('[data-fin-tab],[data-fin-filter],[data-fa]');if(!t)return;
    const inFin=root.contains(t)||$('modal')?.contains(t);if(!inFin)return;
    if(t.dataset.finTab){F.tab=t.dataset.finTab;if(t.dataset.finFilter)F.reqFilter=t.dataset.finFilter;render();return}
    if(t.dataset.finFilter){F.reqFilter=t.dataset.finFilter;render();return}
    const fn=t.dataset.fa==='toggleItem'?()=>toggleItem(t.dataset.kind,t.dataset.id):()=>actions[t.dataset.fa]?.(t.dataset.id);
    fn();
  });
  root.addEventListener('change',e=>{const k=e.target.dataset.fin;if(!k)return;F[k]=e.target.value;if(k==='range'&&F.range==='custom'&&!F.from){const [a,b]=[ymd(new Date(new Date().getFullYear(),new Date().getMonth(),1)),today()];F.from=a;F.to=b}render()});
  root.addEventListener('input',e=>{if(e.target.dataset.fin==='incSearch'){F.incSearch=e.target.value;const pos=e.target.selectionStart;render();const el=root.querySelector('[data-fin="incSearch"]');if(el){el.focus();el.setSelectionRange(pos,pos)}}});
  root.addEventListener('submit',e=>{const f=e.target.closest('form[data-add]');if(!f)return;e.preventDefault();addItem(f.dataset.add==='fund'?'fund':f.dataset.add,new FormData(f).get('name').trim())});
}

/* ---------- access / navigation ---------- */
window.setupFinanceAccess=function(){
  Object.assign(F,{funds:[],cats:[],income:[],pledges:[],reqs:[],budgets:[],loaded:false,loading:false,error:'',tab:'',reqFilter:'all',incSearch:'',budgetPeriod:'',stmtPerson:''});
  document.querySelectorAll('.finance-nav').forEach(x=>x.classList.toggle('hidden',!hasFinance()));
  bind();
  if(['treasurer','elder'].includes(role())){
    document.querySelectorAll('.nav-item').forEach(n=>{if(n.dataset.view!=='finance'&&!(role()==='elder'&&n.dataset.view==='members')&&!n.classList.contains('give-nav'))n.classList.add('hidden')});
    ['quickAdd','addPerson'].forEach(id=>$(id)?.classList.add('hidden'));
    showView('finance');
  }
};
})();
