
import {type Clip,type Key,type Project,type Sequence,atKey,mediaBy,clamp,assert} from './model'
import {controlledKey,localXY} from './control'
import {rigFrame,moveInView} from './rig'

export type LayerBox={cx:number;cy:number;w:number;h:number;r:number;id:string;t:'text'|'video';anchor:number}
export type Bounds={l:number;r:number;t:number;b:number}
export type Extent={w:number;h:number}
export type XY={x:number;y:number}
export type Mode='selection'|'frame'|'last'|'title'
export const arrangeOps={left:'左对齐',midX:'水平居中',right:'右对齐',top:'顶对齐',midY:'垂直居中',bottom:'底对齐',gapX:'水平等间距',gapY:'垂直等间距',evenX:'等分中心横坐标',evenY:'等分中心纵坐标',sizeX:'同宽',sizeY:'同高'}
export type Operation=keyof typeof arrangeOps
export type Delta={dx:number;dy:number;angle?:number;ratio?:number}
export type Lines={x:number[];y:number[]}
export type SnapFrame=Partial<XY>&{tagX?:string;tagY?:string}
export type GeoPatch=Partial<Pick<Key,'x'|'y'|'rotation'|'scale'>>
type Offset=XY&{ratio?:number;angle?:number}
// Coordinates are in program canvas pixels. A guide or a selection never mutates a media transform.
export function pointAt(box:LayerBox,u:number,v:number){
 const x=(u-box.anchor)*box.w,y=(v-.5)*box.h,co=Math.cos(box.r),sn=Math.sin(box.r)
 return {x:box.cx+co*x-sn*y,y:box.cy+sn*x+co*y}
}
export function corners(b:LayerBox){
 return [pointAt(b,0,0),pointAt(b,1,0),pointAt(b,1,1),pointAt(b,0,1)]
}
export function bounds(box:LayerBox):Bounds{
 const pts=corners(box),xs=pts.map(p=>p.x),ys=pts.map(p=>p.y)
 return {l:Math.min(...xs),r:Math.max(...xs),t:Math.min(...ys),b:Math.max(...ys)}
}
export function extentOf(boxes:LayerBox[]):Bounds{
 const a=boxes.map(bounds)
 return {l:Math.min(...a.map(p=>p.l)),r:Math.max(...a.map(p=>p.r)),t:Math.min(...a.map(p=>p.t)),b:Math.max(...a.map(p=>p.b))}
}
export function joint(boxes:LayerBox[]):LayerBox{
 assert(boxes.length>0,'当前帧没有可选图层')
 if(boxes.length===1)return boxes[0]
 const {l,r,t,b}=extentOf(boxes)
 return {cx:(l+r)/2,cy:(t+b)/2,w:r-l,h:b-t,r:0,anchor:.5,id:'',t:'video'}
}
export function inside(b:LayerBox,p:XY,edge=0){
 const dx=p.x-b.cx,dy=p.y-b.cy,ox=dx*Math.cos(b.r)+dy*Math.sin(b.r)+b.w*b.anchor,oy=-dx*Math.sin(b.r)+dy*Math.cos(b.r)+b.h*.5
 return ox>=-edge&&ox<=b.w+edge&&oy>=-edge&&oy<=b.h+edge
}
export function turnKnob(b:LayerBox,view:Extent,px:number){
 const margin=9*px
 const valid=(p:XY)=>p.x>=margin&&p.x<=view.w-margin&&p.y>=margin&&p.y<=view.h-margin
 for(const [u,v,du,dv] of [[.5,0,0,-1],[.5,1,0,1],[1,.5,1,0],[0,.5,-1,0]]){
   const from=pointAt(b,u,v),to=pointAt(b,u+du*24*px/Math.max(1,b.w),v+dv*24*px/Math.max(1,b.h))
   if(valid(to))return {from,to}
 }
 const from=pointAt(b,.5,0),to=pointAt(b,.5,25*px/Math.max(1,b.h))
 if(valid(to)&&b.h>60*px)return {from,to}
}
export function handles(boxes:LayerBox[],p:XY,view:Extent,px:number){
 if(!boxes.length)return
 const b=joint(boxes),rot=turnKnob(b,view,px)
 const dist=({x,y}:XY)=>Math.hypot(p.x-x,p.y-y)/px
 if(rot&&dist(rot.to)<9)return 'rotate'
 if(corners(b).some(c=>dist(c)<9))return 'scale'
}
export function arrange(boxes:LayerBox[],view:Extent,op:Operation,mode:Mode):Map<string,Delta>{
 assert(boxes.length>0,'请先在当前帧选择画面或文字')
 const result=new Map<string,Delta>()
 const list=boxes.map(b=>({id:b.id,a:bounds(b)}))
 const axisX=['left','midX','right','gapX','evenX','sizeX'].includes(op)
 const lo=(a:Bounds)=>axisX?a.l:a.t,hi=(a:Bounds)=>axisX?a.r:a.b
 const center=(a:Bounds)=>(lo(a)+hi(a))*.5
 const size=(a:Bounds)=>hi(a)-lo(a)
 const put=(id:string,d:number)=>{if(Math.abs(d)>.0001)result.set(id,{dx:axisX?d:0,dy:axisX?0:d})}
 const m=mode==='title'?.1:0
 const target=mode==='last'?list.at(-1)!.a:mode==='selection'&&boxes.length>1?extentOf(boxes):{l:m*view.w,r:(1-m)*view.w,t:m*view.h,b:(1-m)*view.h}
 if(op==='sizeX'||op==='sizeY'){
    assert(boxes.length>1,'同宽或同高需要至少两层')
    const ref=size(list.at(-1)!.a)
    assert(ref>1,'所选图层的基准边太短')
    for(const {id,a} of list){
      assert(size(a)>1,'所选图层尺寸太小')
      const ratio=ref/size(a),b=boxes.find(q=>q.id===id)!
      if(Math.abs(ratio-1)>.00001)result.set(id,{ratio,dx:(b.cx-(a.l+a.r)/2)*(ratio-1),dy:(b.cy-(a.t+a.b)/2)*(ratio-1)})
    }
 }else if(op.startsWith('gap')||op.startsWith('even')){
    assert(boxes.length>=3,'分布需要至少三层')
    const area=mode==='last'?extentOf(boxes):target
    list.sort((a,b)=>center(a.a)-center(b.a))
    const n=list.length-1
    if(op.startsWith('gap')){
      const step=(size(area)-list.reduce((sum,b)=>sum+size(b.a),0))/n
      let x=lo(area)
      for(const {id,a} of list){put(id,x-lo(a));x+=step+size(a)}
    }else{
      const a=lo(area)+size(list[0].a)*.5,b=hi(area)-size(list[n].a)*.5
      list.forEach(({id,a:r},i)=>put(id,a+(b-a)*i/n-center(r)))
    }
 }else{
    const position=op==='left'||op==='top'?lo:op==='right'||op==='bottom'?hi:center
    for(const {id,a} of list)put(id,position(target)-position(a))
 }
 return result
}
export function pinMove(a:Bounds,dx:number,dy:number,view:Extent,dist:number,lines:Lines,others:LayerBox[],edge:boolean){
 const result:SnapFrame={}
 const column=(start:number,stop:number,value:number,total:number,manual:number[],rest:[number,number][],axis:'x'|'y')=>{
   let error=dist,adjust=0,target:number|undefined,tag:string|undefined
   const attach=(guide:number,label:string)=>{
     for(const x of [(start+stop)*.5,start,stop]){
        const d=guide-x-value
        if(Math.abs(d)<error){error=Math.abs(d);adjust=d;target=guide;tag=label}
     }
   }
   for(const x of manual)attach(x*total,'参考线')
   for(const x of [.5,0,1])attach(x*total,x===.5?'中心':'画框')
   for(const [a,b] of rest){attach(a,'边缘');attach(b,'边缘');attach((a+b)/2,'中心')}
   if(edge)for(const x of [.05,.1,.9,.95])attach(x*total,'安全框')
   if(target!==undefined){result[axis]=target;result[axis==='x'?'tagX':'tagY']=tag}
   return value+adjust
 }
 const boxes=others.map(bounds)
 return {
   dx:column(a.l,a.r,dx,view.w,lines.x,boxes.map(b=>[b.l,b.r]),'x'),
   dy:column(a.t,a.b,dy,view.h,lines.y,boxes.map(b=>[b.t,b.b]),'y'),
   result
 }
}
export function groupMove(boxes:LayerBox[],pivot:XY,o:Offset){
 const co=Math.cos(o.angle||0)*(o.ratio||1),sn=Math.sin(o.angle||0)*(o.ratio||1)
 return new Map(boxes.map(b=>{
   const x=b.cx-pivot.x,y=b.cy-pivot.y
   return [b.id,{dx:o.x+co*x-sn*y-x,dy:o.y+sn*x+co*y-y,ratio:o.ratio,angle:o.angle}]
 }))
}
export function localPatch(p:Project,s:Sequence,c:Clip,frame:number,change:Delta,view:Extent):GeoPatch{
 const f=frame-c.start,k=atKey(c,f)
 const patch:GeoPatch={}
 if(change.ratio!=null&&Math.abs(1-change.ratio)>1e-7)patch.scale=clamp(k.scale*change.ratio,.02,12)
 if(change.angle!=null&&Math.abs(change.angle)>1e-7)patch.rotation=clamp(k.rotation+change.angle*180/Math.PI,-3600,3600)
 if(Math.abs(change.dx)+Math.abs(change.dy)>1e-6){
    const media=c.rig&&!c.rig.off&&mediaBy(p,c.asset)
    const base=media?rigFrame(s,c,media,f).k:controlledKey(s,c,f)
    const u=base.x+change.dx/view.w,v=base.y+change.dy/view.h
    const next=media?moveInView(s,{...c,...k,...patch,keys:[]},media,f,u,v):localXY(s,c,f,u,v)
    if(Math.abs(next.x-k.x)>1e-7)patch.x=next.x
    if(Math.abs(next.y-k.y)>1e-7)patch.y=next.y
 }
 return patch
}
