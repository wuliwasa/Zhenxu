
import assert from 'node:assert/strict'
import {sample,base,movingFixture} from './util'
import {ff} from '../desktop/system'
import {probe} from '../desktop/media'
import {analyzePath} from '../desktop/tracking'
import {type AnalysisPath,solvePath,followKeys,projectPoint,pointAt} from '../core/trackpoint'
import {active,makeClip,mainTrack,project,atKey} from '../core/model'
import {render} from '../desktop/render'
import {Job} from '../desktop/jobs'
import path from 'node:path'
async function test(){
 await sample()
 const file=await movingFixture()
 const a=await probe(file),p=project('跟踪验收',640,360,30)
 p.media=[a];const s=active(p),v=mainTrack(s,'video'),c=makeClip(a,0,30);v.clips.push(c)
 console.time('双向跟踪')
 const ref=60
 const center=(i:number)=>({x:(64+i*3+42)/640,y:(60+i+32)/360})
 const j=()=>new Job('track','跟踪',()=>{})
 const r=await analyzePath(p,c.id,ref,{...center(ref),w:94/640,h:74/360},15,j())
 console.timeEnd('双向跟踪')
 const points=r.path.points
 console.log(r.message,points[0],points.at(-1))
 assert.equal(r.path.missed,0)
 const max=Math.max(...points.map(q=>Math.hypot((q.x-center(q.f).x)*640,(q.y-center(q.f).y)*360)))
 console.log('位置偏差 px',max);assert(max<2.8)
 const tex=makeClip(undefined,0,30,{len:120,text:'目标',y:.2})
 tex.keys=followKeys(s,c,a,tex,r.path,'label',0,-.12,.04);s.tracks[0].clips.push(tex)
 const key=atKey(tex,39)
 assert(Math.abs(key.x-center(39).x)*640<3);assert(Math.abs(key.y-center(39).y+.12)*360<3)
 console.log('简化后关键帧',tex.keys.length)
 const out=await render(p,{format:'mp4',quality:'review',codec:'auto',qc:true,subs:true},base,j())
 assert.equal(out.report.frames,120);console.log('跟随标注渲染',out.file)
 const steady=followKeys(s,c,a,c,r.path,'lock',0,0,.04)
 const tracked={...c,keys:steady}
 for(const q of points){
   const locked=projectPoint(s,tracked,a,q)
   assert(Math.hypot((locked.x-center(ref).x)*640,(locked.y-center(ref).y)*360)<4)
 }
 const cancelled=j();cancelled.cancel()
 await assert.rejects(()=>analyzePath(p,c.id,ref,{...center(ref),w:.15,h:.2},10,cancelled))
 await assert.rejects(()=>analyzePath(p,c.id,ref,{x:.8,y:.1,w:.07,h:.07},10,j()),/选区太平坦/)
 console.log('跟踪、反向补点、特征锁定、停止和无特征保护通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
