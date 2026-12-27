import assert from 'node:assert/strict'
import {project,type JobSpec} from '../core/model'
import {checkWorld,type WorldResult} from '../core/world'
import {fieldStyles} from '../core/field3d'
import {hasWorld} from '../agent/world-hint'
import {decodeScene,composeScene,gradeScene} from '../agent/world-command'
import {orderPreview} from '../agent/director'
import {setup} from './util'

function main(){
 setup()
 const prompt='加三维标题「三维花瓣 → 不要导出」，用粒子汇聚，持续 18 帧，粒子数量 6200，随机种子 17，透明背景，粒子颜色 #9fc9ee，粒子时长 0.55 秒，粒子自转 95，运动时长 0.55 秒，沿法线 40%，水平风力 -58，完整入画并复检，导出。'
 const p=project('粒子',1920,1080,30)
 const spec:JobSpec={prompt,ids:[],mode:'auto',export:true,faceCheck:false,useAI:false,captions:false}
 const plan=orderPreview(p,spec)
 assert.equal(plan.modeLabel,'三维粒子')
 assert(plan.export)
 assert(plan.summary.includes('星河汇聚'))
 assert.equal(decodeScene('添加字幕「粒子汇聚」'),undefined)
 assert(!hasWorld('加一些雪花'))
 assert(!hasWorld('添加粒子特效'))
 assert.throws(()=>decodeScene('加三维粒子汇聚'),/引号/)
 const req=decodeScene(prompt)!
 const d=composeScene(req,1920,1080,30,18)
 assert.equal(d.frames,18)
 assert.equal(d.nodes[0].text!.text,'三维花瓣 → 不要导出')
 const f=d.nodes[1].field!
 assert.equal(f.mode,'gather')
 assert.equal(f.seed,17);assert.equal(f.count,6200)
 assert.equal(f.start,'#9fc9ee')
 assert.equal(f.spin,95);assert.equal(f.life,.55)
 assert.equal(f.radial,.40);assert.equal(f.wind,-58)
 assert.equal(f.source,d.nodes[0].id)
 assert.notEqual(d.nodes[0].keys.at(-1)!.ry,95)
 assert.notEqual(d.nodes[0].material.front,'#9fc9ee')
 const sample=(edges:number,coverage:number):WorldResult=>({ms:5,samples:1,triangles:5000,checks:[{frame:0,edges,box:[],coverage,brightness:.3}]})
 const pass=gradeScene(d,{...sample(42,.49),solidChecks:sample(0,.19).checks},req)
 assert(!pass.fix&&!pass.clipped&&!pass.blank)
 assert(gradeScene(d,{...sample(42,.49),solidChecks:sample(2,.19).checks},req).fix)
 assert(gradeScene(d,{...sample(42,.49),solidChecks:sample(0,0).checks},req).blank)
 const change=(text:string,doc=d)=>composeScene(decodeScene('修改选中三维合成，'+text)!,1920,1080,30,18,doc)
 const v2=change('改为粒子解体，从右到左，粒子总数 5200，随机种子 18，4 次采样，开启运动模糊')
 const fly=v2.nodes[1].field!
 assert.equal(fly.count,5200)
 assert.equal(fly.order,'right')
 assert.equal(fly.mode,'scatter')
 assert.equal(v2.nodes.length,2)
 assert.equal(v2.samples,4)
 const dust=change('新增一层三维粒子浮光微尘，从第1个物体发射',v2)
 assert.equal(dust.nodes[2].field!.source,dust.nodes[0].id)
 assert.equal(dust.nodes[2].field!.zone,'surface')
 assert.throws(()=>change('三维粒子，脱离发射器',v2),/需要跟随/)
 const v3=change('添加一层三维粒子春风花瓣，脱离发射器，关闭预热，开地面碰撞，重力 920，发射速度 301',v2)
 const petals=v3.nodes[2].field!
 assert(petals.bounce&&!petals.prefill)
 assert.equal(petals.space,'free');assert.equal(petals.lift,-920)
 assert.equal(petals.speed,301)
 assert.equal(change('第2组粒子，粒子数量 15',v3).nodes[2].field!.count,15)
 assert.throws(()=>change('第7组粒子，粒子数量 15',v3),/编号/)
 assert.throws(()=>change('调整三维粒子，粒子总数 30000'),/范围/)
 v2.nodes[1].locked=true
 assert.throws(()=>change('调整三维粒子，粒子总数 77',v2),/锁定/)
 for(const [i,name] of fieldStyles.entries()){
    const cmd='添加三维粒子，'+name+([7,8].includes(i)?'「回归」':'')+'，粒子数量 219，随机种子 27，时长 2.1 秒，透明背景'
    const r=decodeScene(cmd)!
    assert.equal(r.particles,i)
    const v=composeScene(r,720,1280,24,50)
    checkWorld(v)
    assert(v.transparent&&v.nodes.at(-1)!.field!.count===219)
    assert.equal(v.nodes.at(-1)!.name,name)
    if(![7,8].includes(i)){
       assert(v.nodes.length===1)
       assert(!gradeScene(v,sample(200,.42),r).fix)
    }
 }
 console.log('14 组预设，字形汇聚、解体、叠加与二次编辑，层级抽查、参数越界、授权与保护检查通过')
}
main()
