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
if('IntersectionObserver' in window&&!matchMedia('(prefers-reduced-motion:reduce)').matches){
  const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.05});
  document.querySelectorAll('#about,#updates,#events,#sermons,#contact').forEach(s=>{s.classList.add('reveal');io.observe(s)});
}
})();
