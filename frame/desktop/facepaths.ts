import {type Asset,type Clip,type Sequence,assert} from '../core/model'
import {faces} from '../core/regions'
import {Job} from './jobs'
import {checkAssets} from './projects'
import {Sight} from './sight'
export async function facePaths(s:Sequence,c:Clip,a:Asset,job:Job,hz:number=0,net?:Sight,update?:(n:number)=>void){
 assert(a&&!a.offline&&!a.changed&&a.kind!=='audio'&&c.type==='video'&&!c.adjustment,'请使用在线的画面素材')
 const verify={...a}
 await checkAssets([verify])
 assert(!verify.offline&&!verify.changed,'原片已变更，请先重连')
 const still=a.kind==='image'||!!c.freeze
 const frequency=hz===6||hz===12?hz:s.fps
 const steps=still?1:Math.ceil((c.len-1)/Math.max(1,Math.round(s.fps/frequency)))+1
 assert(steps<=54000,'每次最多分析 54000 帧。请按镜头分段处理或降低检测频率。')
 const engine=net??new Sight(job)
 try{
   const local={...c,crop:{l:0,r:0,t:0,b:0}}
   const samples=await engine.inspect(s,local,a,Math.max(c.len,1),frequency,{width:640,progress:update??(v=>job.update(v*.96,'本机检测 · '+Math.round(v*steps)+' / '+steps+' 帧'))})
   job.check()
   const regions=faces(samples,c.len,s.fps,still)
   regions.source={hash:a.hash,first:c.offset,step:still?0:c.speed/s.fps}
   return {regions,frames:samples.length,hits:samples.filter(x=>x.boxes.length>0).length,message:regions.areas.length?'识别 '+regions.areas.length+' 段人脸活动范围，请复核小目标和遮挡':'未检出人脸，请手动框选或调整素材'}
 }finally{if(!net)engine.close()}
}
