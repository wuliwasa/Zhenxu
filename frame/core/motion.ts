
import {pack,unpack} from './spline'
import {valuesAt} from './optics'
import {maskAt} from './mask'
import {Clip,Project,Sequence,Track,makeClip,atKey,frameAt,clamp,assert,mediaBy,active,end,uid,findClip,Key,curveNames, type Ease} from './model'
import {patterns,type Pattern} from './reveal'
export type Transition=Pattern|'fade'|'wipe'|'slide'|'zoom'|'circle'|'diagonal'|'open'
export const transitionNames:Record<Transition,string>={fade:'交叉溶解',wipe:'水平擦除',slide:'推入',zoom:'缩放淡化',circle:'圆形展开',diagonal:'斜向擦除',open:'中间展开',...patterns}
export const moves={
  push:'缓慢推进',pull:'镜头拉远',pan:'向右摇移',rise:'向上浮现',pop:'弹性入场',spin:'旋转入场',drift:'漂向左侧',vanish:'缩小退场',tilt:'轻微倾斜',bounce:'轻弹',zoomPunch:'快速推近',shake:'镜头震动'
}
export type Move=keyof typeof moves
export function animate(c:Clip,mode:Move,seconds:number,fps:number,amplitude=1){
 const {arcs,anchors,...base}=atKey(c,0),last=c.len-1
 const frames=Math.max(1,Math.min(seconds>0?Math.round(seconds*fps):last,last))
 const output=new Map<number,Key>()
 const add=(percent:number,patch:Partial<Key>,ease:Ease|undefined=[0,1],start=0)=>{
   const f=clamp(Math.round(start+percent*frames),0,last)
   const k:Key={...base,f,ease,...patch}
   k.scale=clamp(k.scale,.02,12);k.x=clamp(k.x,-3,4);k.y=clamp(k.y,-3,4);k.rotation=clamp(k.rotation,-3600,3600)
   output.set(k.f,k)
 }
 const {x,y,scale:z,rotation:r}=base,a=amplitude
 add(0,{})
 switch(mode){
   case 'push':add(1,{scale:z*(1+.18*a)});break
   case 'pull':add(0,{scale:z*(1+.23*a)});add(1,{});break
   case 'pan':add(0,{x:x-.07*a,scale:z*(1+.18*a)});add(1,{x:x+.07*a,scale:z*(1+.18*a)});break
   case 'drift':add(0,{x:x+.06*a,scale:z*(1+.14*a)});add(1,{x:x-.06*a,scale:z*(1+.22*a)});break
   case 'rise':add(0,{y:y+.15*a,opacity:0},[.75,1]);add(1,{});break
   case 'spin':add(0,{rotation:r-65*a,scale:z*.45,opacity:0},[.75,1]);add(1,{});break
   case 'pop':add(0,{scale:z*.6,opacity:0},[.6,1]);add(.48,{scale:z*(1+.12*a)});add(.75,{scale:z*.965});add(1,{});break
   case 'bounce':add(0,{y:y-.26*a,opacity:0},[.08,.45]);add(.55,{y:y+.012*a});add(.76,{y:y-.06*a});add(1,{});break
   case 'tilt':add(0,{rotation:r-a*2.5,scale:z*(1+.1*a)});add(1,{rotation:r+a*2.5,scale:z*(1+.1*a)});break
   case 'zoomPunch':add(.33,{scale:z*(1+.3*a)});add(.87,{scale:z*(1+.22*a)});add(1,{});break
   case 'shake':
     for(let i=0;i<=Math.min(14,frames);i++){
       const pct=i/Math.min(14,frames),e=a*(1-pct)
       add(pct,{x:x+Math.sin(i*2.7)*.015*e,y:y+Math.cos(i*1.83)*.024*e,rotation:r+Math.sin(i*2.1)*2*e,scale:z*(1+.115*e)},[.33,.67])
     }
     break
   case 'vanish':add(0,{},[.14,.38],last-frames);add(1,{scale:z*.48,opacity:0},undefined,last-frames);break
 }
 const keys=[...output.values()].sort((a,b)=>a.f-b.f)
 if(c.keys.some(k=>k.arcs?.db||k.db!==base.db)){
   const lanes=unpack({...c,keys});lanes.db=unpack(c).db
   return pack(c,lanes)
 }
 return keys
}
export function handles(p:Project,s:Sequence,l:Clip,r:Clip,n:number){
 const la=mediaBy(p,l.asset),ra=mediaBy(p,r.asset)
 const after=!la||la.kind==='image'||l.freeze?n:Math.max(0,Math.floor((la.duration-l.offset)*s.fps/l.speed+.000001)-l.len)
 const before=!ra||ra.kind==='image'||r.freeze?n:Math.floor(r.offset*s.fps/r.speed+.000001)
 const minEnd=Math.min(n,after),minStart=Math.min(n,before)
 const left=Math.min(minEnd,Math.max(Math.ceil(n/2),n-minStart))
 const right=Math.min(n-left,minStart)
 return {left,right,possible:left+right>=n,available:Math.min(l.len-1,r.len-1,minEnd+minStart)}
}
export function frozen(c:Clip,at:number,len:number,s:Sequence){
 const f=clamp(at,c.start,end(c)-1)
 const {ease,f:_f,anchors,arcs,...pos}=atKey(c,f-c.start)
 const m=maskAt(c.mask,f-c.start)
 const mask={...m,path:undefined,x:clamp(m.x,0,1),y:clamp(m.y,0,1)}
 const optics=c.optics?.map(x=>({...x,at:x.fixed?x.at:x.at+f-c.start,fixed:true,v:valuesAt(x,f-c.start),colors:[...x.colors],keys:undefined}))
 return {...structuredClone(c),...pos,mask,optics,id:uid(),group:undefined,offset:frameAt(c,f,s.fps),freeze:true,speed:1,start:f,len,muted:true,fadeIn:0,fadeOut:0,audioIn:0,audioOut:0,keys:[] as Key[],name:'定格 · '+c.name.slice(0,365)}
}
