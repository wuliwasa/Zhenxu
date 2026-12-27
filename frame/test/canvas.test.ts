
import assert from 'node:assert/strict'
import {type LayerBox as Box,bounds,arrange,pinMove,groupMove,turnKnob,joint,inside,handles,localPatch,extentOf} from '../core/canvas-layout'
import {project,makeClip,active,atKey,newKey} from '../core/model'
import {join,idle,center,controlledKey} from '../core/control'
import {insertKey} from '../core/spline'
import {rigFrame,presetPath} from '../core/rig'
import {sample} from './util'
import {parseGoal,planEdit} from '../agent/cutter'
import {pictureBox} from '../agent/place'
import {track} from '../core/model'
import {layoutIntent} from '../core/layout-intent'
async function test(){
 const box=(id:string,cx:number,cy:number,w:number,h:number,r=0,anchor=.5):Box=>({id,t:'video',cx,cy,w,h,r,anchor})
 const a=box('a',130,200,50,60,Math.PI*.5),b=box('b',400,300,70,50,0,0),c=box('c',1000,500,140,80)
 const v={w:1280,h:720},list=[a,b,c]
 const near=(x:number,y:number,eps=1e-6)=>assert(Math.abs(x-y)<eps,x+' differs from '+y)
 const delta=(o:ReturnType<typeof arrange>,id:string)=>o.get(id)||{dx:0,dy:0}
 const apply=(o:ReturnType<typeof arrange>)=>list.map(x=>{
   const d=o.get(x.id),q=d?.ratio||1
   return d?{...x,cx:x.cx+d.dx,cy:x.cy+d.dy,w:x.w*q,h:x.h*q,r:x.r+(d.angle||0)}:x
 })
 near(bounds(a).l,100);near(bounds(b).r,470)
 assert(inside(b,{x:468,y:300})&&!inside(b,{x:399,y:303}))
 const group=joint(list),knob=turnKnob(group,v,1)!
 assert.equal(handles(list,knob.to,v,1),'rotate')
 assert.equal(handles(list,{x:100,y:175},v,1),'scale')
 near(delta(arrange(list,v,'left','title'),'b').dx,-272)
 near(delta(arrange(list,v,'bottom','last'),'a').dy,315)
 near(delta(arrange([a],v,'midX','selection'),'a').dx,510)
 const equal=apply(arrange(list,v,'gapX','selection')).map(bounds)
 near(equal[0].l,100);near(equal[2].r,1070);near(equal[1].l-equal[0].r,equal[2].l-equal[1].r)
 const w=apply(arrange(list,v,'sizeX','last')).map(bounds)
 w.forEach((q,i)=>{near(q.r-q.l,140);const before=bounds(list[i]);near(q.r+q.l,before.l+before.r)})
 const target=pinMove(extentOf(list),55,-20,v,6,{x:[.125],y:[.22]},[],false)
 near(target.dx,55);near(target.dy,.22*720-175);near(target.result.x!,640)
 const manual=pinMove(extentOf(list),59,0,v,6,{x:[.125],y:[]},[],false)
 near(manual.dx,60);near(manual.result.x!,160)
 const group2=apply(groupMove(list,{x:group.cx,y:group.cy},{x:20,y:0,angle:Math.PI*.5,ratio:.7}))
 group2.forEach((q,i)=>{near(q.cx,group.cx+20-(list[i].cy-group.cy)*.7);near(q.cy,group.cy+(list[i].cx-group.cx)*.7)})
 const p=project('多层对齐',1280,720,30),s=active(p)
 const m=(await sample())[0];p.media=[m]
 const layer=makeClip(m,0,30,{len:60,scale:.16,x:.42,y:.55})
 const q=idle(60)
 q.poses=[{...center(),x:.05,y:-.07,scale:1.06,rotation:17},{...center(59),x:.01,y:.04,rotation:-39,scale:.91}]
 layer.bindings=[join(layer,q,0)]
 layer.keys=[newKey(layer,0),{...newKey(layer,59),rotation:21,x:.55}]
 const offset={dx:-39,dy:21,angle:Math.PI/18,ratio:1.2}
 let err=0
 for(const camera of [0,1,2,3,4,5,6,7,8]){
   const item=camera?{...layer,rig:{distance:.05,rate:1,offset:0,soft:0,enlarge:1,path:presetPath(60,camera)}}:layer
   for(let f=0;f<60;f++){
     const k=rigFrame(s,item,m,f).k
     const changes=localPatch(p,s,item,f,offset,v)
     const next={...item,keys:insertKey(item,f,changes)}
     const x=rigFrame(s,next,m,f).k
     err=Math.max(err,Math.hypot((x.x-k.x)*s.w-offset.dx,(x.y-k.y)*s.h-offset.dy))
     near(x.rotation,k.rotation+10)
     if(!camera)near(x.scale,k.scale*1.2)
   }
 }
 console.log('相机及控制层 540 个取样最大位置偏差',err,'像素')
 assert(err<.03)
 assert(!layoutIntent('将主画面与音轨对齐'))
 assert(!layoutIntent('跟随人物让主体居中',true))
 const origin=project('助手排版',640,360,30),src=active(origin)
 origin.media=[m]
 const items=[makeClip(m,0,30,{x:.12,y:.4,scale:.15,len:60}),makeClip(m,0,30,{x:.31,y:.57,scale:.23,len:60}),makeClip(undefined,0,30,{x:.8,y:.7,len:60,text:'分镜 1'})]
 items[0].keys=[newKey(items[0],0),newKey(items[0],59)]
 const extra=makeClip(undefined,0,30,{x:.57,y:.23,len:60,text:'不改动'})
 for(const x of items.concat(extra)){
    const t=track(x.type,'测试')
    t.clips.push(x);src.tracks.unshift(t)
 }
 const spec=parseGoal({mode:'auto',ids:[],prompt:'按画框把选中图层垂直居中，水平等间距分布，保持原声。',frame:29,selected:items.map(x=>x.id)},src)
 assert.equal(spec.mode,'edit')
 const draft=await planEdit(origin,spec),d=draft.s
 const out=d.tracks.flatMap(t=>t.clips).reverse()
 assert.equal(out[3].x,extra.x)
 const areas=out.slice(0,3).map(c=>bounds(pictureBox(origin,d,c,29)))
 for(const b of areas)near((b.t+b.b)/2,180,.01)
 near(areas[0].l,0);near(areas[2].r,640)
 near(areas[1].l-areas[0].r,areas[2].l-areas[1].r,.02)
 assert.equal(out[0].keys.length,3)
 near(atKey(out[0],0).x,items[0].x)
 near(items[0].x,.12)
 assert.equal(draft.picked.size,3)
 console.log('助手处理跨轨图文',draft.notes)
 await assert.rejects(()=>planEdit(origin,{...spec,range:[3,55]}),/入出点/)
 items[2].locked=true
 await assert.rejects(()=>planEdit(origin,spec),/锁定/)
 console.log('对齐、安全框、吸附、等间距、旋转、左锚点与锁定比例缩放通过')
}
void test()
