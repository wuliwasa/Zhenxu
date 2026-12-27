import {clamp} from '../core/model'
import {type Gesture,type Place,type Role,type StyleMode} from '../core/gestures'

type Pt={x:number;y:number;w?:number;h?:number;left?:number;top?:number}
type Target={to:Pt;from?:Pt;drag:boolean;hint?:string}
export type Surface='desk'|'journal'|'watch'|'recut'
export const hues:Record<Role,string>={picture:'#55efce',insert:'#65ccff',effects:'#b79aff',text:'#ff879c',audio:'#ffc260',music:'#82df92',review:'#80afff'}
const places:Record<Place,string>={
 media:'.left-panel [data-tab="media"]',captions:'.left-panel [data-tab="captions"]',impact:'.left-panel [data-tab="impact"]',music:'.left-panel [data-tab="music"]',
 markers:'.left-panel [data-tab="markers"]',search:'.left-panel [data-tab="search"]',script:'.left-panel [data-tab="script"]',
 inspector:'.right-panel [data-tab="inspector"]',review:'.right-panel [data-tab="review"]',agent:'.right-panel [data-tab="agent"]',
 preview:'.monitor .monitor-label',timeline:'.timeline .ruler',queue:'.titlebar .queue',history:'.titlebar .past',
 sequence:'.seq-choice',export:'.titlebar .export',undo:'.titlebar .step-back'
}
const locate=(sel:string,scope:ParentNode=document)=>scope.querySelector<HTMLElement>(sel)
const attr=(name:string,id:string)=>'[data-'+name+'="'+CSS.escape(id)+'"]'
function point(el:Element|null,box?:Element|null,frac=.5,margin=0,top=0):Pt|undefined{
 if(!el)return
 const r=el.getBoundingClientRect(),v=box?.getBoundingClientRect()
 const l=Math.max(1,r.left,(v?.left??0)+margin),h=Math.min(innerWidth-2,r.right,v?.right??innerWidth)
 const y0=Math.max(1,r.top,(v?.top??0)+top),y1=Math.min(innerHeight-1,r.bottom,v?.bottom??innerHeight)
 if(h-l<1||y1-y0<2)return
 return {x:l+(h-l)*frac,y:y0+(y1-y0)*.5,w:h-l,h:y1-y0,left:l,top:y0}
}
function readPlace(to:Place,asset?:string,focus=false){
 if(focus){
   const item=asset&&to==='media'?locate('.ai-focus '+attr('asset',asset)):null
   return point(item,item?.closest('[data-ai-stage]'))??point(locate(attr('ai-place',to)))
 }
 if(asset&&to==='media'){
   const a=locate('.left-panel '+attr('asset',asset))
   const hit=point(a,a?.closest('.scroll')||a?.closest('.medialib'))
   if(hit)return hit
 }
 const el=locate(places[to])
 return point(el,el?.closest('aside'))
}
function targetOf(g:Gesture,mode:Surface):Target|undefined{
 if(mode==='recut'){
   const row=locate('.rc-dialog .modal-body')
   const to=point(locate(attr('rc-change',g.clip||'')),row)
   if(!to)return
   const from=point(locate('.rc-dialog .rc-screen'),row,g.role==='music'?.76:g.role==='effects'?.65:g.role==='text'?.31:.42)
   return {to,from,drag:!!from,hint:g.title}
 }
 const jr=mode==='journal',watch=mode==='watch'
 if(!jr&&locate('.monitor.large'))return
 const box=locate(jr?'.jr-lanes':watch?'.unfold-scroll':'.timeline-scroll,[data-ai-stage]')
 const focus=mode==='desk'&&!!(box?.hasAttribute('data-ai-stage')||!box&&locate('.ai-focus'))
 const root=box||document
 const lane=g.lane&&box?locate(attr(jr?'jrrow':watch?'roll':'row',g.lane),root):null
 const head=box?.querySelector(jr?'.jr-rail-head>span':watch?'.unfold-head':'.lane-corner')?.getBoundingClientRect().width||0
 const top=jr?22:watch||focus?0:30
 const pos=(node:Element|null,part=.5)=>point(node,box,part,head,top)
 const item=g.clip&&box?locate(attr(jr?'jrid':watch?'shot':'clip',g.clip),lane||root):null
 const label=(row:Element|null)=>point(row?.querySelector(jr?'span':watch?'.unfold-head':'.lane-title')||null,box,.6,0,top)
 const time=(row:Element|null,f:number):Pt|undefined=>{
   if(!row||!box||jr||watch)return
   const cell=locate('.lane',row),grid=cell?.closest<HTMLElement>('.lane-grid')
   if(!grid||!cell)return
   const r=cell.getBoundingClientRect(),b=box.getBoundingClientRect()
   const x=r.left+Number(grid.dataset.pad)+f*Number(grid.dataset.px)
   if(!Number.isFinite(x)||x<b.left+head||x>b.right||r.bottom<=b.top+top||r.top>b.bottom)return
   const v=pos(cell)
   return v&&{x,y:v.y,w:1,h:v.h}
 }
 const origin=jr?point(locate('.jr-step.chosen'),locate('.jr-steps')):g.source?readPlace(g.source,g.asset,focus):undefined
 let to:Pt|undefined
 if(g.place){
   if(jr)to=point(locate(g.place==='preview'?'.jr-monitor':'.jr-stepbar strong'))
   else if(g.place==='timeline'&&g.frame!=null&&!focus){
     const tick=locate('.timeline .ruler'),grid=tick?.closest<HTMLElement>('.lane-grid')
     to=point(tick,box,.5,head)
     if(tick&&grid&&to){
       const x=tick.getBoundingClientRect().left+Number(grid.dataset.pad)+Number(grid.dataset.px)*g.frame
       if(Math.abs(x-to.x)<(to.w||0)*.5)to.x=x
       else to=undefined
     }
   }else to=readPlace(g.place,g.asset,focus)
 }else if(g.clip||g.frame!=null){
   to=pos(item,g.point??(g.edge==='left'?.04:g.edge==='right'?.96:watch?.29:.46))
   if(to&&g.point!=null){to.y+=Math.max(0,(to.h||0)/2-4);to.w=1}
   if(!to&&g.frame!=null)to=focus&&!g.clip?label(lane):time(lane,g.frame)
 }else to=label(lane)
 if(!to)return
 let from=origin
 if(g.from!=null)from=time(g.fromLane?locate(attr('row',g.fromLane),root):lane,g.from)??from
 // On a custom layout a media panel might be folded. Start at the
 // real destination lane header; never aim into another panel.
 if(!from&&g.source&&lane)from=label(lane)
 const drag=!!from&&!!g.clip&&!!(g.asset||g.from!=null||watch||jr||g.source&&g.source!=='inspector')
 // Read only the visible clip's existing caption. Never decode media or copy a thumbnail.
 const hint=mode==='desk'&&drag&&item?(item.dataset.aiLabel||item.querySelector('.clip-title span')?.textContent||item.title.split(/[\n　]/,1)[0]):undefined
 return {to,from,drag,hint}
}

