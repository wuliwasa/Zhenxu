import {type Sequence,type Track,type Clip,type Key,track,assert,end,uid,clamp,atKey,sorted} from './model'
import type {sliceClip} from './edit'

export const accents={push:'细节推近',panel:'斜切分屏',echo:'动作留影'}
export type Accent=keyof typeof accents
export type AccentOp={op:'accent';kind:Accent;id:string;start:number;len:number;x?:number;y?:number;strength?:number}
const lanes:Record<Accent,string>={push:'细节特写',panel:'分屏特写',echo:'动作留影'}
const paint:Record<Accent,string>={push:'#247b87',panel:'#936944',echo:'#575aa1'}
export function usableForAccent(t:Track,c:Clip){
 return t.type==='video'&&!t.locked&&!t.hidden&&!t.matte&&t.cam==null&&c.type==='video'&&!c.audioOnly&&!c.locked&&!c.hidden&&
  !!c.asset&&!c.adjustment&&!c.freeze&&!c.repair&&!c.bindings?.length&&!c.rig&&!c.pins?.length&&!c.roto?.length&&
  !c.steady&&!c.keyer?.enabled&&c.mask.shape==='none'&&(!c.blend||c.blend==='normal')&&c.opacity>.7
}
export function checkAccent(op:any):asserts op is AccentOp{
 assert(op&&op.op==='accent'&&Object.keys(op).every(k=>['op','kind','id','start','len','x','y','strength'].includes(k))&&
   typeof op.id==='string'&&typeof op.kind==='string'&&Object.hasOwn(accents,op.kind),'分层镜头需要源片段和有效的镜头类型')
 assert(Number.isSafeInteger(op.start)&&op.start>=0&&Number.isSafeInteger(op.len)&&op.len>=4,'分层镜头至少需要 4 帧')
 for(const v of [op.x,op.y,op.strength])assert(v===undefined||Number.isFinite(v)&&v>=0&&v<=100,'关注点和镜头力度应在 0 至 100 之间')
}
/** Sample only the host shot. Echo can look back a few frames but cannot
 * cross the detected scene boundary, a cut, a blocker or a selected range. */
