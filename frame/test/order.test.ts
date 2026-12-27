
import assert from 'node:assert/strict'
import path from 'node:path'
import {readOrder,writeOrder,recipes} from '../agent/recipes'
import {active,lengthOf,mainTrack,type JobSpec} from '../core/model'
import {runAgent,orderPreview} from '../agent/director'
import {Projects} from '../desktop/projects'
import {Media,probe,inputArgs} from '../desktop/media'
import {validate} from '../core/edit'
import {Job,Jobs} from '../desktop/jobs'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {sample,base} from './util'
async function test(){
 const all=await sample(),dir=await makeTemp()
 const repo=new Projects(()=>{}),pool=new Media(repo,new Jobs(()=>{}),()=>{})
 try{
  const wav=path.join(base,'recognition-test.wav'),source=path.join(dir,'现场采访.mp4'),silent=path.join(dir,'观察.mp4')
  await ff([...inputArgs(all[0].path),...inputArgs(wav),'-map','0:v','-map','1:a','-shortest','-c:v','copy','-c:a','aac',source])
  await ff([...inputArgs(all[0].path),'-an','-c:v','copy',silent])
  const media=[await probe(source),await probe(silent),all[1],all[2],{...await probe(wav),name:'解说旁白.wav'}]
  await repo.create({name:'剪辑方案',w:640,h:360,fps:30,dir})
  await repo.edit([{op:'import',media}], '素材',1)
  const p=()=>repo.require(),s=()=>active(p())
  const initial={...recipes[0].spec,ids:['abc123'],frame:10,selected:['a1'],range:[0,5] as [number,number],useCloud:true,sendText:true,sendVision:true,externalRequest:true}
  const text=writeOrder({name:'私有',spec:initial})
  assert(!/abc123|a1|useCloud|sendVision|sendText|selected|range|externalRequest/.test(text))
  for(const key of ['useCloud','sendText','access','file','__proto__','constructor','ids','token'])assert.throws(()=>readOrder(text.replace('"recipe": {','"recipe": {"'+key+'":true,')))
  for(const value of ['只交工程','只要可编辑工程','先不导出','请勿导出','不再生成成片','不要输出成片','不用导出视频','只交付工程文件','仅生成时间线']){
    const r=orderPreview(p(),{...initial,useCloud:false,mode:'mix',ids:[],selected:[],prompt:'按顺序拼接 → 第一镜黑白 → '+value})
    assert(!r.export&&r.after===1,value)
  }
  for(const [index,row] of recipes.entries()){
    const copy=readOrder(writeOrder(row))
    assert.deepEqual(copy.spec,row.spec)
    const ids=(index===1||index===4?[0]:index===3?[1,2,3,4]:[1,2,3]).map(x=>media[x].id)
    const spec:JobSpec={...copy.spec,ids,faceCheck:false,useAI:false,export:false,autoFrame:false}
    const plan=orderPreview(p(),spec)
    assert.equal(plan.after,1)
    const from=p().revision
    console.log(row.name,plan.summary,plan.steps)
    const out=await runAgent(repo,pool,spec,{fast:true,maxFrames:3,language:'en'},new Job('agent',row.name,()=>{}))
    validate(p())
    assert.equal(p().revision,from+1)
    console.log('结果',out.message,lengthOf(s()),out.report.delivery!.checks.filter(x=>x.name.startsWith('第 ')).slice(0,5))
    const v=mainTrack(s(),'video').clips,caps=s().tracks.flatMap(t=>t.clips).filter(c=>c.caption)
    switch(index){
       case 0:assert(v.length===3&&v[1].saturation===0&&v[0].keys.at(-1)!.scale>1.1);break
       case 1:case 3:assert(caps.length&&caps.every(c=>c.style?.light==='moving'));break
       case 2:assert.equal(v[0].fadeIn,15);break
       case 4:assert.equal(v[0].fadeIn,6);break
       case 5:assert.equal(out.sequences.length,2);for(const id of out.sequences)assert(p().sequences.find(b=>b.id===id)!.tracks.some(t=>t.clips.some(c=>c.text==='旅程'&&c.len===60)));break
       case 6:assert.equal(v[0].scale,1.1);break
    }
  }
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
