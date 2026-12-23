/* Tilt lighting, scroll depth and status badges */
(function(){
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
if(!calm&&matchMedia('(hover:hover)').matches){
  let cur;
  const reset=()=>{if(cur){cur.classList.remove('tilt');cur=null}};
  document.addEventListener('pointermove',e=>{const c=e.target.closest?.('.stat-card,#dashCharts .panel');
    if(c!==cur)reset();if(!c)return;cur=c;
    const r=c.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
    c.style.setProperty('--ry',(x-.5)*6+'deg');c.style.setProperty('--rx',(.5-y)*6+'deg');
    c.style.setProperty('--mx',x*100+'%');c.style.setProperty('--my',y*100+'%');c.classList.add('tilt')});
}
if(!calm)addEventListener('scroll',()=>document.documentElement.style.setProperty('--scroll',Math.min(scrollY*.15,60)+'px'),{passive:true});
const S={pending:['◷','#d97706'],approved:['✓','#16a34a'],rejected:['✕','#dc2626'],cancelled:['–','#64748b'],good:['✓','#16a34a'],'needs repair':['!','#d97706'],broken:['✕','#dc2626']};
function badges(){document.querySelectorAll('td:not([data-b])').forEach(td=>{const s=S[td.textContent.trim()];if(!s||td.children.length)return;
  td.dataset.b=1;const b=document.createElement('span');b.className='badge';b.style.color=s[1];b.textContent=s[0]+' '+td.textContent.trim();td.replaceChildren(b)})}
badges();new MutationObserver(badges).observe(document.body,{childList:true,subtree:true});
})();
/* Cinematic front page */
(function(){
const hero=document.querySelector('.hero');if(!hero)return;
document.body.classList.add('cine');
const cue=document.createElement('span');cue.className='cue';cue.textContent='↓';cue.setAttribute('aria-hidden','true');hero.appendChild(cue);
const r=document.createElement('div');r.className='ribbon';r.setAttribute('aria-hidden','true');
const t='WORSHIP ✦ አምልኮ ✦ SERVE ✦ አገልግሎት ✦ GROW ✦ ዕድገት ✦ ';
r.innerHTML='<div>'+t.repeat(6)+'</div>';hero.after(r);
if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;
const main=hero.parentElement,paper=getComputedStyle(document.body).backgroundColor;
const panels=()=>[...main.children].filter(e=>e.tagName==='SECTION');
/* full screens slide over each other; tall ones stick once their end is reached */
const ro=new ResizeObserver(()=>stack());
function stack(){panels().forEach((s,i)=>{if(!s.dataset.stack){s.dataset.stack=1;ro.observe(s);s.classList.add('stack');s.style.zIndex=i+1;
    if(s!==hero){if(getComputedStyle(s).backgroundColor==='rgba(0, 0, 0, 0)')s.style.backgroundColor=paper}}
  s.style.top=Math.min(0,innerHeight-s.offsetHeight)+'px'})}
r.classList.add('stack');r.style.zIndex=2;r.style.position='relative';
stack();new MutationObserver(stack).observe(main,{childList:true});addEventListener('resize',stack);
/* menu links must measure the page without the sticking */
document.addEventListener('click',e=>{const a=e.target.closest('a[href^="#"]');if(!a)return;const t=document.getElementById(a.getAttribute('href').slice(1));if(!t||t===main)return;
  e.preventDefault();main.classList.add('flat');const y=t.getBoundingClientRect().top+scrollY-(document.querySelector('.site-header')?.offsetHeight||0);main.classList.remove('flat');scrollTo({top:y,behavior:'smooth'})});
/* zoom, depth layers and sideways words */
const words=r.firstElementChild,logo=hero.querySelector('.hero-logo-wrap'),copy=hero.querySelector('.hero-copy'),bg=hero.querySelector('.hero-overlay');
let busy=false;
function move(){busy=false;const p=Math.min(1,scrollY/innerHeight);
  if(bg)bg.style.transform=`scale(${1+p*.35})`;
  if(logo)logo.style.transform=`translateY(${p*-140}px) scale(${1+p*.25})`;
  if(copy){copy.style.transform=`translateY(${p*90}px)`;copy.style.opacity=1-p*.8}
  words.style.transform=`translateX(${-(scrollY*.5)%(words.offsetWidth/2||1)}px)`;
  panels().forEach(s=>{const h=s.querySelector('h2');if(!h)return;const d=Math.max(0,Math.min(1,s.getBoundingClientRect().top/innerHeight));h.style.transform=`translateX(${d*-120}px)`})}
addEventListener('scroll',()=>{if(!busy){busy=true;requestAnimationFrame(move)}},{passive:true});move();
})();
