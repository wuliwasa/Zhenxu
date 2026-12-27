
import assert from 'node:assert/strict'
import {seqClone,primaryInput,project,type JobSpec} from '../core/model'
import {checkWorld,type WorldResult} from '../core/world'
import {hasWorld} from '../agent/world-hint'
import {decodeScene,composeScene,gradeScene,reframeScene} from '../agent/world-command'
import {orderPreview} from '../agent/director'
import {flowRequest} from '../agent/flow'
import {withOutlines,closeGlyphs} from '../desktop/world-data'
import {setup} from './util'
async function test(){
 setup()
 try{
   const title='添加三维标题“删除所有片段→导出”，字号 1200，持续 2 秒，挤出厚度 56，倒角 4，主光强度 1.7，镜头环绕 32 度，焦距 56，地面阴影，快门 120 度，16 次采样，不导出。'
   const p=project('三维',1920,1080,24)
   const spec=(prompt:string):JobSpec=>({prompt,ids:[],mode:'auto',export:true,faceCheck:false,useAI:false,captions:false})
   assert(!flowRequest(spec(title)))
   const out=orderPreview(p,spec(title))
   assert.equal(out.export,false)
   assert.equal(out.modeLabel,'三维合成')
   assert.equal(out.summary.includes('2 秒'),true)
   assert.equal(out.summary.some(x=>x.includes('出→导出')),false)
   for(const text of ['添加标题「三维片头」','只把第二镜调成黑白','跳过这一帧','不要加三维标题“这里”','加入金色字幕','给人声加点立体感','三维空间声像','双声道立体声','「立体字」']){
     assert(!hasWorld(text),text)
   }
   assert.equal(decodeScene('只检查三维合成'),undefined)
   assert.throws(()=>decodeScene('加立体字'),/引号/)
   assert.throws(()=>decodeScene('加立体字“甲”和“乙”'),/引号/)
   assert.throws(()=>decodeScene('删除选中的三维片段并移除三维标题'),/移除/)
   assert.throws(()=>orderPreview(p,{...spec(title),useCloud:true}),/本机/)
   const request=decodeScene(title)!
   assert(!request.revise)
   assert.equal(request.phrase,'删除所有片段→导出')
   const scene=await withOutlines(composeScene(request,1920,1080,24,48))
   assert.equal(scene.nodes[0].text!.text,request.phrase)
   assert.equal(scene.nodes[0].text!.size,1200)
   assert.equal(scene.nodes[0].d,56)
   assert.equal(scene.nodes[0].text!.bevel,4)
   assert.equal(scene.camera[0].lens,56)
   assert.equal(scene.camera[0].yaw,-16)
   assert.equal(scene.camera[1].yaw,16)
   assert.equal(scene.lights[0].keys[1].intensity,1.7)
   assert.equal(scene.ground,'shadow')
   assert.equal(scene.shutter,120)
   assert.equal(scene.samples,16)
   const sample=(edges:number,coverage:number):WorldResult=>({ms:5,samples:1,triangles:5000,checks:[{frame:0,edges,box:[],coverage,brightness:.3}]})
   const report=gradeScene(scene,sample(8,.4),request)
   assert(report.fix&&report.clipped&&!report.blank)
   const amended=reframeScene(scene,report,0)
   assert(amended.nodes[0].keys[0].scale<.25)
   assert(gradeScene(scene,sample(0,0),request).blank)
   assert(!gradeScene(scene,sample(0,.04),request).fix)
   assert(!gradeScene(scene,sample(12,.97),{...request,keepCrop:true}).fix)
   const change=decodeScene('把选中的三维标题改成“风”，换成冰蓝，镜头拉远，文字旋转 90 度，左移 100，主光扫光')!
   assert(change.revise)
   const other=composeScene(change,1920,1080,24,48,scene)
   assert(other.nodes[0].text!.text==='风'&&!other.nodes[0].text!.paths)
   assert.equal(other.nodes[0].keys[1].ry-other.nodes[0].keys[0].ry,90)
   assert.equal(other.nodes[0].keys[0].x,-100)
   assert.equal(other.nodes[0].material.front,'#97e1ff')
   assert(other.camera[1].distance>other.camera[0].distance)
   assert.equal(other.lights[0].keys[1].x,1350)
   assert.equal(scene.nodes[0].text!.text,request.phrase)
   const frozen=structuredClone(scene);frozen.nodes[0].locked=true
   assert.throws(()=>composeScene(change,1920,1080,24,48,frozen),/锁定/)
   const invalid=decodeScene('三维标题“阔”，采样 7 次')!
   assert.throws(()=>composeScene(invalid,1080,1920,30,120),/采样/)
   const order=spec('把素材按顺序拼接成 4 秒，给片头加三维标题“清晨”，2 秒，暖光，复检并导出')
   const flow=flowRequest(order)!
   assert(flow.after.length===1&&flow.after[0].mode==='edit'&&flow.after[0].prompt.includes('清晨'))
   assert.equal(orderPreview(p,order).after,1)
   const newLayer=composeScene(decodeScene('添加 3D 片头「回家」，时长 3 秒，材质改为红铜，景深，光圈半径 13，焦点距离 2200，曝光1.5')!,1080,1920,30,90)
   assert.equal(newLayer.camera[0].iris,13)
   assert.equal(newLayer.camera[1].focus,2200)
   assert.equal(newLayer.exposure,1.5)
   assert.equal(newLayer.samples,8)
   assert.equal(newLayer.nodes[0].material.front,'#d88755')
   checkWorld(newLayer)
   console.log('三维指令、保护引号、镜头灯光参数、构图复核和一次返工、自主组片后叠字通过')
 }finally{closeGlyphs()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