export function createAccent(s:Sequence,t:Track,base:Clip,op:AccentOp,cut:typeof sliceClip,floor=base.start){
 checkAccent(op)
 const {start,len,kind}=op
 assert(base.id===op.id&&usableForAccent(t,base),'请指定解锁、可见、未套用遮罩或绑定的普通画面片段')
 assert(start>=base.start&&start+len<=end(base)&&len<=Math.ceil(s.fps*12),'分层镜头需在原片段内，长度不超过 12 秒')
 const lag=kind==='echo'?Math.max(0,Math.min(start-Math.max(base.start,floor),Math.max(1,Math.round(s.fps*.08)))):0
 const out=cut(base,start-lag,start-lag+len,s.fps,uid())
 out.start=start
 out.muted=true;out.name=accents[kind]+' · '+base.name.slice(0,90);out.color=paint[kind]
 delete out.group;delete out.joinTo;delete out.seam;delete out.wipeIn;delete out.wipeOut
 out.fadeIn=out.fadeOut=0;out.inFx=out.outFx='none'
 const x=(op.x??50)/100,y=(op.y??50)/100,power=(op.strength??50)/100
 // A deliberately limited displacement keeps the original framing at the edges.
 const points=new Set([0,Math.round((len-1)*.24),Math.round((len-1)*.74),len-1])
 for(const k of out.keys)if(points.size<1000)points.add(k.f)
 const right=x<.5,sign=right?1:-1
 const focus=clamp(x,.2,.8),magnify=1.42+power*.37
 if(kind==='panel'){
   // Reframe the selected feature into the open side of the split.
   const mid=focus-sign*.21/magnify,tilt=(s.w<s.h?.072:.049)/magnify
   out.mask={shape:'poly',x:.5,y:.5,w:1,h:1,inverse:false,feather:.001,
     points:right?[[mid+tilt,0],[1,0],[1,1],[mid-tilt,1]]:[[0,0],[mid+tilt,0],[mid-tilt,1],[0,1]]}
 }
 if(kind==='echo'){
   out.blend='screen'
   out.blur=clamp(base.blur+1.1,0,50)
 }
 out.keys=[...points].sort((a,b)=>a-b).map((f):Key=>{
   const k=atKey(base,start-lag-base.start+f),u=f/(len-1)
   const rise=1-Math.pow(1-u,3)
   const edge=Math.min(1,u*5,(1-u)*5)
   const peak=kind==='echo'?(.23+.32*power)*Math.min(1,u*5)*Math.pow(1-u,1.5):kind==='panel'?edge:Math.min(1,(1-u)*4)
   const zoom=kind==='push'?1+(.09+.27*power)*(.48+.52*rise):kind==='panel'?magnify+.04*rise:1+(.12+.22*power)*rise
   const sx=kind==='panel'?sign*(.29+.19*(1-edge))+(.5-focus)*zoom:(.5-x)*(zoom-1)
   const sy=(.5-y)*(zoom-1)
   return {f,x:clamp(.5+(k.x-.5)*zoom+sx,-3,4),y:clamp(.5+(k.y-.5)*zoom+sy,-3,4),
     scale:clamp(k.scale*zoom,.02,12),rotation:k.rotation,db:k.db,opacity:clamp(k.opacity*peak,0,1),ease:[.25,.95]}
 })
 const first=out.keys[0]
 out.x=first.x;out.y=first.y;out.scale=first.scale;out.opacity=first.opacity
 out.note='分层精剪 · '+accents[kind]+(lag?' · 回取 '+lag+' 帧':'')+' · 源片段 '+base.name.slice(0,150)+' · 关注点 '+Math.round(x*100)+'%, '+Math.round(y*100)+'%'
 return out
}
// A very narrow, opaque strip follows the same transform as the split.
// This uses ordinary clips, masks and grouping in both preview and export.
function divider(s:Sequence,lane:Track,panel:Clip){
 const pts=panel.mask.points!
 const [a,b]=pts[0][0]===0?[pts[1][0],pts[2][0]]:[pts[0][0],pts[3][0]]
 const d=clamp(3.5/s.w,.0018,.005)
 let row=s.tracks[s.tracks.indexOf(lane)+1]
 if(!row||row.name!=='分屏边线'||row.hidden||row.locked||row.matte||row.cam!=null||row.type!=='video'||
    !row.clips.every(k=>!k.locked&&k.note==='分层精剪 · 分屏边线'&&(end(k)<=panel.start||k.start>=end(panel)))){
   assert(s.tracks.length<128,'没有空余轨道放置分屏边线')
   row=track('video','分屏边线')
   s.tracks.splice(s.tracks.indexOf(lane)+1,0,row)
 }
 panel.group=uid()
 const bar=structuredClone(panel)
 bar.id=uid();bar.name='分屏边线';bar.note='分层精剪 · 分屏边线';bar.color='#435166'
 bar.mask.points=[[a-d,0],[a+d,0],[b+d,1],[b-d,1]]
 bar.effects=[{kind:'cover',amount:1},{kind:'negative',amount:.82}];bar.blur=0
 delete bar.grade;delete bar.optics;delete bar.shutter
 row.clips.push(bar);sorted(row.clips)
 return bar
}
/** Only merge non-overlapping shots into a dedicated lane owned by this pass. */
export function placeAccent(s:Sequence,c:Clip,kind:Accent,owned?:Map<Accent,Track>){
 let lane=owned?.get(kind)
 const first=s.tracks.findIndex(t=>t.type==='video')
 const top=s.tracks[first]
 if(!owned&&top?.name===lanes[kind]&&!top.locked&&!top.hidden&&!top.matte&&top.cam==null&&top.clips.length&&
    top.clips.every(k=>k.note?.startsWith('分层精剪 · ')&&!k.locked&&(end(k)<=c.start||k.start>=end(c))))lane=top
 if(!lane){
   assert(s.tracks.length<128,'轨道已满，请整理后再分层')
   lane=track('video',lanes[kind]);owned?.set(kind,lane)
   s.tracks.splice(first<0?0:first,0,lane)
 }
 assert(lane.clips.every(k=>end(k)<=c.start||k.start>=end(c)),'同轨分层镜头请错开时间')
 lane.clips.push(c);sorted(lane.clips)
 return kind==='panel'?divider(s,lane,c):undefined
}
