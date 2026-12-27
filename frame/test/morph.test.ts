
import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {root,setup} from './util'
import {active,project,uid} from '../core/model'
import {type Vector,vector,knot,validStage,retimeLayer,pose} from '../core/stage'
import {shapeAt,shapeChange,deleteVertex,reverseVertices,splitVertex,moveShapeKey,setShapeKey,nearestSpan,removeShapeKey,pathPoint,bezierOutline} from '../core/morph'
import {graphemes,lettering,makeLine,revealLetter,validLettering} from '../core/path-type'
import {preset,presetNames} from '../core/stage-presets'
import {buildVisual,artOps} from '../desktop/stage'
import {ff} from '../desktop/system'
import {render} from '../desktop/render'
import {apply} from '../core/edit'
import {Job} from '../desktop/jobs'
import {layout,collectArt} from '../agent/art'

async function test(){
 setup()
 const w=640,h=360,frames=61,fps=30
 const box={w,h,frames,fps},d=preset('polyMorph',box)
 for(const name of presetNames)for(const n of [2,17,120]){
    const result=preset(name,{...box,frames:n})
    assert(validStage(result),name+' '+n)
 }
 const v=d.layers[0] as Vector
 assert(validStage(d))
 const keyed={...v,...setShapeKey(v,12)}
 let drift=0,split=0
 for(let f=0;f<=60;f+=.25){
   const a=shapeAt(v,f),b=shapeAt(keyed,f)
   for(let i=0;i<a.knots.length;i++){
      for(const k of ['x','y','ax','ay','bx','by'] as const)drift=Math.max(drift,Math.abs(a.knots[i][k]-b.knots[i][k]))
   }
 }
 assert(drift<1e-10)
 for(let j=0;j<4;j++){
    const target=.389
    const add={...v,...splitVertex(v,j,target)}
    assert.equal(add.knots.length,5)
    assert(add.morph!.every(m=>m.knots.length===5))
    for(let f=0;f<=60;f++){
      const a=shapeAt(v,f).knots,b=shapeAt(add,f).knots
      for(let t=0;t<=1;t+=.01){
        const o=pathPoint(a[j],a[(j+1)%4],t)
        const g=t<=target?pathPoint(b[j],b[j+1],t/target):pathPoint(b[j+1],b[(j+2)%5],(t-target)/(1-target))
        split=Math.max(split,Math.hypot(o.x-g.x,o.y-g.y)*8192)
      }
    }
    assert.equal(deleteVertex(add,j+1).knots.length,4)
 }
 assert(split<1e-8)
 console.log('分段缓动插帧误差',drift,'闭合曲线补点 8K 设计像素误差',split)
 const q=shapeAt(v,13).knots,p=pathPoint(q[2],q[3],.258)
 const snap=nearestSpan(v,13,p.x,p.y)
 assert.equal(snap.i,2);assert(snap.distance<.001)
 assert.deepEqual(reverseVertices({...v,...reverseVertices(v)}).knots,v.knots)
 const one={...v,...shapeChange(v,5,0,{x:.88})}
 assert.equal(shapeAt(one,5).knots[0].x,.88)
 assert.equal(shapeAt(one,0).knots[0].x,.5)
 assert.equal(moveShapeKey(one,5,9).morph![1].f,9)
 assert.equal(removeShapeKey(one,5).morph!.length,4)
 const ht=retimeLayer(one,121) as Vector
 assert.equal(ht.morph![1].f,10)
 assert.equal(ht.morph!.at(-1)!.f,120)
 const bad=[{...v,morph:[]},{...v,morph:[{f:1,knots:v.knots.slice(1)}]},{...v,morph:[{f:frames,knots:v.knots}]},{...v,morph:[{f:0,knots:[knot(Infinity,3),...v.knots.slice(1)]}]}]
 for(const layer of bad)assert(!validStage({...d,layers:[layer]}))
 for(const glyph of ['star','ellipse','poly','line','rect'] as const){
    const x=vector(61,glyph),out=bezierOutline(x)
    assert.equal(out.glyph,'path');assert(out.knots!.length>=2)
    assert(validStage({...d,layers:[{...x,...out}]}))
 }
 assert.equal(graphemes('你👩‍🚀á').length,3)
 assert(!validLettering(lettering('x',{font:'a;b' as any})))
 assert(!validLettering(lettering('x'.repeat(257))))
 const data=lettering('画面',{size:100,gap:10})
 const line=makeLine(data,105,false,()=>100)
 assert.equal(line.scale,.5)
 assert.equal(line.glyphs[0].offset,-27.5)
 assert.equal(revealLetter(data,1,2,0,.5),.15625)
 const pr=project('路径文字',w,h,fps)
 const a=collectArt('在片头加弧形标题“不要停，第三秒”，蓝色，字体用霞鹜文楷，保留原声',30)
 assert.equal(a.art.length,1);assert.deepEqual(a.art[0].kinds,['bend'])
 const title=layout(a.art[0],active(pr),frames)
 const ink=title.layers[0] as Vector
 assert.equal(ink.lettering?.text,'不要停，第三秒')
 assert.equal(ink.lettering.fill,'#5295ff')
 assert.equal(ink.lettering.font,'LXGW WenKai')
 assert(!a.art[0].text.includes('3秒'))
 const b=collectArt('全片添加环绕文字，写上“绕圈，最后一章！”，保留原声',30)
 assert.equal(b.art[0].copy,'绕圈，最后一章！')
 assert.equal(collectArt('不要添加环绕文字“方圆变形”',30).art.length,0)
 assert.throws(()=>layout(collectArt('添加环绕文字',30).art[0],active(pr),frames),/引号/)
 const dir=path.join(root,'变形-'+uid())
 await fs.mkdir(dir,{recursive:true})
 const trans=await buildVisual(path.join(dir,'曲线.zxproj'),title,new AbortController().signal,()=>{},()=>{})
 const current=apply(pr,[{op:'import',media:[trans]},...artOps(pr,trans,0)],'本机','弧形',true,true).p
 const out=await render(current,{format:'mov',quality:'master',codec:'prores4444',subs:true,qc:true,alpha:true},dir,new Job('export','路径文字',()=>{}))
 let ref:number[]=[]
 for(const clip of [trans.path,out.file]){
    const {stdout}=await ff(['-i',clip,'-vf','alphaextract,format=gray','-pix_fmt','gray','-f','rawvideo','pipe:1'])
    assert.equal(stdout.length,w*h*frames)
    const masses=Array.from({length:frames},(_,i)=>stdout.subarray(i*w*h,(i+1)*w*h).reduce((a,b)=>a+b,0)/255)
    console.log('标题透明面积',masses.filter((_,i)=>i%10===0).map(Math.round))
    assert.equal(masses[0],0);assert.equal(masses[60],0);assert(masses[30]>1200)
    assert(masses[7]<masses[20]);assert(masses[31]===masses[32])
    if(ref.length){
       const max=Math.max(...masses.map((m,i)=>Math.abs(m-ref[i])/Math.max(10,m)))
       console.log('透明度积分差',max)
       assert(max<.025)
    }else ref=masses
 }
 const shape=await buildVisual(path.join(dir,'曲线.zxproj'),d,new AbortController().signal,()=>{},()=>{})
 const raw=await ff(['-i',shape.path,'-vf','alphaextract,format=gray','-pix_fmt','gray','-f','rawvideo','pipe:1'])
 const area=(i:number)=>raw.stdout.subarray(i*w*h,(i+1)*w*h).reduce((a,b)=>a+b,0)/255
 const ratio=area(30)/area(0),ideal=Math.PI*.5*(1.15/.75)**2
 console.log('方圆面积比',ratio,'理论值',ideal)
 assert(Math.abs(ratio-ideal)<.01);assert(Math.abs(area(60)-area(0))<2)
 console.log('弧形文字、逐字动画、时间伸缩、形状关键帧及透明成片通过')
}
void test()
