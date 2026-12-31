/* Amharic/English switch and Ethiopian dates beside Gregorian ones */
(function(){
let lang='en';try{lang=localStorage.getItem('amanuel_meserete_kristos_language')||'en'}catch(e){}
const AM={'Overview':'አጠቃላይ','Ministry':'አገልግሎት','Office':'ቢሮ','Admin':'አስተዳደር','People & Members':'ሰዎችና አባላት','Bible Study':'የመጽሐፍ ቅዱስ ጥናት','Reports':'ሪፖርቶች','Users & Permissions':'ተጠቃሚዎችና ፈቃዶች','WORK':'ሥራ','Work':'ሥራ','Add or see all':'ጨምር ወይም ሁሉንም እይ','No current announcements.':'አሁን ምንም ማስታወቂያ የለም።','CHURCH MANAGEMENT SYSTEM':'የቤተ ክርስቲያን አስተዳደር ሥርዓት','Church Management System':'የቤተ ክርስቲያን አስተዳደር ሥርዓት','Manage people, departments and ministry activity from one secure workspace.':'ሰዎችን፣ ክፍሎችንና አገልግሎቶችን ደህንነቱ በተጠበቀ አንድ ቦታ ያስተዳድሩ።','Dashboard':'ዳሽቦርድ','Home':'መነሻ','People':'ሰዎች','Families':'ቤተሰቦች','Departments':'ክፍሎች','Attendance':'መገኘት','Follow-up':'ክትትል','Events':'ዝግጅቶች','Finance':'ፋይናንስ','Communication':'መገናኛ','Serving Schedule':'የአገልግሎት መርሐግብር','Insights':'ትንተና','Pastoral Care':'የእረኝነት አገልግሎት','My Portal':'የእኔ ገጽ','Check-in':'መግቢያ መመዝገቢያ','Children’s Check-in':'የልጆች መመዝገቢያ','Facilities & Assets':'አዳራሾችና ንብረቶች','Documents':'ሰነዶች','Website Content':'የድረ ገጽ ይዘት','Public Website':'ይፋዊ ድረ ገጽ','Sign out':'ውጣ','Menu':'ማውጫ','Church overview':'የቤተ ክርስቲያን አጠቃላይ እይታ','Add Person':'ሰው ጨምር','Total People':'ጠቅላላ ሰዎች','Age groups':'የዕድሜ ክልሎች','Recent registrations':'የቅርብ ምዝገባዎች','Department snapshot':'የክፍሎች እይታ','Announcements':'ማስታወቂያዎች','Take attendance':'መገኘት መዝግብ','Search people':'ሰው ፈልግ','Save':'አስቀምጥ','Cancel':'ሰርዝ','Delete':'አጥፋ','Edit':'አስተካክል','Open':'ክፈት','Upload':'ስቀል','Approve':'አጽድቅ','Reject':'ውድቅ አድርግ','Remove':'አስወግድ','Title':'ርዕስ','Category':'ምድብ','Room':'አዳራሽ','Purpose':'ዓላማ','From':'ከ','To':'እስከ','Name':'ስም','Phone':'ስልክ','Email':'ኢሜይል','Address':'አድራሻ','Status':'ሁኔታ','Date':'ቀን','Person':'ሰው','Reason':'ምክንያት','Assigned to':'ኃላፊ','Book a room':'አዳራሽ ያስይዙ','Request booking':'ቦታ ማስያዝ ጠይቅ','Upcoming bookings':'የተያዙ ቦታዎች','Assets and inventory':'ንብረቶች','Upload a document':'ሰነድ ይስቀሉ','Contact Info':'የመገናኛ መረጃ','Save Contact Info':'መረጃውን አስቀምጥ','About':'ስለ እኛ','Sermons':'ስብከቶች','Contact':'ያግኙን','Give':'ስጦታ ይስጡ','Attendance (total present)':'መገኘት (ጠቅላላ)','Giving (ETB)':'ስጦታ (ብር)','Members (growth)':'የአባላት ዕድገት','Members in Bible study':'በመጽሐፍ ቅዱስ ጥናት ያሉ አባላት','Bible study attendance':'የመጽሐፍ ቅዱስ ጥናት መገኘት','Members by department':'አባላት በክፍል'};
const EN=['january','february','march','april','may','june','july','august','september','october','november','december'];
const C=window.EthiopianCalendar;
function eth(y,m,d){const e=C.gregorianToEthiopian(y,m,d),n=C.ETHIOPIAN_MONTHS[e.month-1];return `${e.day} ${lang==='am'?n.am:n.en} ${e.year}`}
function dates(t){if(!C||/[ሀ-፿]|Meskerem|Tikimt|Hidar|Tahsas|Tir |Yekatit|Megabit|Miazia|Miyazya|Ginbot|Sene|Hamle|Nehase|Pag?ume/.test(t))return t;
  return t.replace(/\b(20\d\d)-(\d\d)-(\d\d)\b/g,(a,y,m,d)=>`${a} (${eth(+y,+m,+d)})`)
   .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (\d{1,2}), (20\d\d)\b/g,(a,m,d,y)=>`${a} (${eth(+y,EN.findIndex(x=>x.startsWith(m.toLowerCase()))+1,+d)})`)}
const seen=new WeakMap();
function node(n){const p=n.parentElement;if(!p||p.closest('script,style,textarea,option,[contenteditable]'))return;
  let m=seen.get(n);if(!m||m.out!==n.nodeValue){m={orig:n.nodeValue};seen.set(n,m)}
  let t=m.orig;const k=t.trim();
  if(lang==='am'&&AM[k]&&p.closest('button,a,label,h1,h2,h3,th,span,summary,p,b,div'))t=t.replace(k,AM[k]);
  t=dates(t);m.out=t;if(t!==n.nodeValue)n.nodeValue=t}
function walk(root){if(root.nodeType===3)return node(root);const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode())node(n)}
walk(document.body);
new MutationObserver(ms=>ms.forEach(m=>m.type==='characterData'?node(m.target):m.addedNodes.forEach(walk))).observe(document.body,{childList:true,subtree:true,characterData:true});
const use=l=>{try{localStorage.setItem('amanuel_meserete_kristos_language',l)}catch(e){}if(l===lang)return;lang=l;walk(document.body);paint()};
document.querySelectorAll('.lang-btn').forEach(b=>b.addEventListener('click',()=>use(b.dataset.lang)));
document.querySelector('.lang-pill')?.addEventListener('click',()=>use(lang==='am'?'en':'am'));
const pill=document.querySelector('.lang-pill');
const paint=()=>{if(pill)pill.innerHTML=[['en','EN'],['am','አማ']].map(([l,t])=>`<span style="padding:4px 10px;border-radius:999px;${l===lang?'background:#16a34a;color:#fff':'opacity:.55'}">${t}</span>`).join(' ');};
paint();
const css=document.createElement('style');css.textContent='.lang-btn.active{background:#16a34a!important;color:#fff!important;border-color:#16a34a!important}';document.head.appendChild(css);
})();
