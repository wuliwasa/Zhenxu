import React from 'react'
import {use,state,set,setDraft,edit,useProject} from './store'
import {clock,useSpeed,useFrame} from './clock'
import {drag} from './common'
import {type Clip,type Asset,active,mediaBy,findClip,clamp} from '../core/model'
import {surface} from '../core/layers'
import {optical,lensPoint,valuesAt,type Optic} from '../core/optics'
import {opticMap,type XY} from '../core/optic-map'
export type Pick=NonNullable<typeof state.opticPick>
type Size={width:number;height:number}
export function OpticHandles(size:Size){
 const pick=use('opticPick')
 return pick?<Active {...size} pick={pick}/>:null
}
function Active({width,height,pick}:{pick:Pick}&Size){
 const running=useSpeed(),f=useFrame(),p=useProject(),s=active(p)
 const draft=use('draft'),selection=use('focus'),activeTab=use('inspectTab'),workspace=use('workspace'),side=use('right')
 if(running||!['edit','fx'].includes(workspace)||side!=='inspector'||activeTab!=='effects'||selection.length!==1||selection[0]!==pick.id)return null
 const located=findClip(s,pick.id)
 if(!located||located.track.locked||located.track.hidden||located.c.hidden||located.c.locked)return null
 const c=located.c,frame=f-c.start
 if(frame<0||frame>=c.len)return null
 const x=(draft?.id===c.id?draft:c).optics?.[pick.slot]
 if(!x||x.off||x.kind!==pick.kind||pick.mode==='mask'&&!x.local)return null
 const a=c.adjustment?surface(s.w,s.h):mediaBy(p,c.asset)
 if(!a)return null
 let map
 try{map=opticMap(s,c,a,frame,width,height)}catch{return null}
 if(!Number.isFinite(map.show(50,50)[0]))return null
 return <Overlay {...{width,height,map,c,a,x,pick,frame}}/>
}
function Overlay({width,height,map,c,a,x,pick,frame}:{map:ReturnType<typeof opticMap>;c:Clip;a:Asset;x:Optic;pick:Pick;frame:number}&Size){
 const values=valuesAt(x,frame),region=pick.mode==='mask'
 const z=region?values.length-6:1,ax=values[z],ay=values[z+1]
 const [cx,cy]=map.show(ax,ay)
 const rad=region?values[z+4]*Math.PI/180:0,co=Math.cos(rad),si=Math.sin(rad)
 const left=values[z+2]/2,top=values[z+3]/2,ratio=a.w/a.h
 const handle=(u:number,v:number)=>map.show(ax+co*u*left-si*v*top/ratio,ay+si*u*left*ratio+co*v*top)
 const ellipse=Math.abs(x.local||0)===1
 const path=(fraction:number)=>{
    const pairs=ellipse?Array.from({length:80},(_,j)=>[Math.cos(j*Math.PI/40),Math.sin(j*Math.PI/40)]):[[-1,-1],[1,-1],[1,1],[-1,1]]
    return pairs.map(([u,v],j)=>(j?'L':'M')+handle(fraction*u,fraction*v).join(' ')).join(' ')+'Z'
 }
 const round=(x:number)=>Math.round(x*10)/10
 const down=(e:React.PointerEvent<SVGElement>,kind='point')=>{
   if(e.button!==0)return
   e.stopPropagation()
   const box=(e.currentTarget.ownerSVGElement||e.currentTarget).getBoundingClientRect()
   let item:Optic[]|undefined
   const move=(ev:{clientX:number;clientY:number})=>{
      const [u,v]=map.grab((ev.clientX-box.left)/box.width*width,(ev.clientY-box.top)/box.height*height)
      if(!Number.isFinite(u+v))return
      let next:Optic=x
      if(kind==='point')next=lensPoint(lensPoint(x,z,frame,round(u)),z+1,frame,round(v))
      if(kind==='wide')next=lensPoint(x,z+2,frame,round(2*Math.abs((u-ax)*co+(v-ay)*si/ratio)))
      if(kind==='tall')next=lensPoint(x,z+3,frame,round(2*Math.abs((v-ay)*co-(u-ax)*si*ratio)))
      if(kind==='turn')next=lensPoint(x,z+4,frame,round(Math.atan2((u-ax)*ratio,ay-v)*180/Math.PI))
      item=c.optics!.map((y,i)=>i===pick.slot?next:y)
      setDraft({...c,optics:item})
   }
   if(kind==='point')move(e)
   drag(e,move,async(_,cancel)=>{
      if(!cancel&&item&&state.opticPick===pick)await edit(region?'移动特效区域':'移动镜头中心',{op:'set',id:c.id,patch:{optics:item}})
      setDraft()
   },'crosshair')
 }
 const hx=(u:number,v:number,kind:string,title:string)=>{
   const [a,b]=handle(u,v)
   return <circle key={kind} cx={a} cy={b} r={6} fill="var(--mint)" stroke="#102820" strokeWidth={2} onPointerDown={e=>down(e,kind)}><title>{title}</title></circle>
 }
 const up=handle(0,-1),turn=handle(0,-1-Math.min(1,44/Math.max(1,top*height/50)))
 return <div className="opt-grab" onDoubleClick={e=>e.stopPropagation()}>
   <svg aria-label={region?'画面内调整特效范围':'画面内移动镜头中心'} viewBox={`0 0 ${width} ${height}`} onPointerDown={down} onContextMenu={e=>{e.preventDefault();set({opticPick:undefined})}}>
     {region&&<g>
       <path fill="none" stroke="#0d1514b0" strokeWidth={3} d={path(1)}/>
       <path fill="none" stroke="var(--mint)" strokeWidth={1.4} d={path(1)}/>
       <path fill="none" stroke="white" strokeOpacity={.9} strokeDasharray="4 4" d={path(1-values[z+5]/100)}/>
       <path fill="none" stroke="var(--mint)" d={`M${up.join(' ')}L${turn.join(' ')}`}/>
       {hx(1,0,'wide','拖动宽度')}{hx(0,1,'tall','拖动高度')}
       <circle cx={turn[0]} cy={turn[1]} fill="#ffc97d" r={6} stroke="#382816" strokeWidth={2} onPointerDown={e=>down(e,'turn')}><title>拖动旋转</title></circle>
     </g>}
     <g transform={`translate(${cx} ${cy})`} pointerEvents="none">
       <circle r={10} fill="none" stroke="#152820be" strokeWidth={4}/><circle r={10} fill="none" stroke="white" strokeWidth={1.6}/>
       <path d="M-16 0h32 M0 -16v32" stroke="#152820" strokeWidth={3}/><path d="M-16 0h32 M0 -16v32" stroke="var(--mint)" strokeWidth={1.5}/>
     </g>
   </svg>
   <button type="button" title="结束画面内调整" onClick={()=>set({opticPick:undefined})}>{optical[x.kind].label} · {region?'范围':'中心'}　完成</button>
 </div>
}