const reduce=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches
const move=(p:Pt,scale=1)=>'translate3d('+p.x.toFixed(1)+'px,'+p.y.toFixed(1)+'px,0) scale('+scale+')'
const at=(p:Pt,q:Pt,u:number,turn:number):Pt=>{
 const dx=q.x-p.x,dy=q.y-p.y
 const bend=Math.sin(Math.PI*u)*turn
 return {x:p.x+dx*u+dy*bend,y:p.y+dy*u-dx*bend}
}
const steps=[0,.09,.20,.34,.5,.66,.8,.91,1]
function path(from:Pt,to:Pt,turn:number,live=false){
 return (live?steps:[0,.18,.45,.72,1]).map(t=>({transform:move(at(from,to,t,turn),t===0||t===1?1:1.06),offset:t}))
}
// Fan out simultaneous pickups just enough to tell them apart. Bend toward
// the timeline on long drops, keeping every point inside the workspace.
function arc(from:Pt,to:Pt,order:number){
 const dx=to.x-from.x,dy=to.y-from.y,d=Math.hypot(dx,dy)
 if(d<75)return .015
 const direction=Math.abs(dx)>=Math.abs(dy)
   ?Math.sign(dx)*((from.y+to.y)/2<innerHeight*.69?-1:1)
   :Math.sign(dy)*((from.x+to.x)/2<innerWidth*.5?1:-1)
 let amount=Math.min(.085+(order*3%5)*.026,145/d)
 for(const t of steps){
   const p=at(from,to,t,direction*amount)
   if(p.x<1||p.x>innerWidth-1||p.y<1||p.y>innerHeight-1){amount*=.5}
 }
 return direction*amount
}
// One narrow gradient at the tip, rotated to the tangent of the same
// arc. No full-window canvas, per-frame JS or DOM samples of the path.
function streak(el:HTMLElement,from:Pt,to:Pt,turn:number,duration:number,delay:number,easing:string){
 const angle=Math.atan2(to.y-from.y,to.x-from.x)+Math.PI
 const length=Math.min(1,Math.hypot(to.x-from.x,to.y-from.y)/510)
 el.animate(steps.map(t=>{
   const a=angle-Math.atan(Math.PI*turn*Math.cos(Math.PI*t))
   const k=Math.min(1,5*t,1.9*(1-t))
   return {transform:'rotate('+a+'rad) scaleX('+k*length+')',opacity:Math.min(.8,k*1.8),offset:t}
 }),{duration,delay,easing})
}
type Slot={el:HTMLDivElement;order:number;tail?:HTMLElement;pickup?:HTMLElement;queue:Gesture[];last?:Pt;busy:boolean;timer:number;idle:number;until:number}
const glyph='<svg width="23" height="26" viewBox="0 0 24 27" fill="none"><path d="M2 2 21.2 10.5 12.7 13.5 9.4 23Z" stroke="#071318" stroke-opacity=".74" stroke-width="3" stroke-linejoin="round"/><path d="M2 2 21.2 10.5 12.7 13.5 9.4 23Z" fill="currentColor" stroke="#f5fffd" stroke-width="1.2" stroke-linejoin="round"/></svg>'
export class PointerEngine {
 private slots=new Map<string,Slot>()
 private halted=false
 private get live(){return (this.surface==='desk'||this.surface==='recut')&&this.mode==='multi'}
 constructor(readonly host:HTMLElement,private surface:Surface,readonly mode:StyleMode){}
 private make():Slot{
   const el=document.createElement('div')
   el.className='ai-nib';el.innerHTML='<i class="ai-carry"></i><i class="ai-splash"></i>'+glyph+'<span></span>'
   const slot:Slot={el,order:this.slots.size,busy:false,queue:[],timer:0,idle:0,until:0}
   if(this.live){
     slot.tail=document.createElement('i');slot.tail.className='ai-streak'
     el.prepend(slot.tail)
     slot.pickup=document.createElement('i');slot.pickup.className='ai-pickup'
     this.host.appendChild(slot.pickup)
   }
   this.host.appendChild(el)
   return slot
 }
 push(batch:Gesture[]){
   if(this.halted||this.mode==='off'||document.hidden||!this.host.isConnected)return
   const limit=this.surface==='journal'?3:this.surface==='watch'?2:9
   // Expired lanes must not permanently consume the ten simultaneous slots.
   if(this.live&&this.slots.size+batch.length>10){
     const now=performance.now()
     for(const [key,s] of this.slots)if(!s.busy&&!s.queue.length&&s.until<=now){
       clearTimeout(s.idle);s.el.remove();s.pickup?.remove();this.slots.delete(key)
     }
   }
   const reserved=new Set(this.slots.keys())
   const by=new Map<string,Gesture[]>()
   for(const g of batch){
     // Independent tracks may be active simultaneously. Reuse the id of
     // each lane for this playback, up to ten visible pointers in total.
     let key=this.mode==='one'?'main':g.role as string
     if(this.mode==='multi'&&g.lane&&(g.clip||this.live)){
       const token=g.role+'-'+g.lane
       if(reserved.has(token)||reserved.size<10)key=token
     }
     if(!reserved.has(key)&&reserved.size>=10){
       key=[...this.slots.keys(),...by.keys()].find(id=>id.startsWith(g.role))||[...by.keys(),...this.slots.keys()][0]
     }
     reserved.add(key)
     let q=by.get(key)
     if(!q){q=[];by.set(key,q)}
     q.push(g)
   }
   for(const [key,ops] of by){
     let slot=this.slots.get(key)
     if(!slot){slot=this.make();this.slots.set(key,slot)}
     const all=this.surface==='watch'?ops:slot.queue.concat(ops)
     // Batch commits can contain hundreds of changes. Keep a bounded,
     // representative subset on screen; Ctrl+J preserves the full history.
     slot.queue=all.length<=limit?all:Array.from({length:limit},(_,i)=>all[Math.round(i*(all.length-1)/(limit-1))])
     if(!slot.busy)this.next(slot)
   }
 }
 private next(slot:Slot){
   slot.busy=false
   if(this.halted||document.hidden||!this.host.isConnected){slot.queue=[];return}
   while(slot.queue.length){
     const g=slot.queue.shift()!,target=targetOf(g,this.surface)
     if(!target)continue
     slot.busy=true;this.fly(slot,g,target);return
   }
 }
 private fly(slot:Slot,g:Gesture,target:Target){
   const el=slot.el,watch=this.surface==='watch',fast=slot.queue.length>3
   clearTimeout(slot.idle)
   const quiet=reduce(),live=this.live&&!quiet,to=target.to
   const prev=slot.last&&performance.now()<slot.until?slot.last:undefined
   const from=quiet?to:target.from||prev||to
   const start=quiet?to:prev||from
   const dist=Math.hypot(to.x-from.x,to.y-from.y)
   const approach=quiet?0:Math.round(Math.min(175,Math.hypot(from.x-start.x,from.y-start.y)*.17))
   const grab=target.drag&&!quiet&&dist>24
   const duration=quiet||live&&dist<1?0:Math.round(live?clamp(dist*.32+135,142,fast?320:486):clamp(dist*.26+118,130,watch?395:fast?272:416))
   const hold=grab?(live?65+(slot.order%5)*13:63):0,travel=approach+hold+duration
   const color=hues[g.role]
   el.style.color=color;el.dataset.role=g.role;el.dataset.motion=grab?'drag':quiet?'mark':'tap'
   el.style.transform=move(start);el.style.opacity='1';el.classList.toggle('above',to.y>innerHeight-45)
   const note=el.querySelector('span')!
   note.textContent=g.title
   note.hidden=watch||this.surface==='journal'||this.mode==='multi'&&!!g.clip
   el.classList.toggle('leftward',to.x>innerWidth-125)
   const ring=el.querySelector<HTMLElement>('.ai-splash')!,ghost=el.querySelector<HTMLElement>('.ai-carry')!
   for(const a of el.getAnimations({subtree:true}))a.cancel()
   if(approach){
     const turn=live?arc(start,from,slot.order):-.07,easing='cubic-bezier(.2,.76,.38,1)'
     el.animate(path(start,from,turn,live),{duration:approach,easing,fill:'forwards'})
     if(live&&slot.tail&&approach>35)streak(slot.tail,start,from,turn,approach,0,easing)
   }
   delete ghost.dataset.hint
   if(grab){
     if(live&&slot.pickup){
       const mark=slot.pickup
       mark.style.color=color;mark.style.left=from.x+'px';mark.style.top=from.y+'px'
       mark.animate([{opacity:0,transform:'scale(1.08)'},{opacity:1,transform:'scale(.52)',offset:.3},{opacity:0,transform:'scale(1.33)'}],{duration:220,delay:approach})
       const brief=(target.hint||g.title).slice(0,48).replace(/\s+/g,' ').trim()
       ghost.dataset.hint=Array.from(brief).slice(0,12).join('')
       const side=from.x>innerWidth-130||to.x>innerWidth-130?'calc(-100% - 4px)':'11px'
       const badge=(scale:number)=>'translate('+side+',-21px) scale('+scale+')'
       ghost.animate([{opacity:0,transform:badge(.7)},{opacity:.94,transform:badge(1),offset:.24},{opacity:.9,transform:badge(1),offset:.73},{opacity:0,transform:badge(.73)}],{duration:hold+duration,delay:approach})
     }else{
       ghost.style.width=clamp((to.w||52)*.75,25,95)+'px'
       ghost.animate([{opacity:0,transform:'translate(-12px,-5px) scale(.6)'},{opacity:.87,offset:.18},{opacity:.92,offset:.86},{opacity:0,transform:'translate(-18px,-9px) scale(1)'}],{duration:hold+duration,delay:approach})
     }
     el.querySelector('svg')!.animate([{transform:'scale(1)'},{transform:'scale(.73)'},{transform:'scale(.92)'}],{duration:105,delay:approach})
   }
   if(!quiet){
     const turn=live?arc(from,to,slot.order):dist>100?.085:.02
     const easing=live?'cubic-bezier(.28,.48,.3,1)':'cubic-bezier(.26,.62,.29,1)'
     el.animate(path(from,to,turn,live),{duration,delay:approach+hold,easing,fill:'forwards'})
     if(live&&slot.tail&&dist>=65)streak(slot.tail,from,to,turn,duration,approach+hold,easing)
     el.querySelector('svg')!.animate([{transform:'scale(1)'},{transform:'scale(.7)',offset:.34},{transform:'scale(1.12)',offset:.79},{transform:'scale(1)'}],{duration:190,delay:travel})
   }
   ring.animate(quiet?[{opacity:1},{opacity:0}]:[{opacity:1,transform:'scale(.25)'},{opacity:.9,offset:.4},{opacity:0,transform:'scale(1.45)'}],{duration:quiet?270:330,delay:travel})
   if(g.clip&&to.w&&to.h&&to.w>=2&&to.left!=null&&to.top!=null){
     const glow=document.createElement('div')
     glow.className=live&&grab&&to.w>=13?'ai-contact ai-land':'ai-contact'
     Object.assign(glow.style,{color,left:to.left+'px',top:to.top+'px',width:to.w+'px',height:to.h+'px'})
     this.host.appendChild(glow)
     const a=glow.animate([{opacity:0},{opacity:.95,offset:.18},{opacity:.5,offset:.56},{opacity:0}],{delay:travel,duration:410})
     a.onfinish=a.oncancel=()=>glow.remove()
   }
   const idle=travel+(live?680:535)
   slot.last=to;slot.until=performance.now()+idle+175
   slot.timer=window.setTimeout(()=>this.next(slot),travel+(fast?96:143))
   slot.idle=window.setTimeout(()=>{
     if(!this.halted){
       el.style.opacity='0'
       el.animate([{opacity:1},{opacity:0}],{duration:165})
     }
   },idle)
 }
 clear(){
   for(const slot of this.slots.values()){clearTimeout(slot.timer);clearTimeout(slot.idle)}
   this.slots.clear()
   for(const a of this.host.getAnimations({subtree:true}))a.cancel()
   this.host.replaceChildren()
 }
 destroy(){this.halted=true;this.clear()}
}
