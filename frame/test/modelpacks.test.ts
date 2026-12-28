import path from 'node:path'
import {promises as f} from 'node:fs'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {setup,fixtures} from './util'
import {cfg,makeTemp,discardTemp,init} from '../desktop/system'
import {packs,packLabel} from '../core/model-packs'
import {installModel,installedPacks,hasPack,needPack,header,modelFile,optionalRoot} from '../desktop/model-packs'
import {probe} from '../desktop/media'
import {transcript} from '../desktop/speech'
import {available,modelFiles,think,releaseIdle} from '../agent/brain'
import catalog from '../assets/model-packs.json'

async function run(){
 setup()
 const tmp=await makeTemp()
 try{
   const file=path.join(tmp,'离线.zxmodel')
   const tools=path.join(tmp,'runtime')
   await f.mkdir(tools)
   await f.writeFile(path.join(tools,'ffmpeg.exe'),'')
   assert(hasPack('faces'))
   const raw=await f.readFile(modelFile('faces'))
   const good=Buffer.concat([header('faces'),raw])
   init(path.join(tmp,'clean'),tools)
   assert(!Object.values(installedPacks()).some(Boolean))
   assert.throws(()=>needPack('speech'),/不会自动下载/)
   await f.writeFile(file,header('faces'))
   await assert.rejects(installModel(file),/不完整/)
   await f.writeFile(file,Buffer.concat([Buffer.from('../other'),good]))
   await assert.rejects(installModel(file),/无法识别/)
   const corrupt=Buffer.from(good)
   corrupt[100]^=1
   await f.writeFile(file,corrupt)
   await assert.rejects(installModel(file),/校验失败/)
   assert.deepEqual(await f.readdir(optionalRoot()),[])
   assert(!hasPack('faces'))
   await f.writeFile(file,good)
   const named=path.join(tmp,'文件.bin')
   await f.writeFile(named,good)
   await assert.rejects(installModel(named),/zxmodel/)
   const added=await Promise.all([installModel(file),installModel(file)])
   assert.equal(added.filter(x=>x.added).length,1)
   assert.deepEqual(await f.readFile(modelFile('faces')),raw)
   assert.deepEqual(await f.readdir(optionalRoot()),['faces'])
   assert(hasPack('faces')&&!hasPack('speech'))
   await f.writeFile(modelFile('faces'),'protected')
   await assert.rejects(installModel(file),/避免覆盖/)
   assert.equal(await f.readFile(modelFile('faces'),'utf8'),'protected')
   console.log('错误包、名称、校验、重复安装、文件保护通过')
   // Set ZX_MODEL_TESTS for a release check against genuine offline packages.
   const dir=process.env.ZX_MODEL_TESTS
   if(!dir)return
   const runtime=path.resolve(__dirname,'../../release/帧序轻量版/resources/engines')
   init(path.join(tmp,'lite'),runtime)
   await f.access(path.join(runtime,'lite.json'))
   assert(!Object.values(installedPacks()).some(Boolean)&&!await available())
   const clip=await probe(path.join(fixtures,'01 访问.mp4'))
   const signal=new AbortController().signal
   await assert.rejects(transcript(clip,'en',signal,()=>{}),/字幕识别/)
   for(const {id,bytes} of packs){
      let copied=0
      const result=await installModel(path.join(dir,'帧序-'+packLabel(id)+'.zxmodel'),(n,total,key)=>{
         assert(n>copied&&n<=total&&total===bytes&&key===id);copied=n
      })
      assert(result.id===id&&result.added&&copied===bytes&&hasPack(id))
      for(const [i,part] of catalog[id].files.entries())assert.equal(modelFile(id,i),path.join(optionalRoot(),id,part.name))
      console.log('实际离线包通过',id,bytes)
   }
   assert(await available()&&modelFiles().model.startsWith(optionalRoot()))
   const words=await transcript(clip,'en',signal,()=>{})
   assert.match(JSON.stringify(words),/country/i)
   const lip=spawnSync(path.join(cfg.speech,'python.exe'),['-I','-B','-X','utf8',path.join(cfg.speech,'angles.py'),'visual','320','240'],{input:Buffer.alloc(320*240*3),windowsHide:true,timeout:30000})
   assert.equal(lip.status,0,lip.stderr.toString())
   assert.equal(JSON.parse(lip.stderr.toString().trim()).n,1)
   const checks=[
     'import onnxruntime as ort, sight',
     'from zx_models import model_file',
     'assert len(sight.session().get_inputs())>0',
     'o=ort.SessionOptions()',
     'o.intra_op_num_threads=2',
     'for p,files in [("cutout",["portrait/model","segment/vision_encoder","segment/prompt_encoder_mask_decoder"]),("audio",["isolation/htdemucs","isolation/dpdfnet2_48khz_hr","isolation/dpdfnet8_48khz_hr"])]:',
     ' for stem in files:',
     '  net=ort.InferenceSession(str(model_file(p,stem+".onnx")),sess_options=o,providers=["CPUExecutionProvider"])',
     '  assert len(net.get_inputs())>0',
     '  print(stem,flush=True)',
     '  del net'
   ].join('\n')
   execFileSync(path.join(cfg.speech,'python.exe'),['-I','-B','-X','utf8','-c',checks],{windowsHide:true,stdio:'inherit',timeout:150000})
   const reply=await think({maxCalls:2,calls:0,signal,note:console.log},'按要求输出 {"ok":true}',[],{type:'object',properties:{ok:{type:'boolean',enum:[true]}},required:['ok']},64)
   assert.equal(reply.ok,true)
   console.log('字幕、视觉与语言、人脸、分割、声音分离均从独立数据目录加载')
 }finally{
   releaseIdle()
   setup()
   await discardTemp(tmp)
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
