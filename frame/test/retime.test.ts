
import assert from 'node:assert/strict'
import {sample} from './util'
import {ff,run,cfg,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import {Job} from '../desktop/jobs'
import {prepareWarp} from '../desktop/retime'
import {active,project,makeClip,mainTrack} from '../core/model'
import {apply} from '../core/edit'
import {originalRange,makeWarp,area,invertArea,speedPresets,validCurve} from '../core/retime'
async function checksum(fp:string){
 const {stdout}=await ff([...inputArgs(fp),'-an','-fps_mode','passthrough','-c:v','rawvideo','-threads','1','-f','framemd5','pipe:1'])
 return stdout.toString().trim().split(/\r?\n/).filter(l=>!l.startsWith('#')).map(l=>l.split(',').at(-1))
}
async function main(){
 const all=await sample(),p=project('变速校验',1280,720,25),s=active(p)
 p.media=all
 const hashes=await checksum(all[0].path)
 for(const curve of Object.values(speedPresets)){
   assert(validCurve(curve))
   for(let n=0;n<=100;n++)assert(Math.abs(invertArea(curve,area(curve,n/100))-n/100)<1e-8)
 }
 for(const [key,reverse,idx,len,first,rate] of [
  ['匀速',true,0,125,.48,25],['子弹时间',false,0,70,.535,30],['驶入',true,0,168,1.352,30000/1001],['两次节拍',false,3,150,.8,25],['匀速',true,3,120,.7,30],['快慢快',true,1,146,.25,30000/1001],['冲刺',true,6,168,.3,30]
 ] as const){
  const dir=await makeTemp()
  try{
   const c=makeClip(all[idx],0,rate,{len,offset:first}),opts={curve:speedPresets[key],ripple:true,reverse}
   const {source,warp:w,len:final}=makeWarp(p,c,rate,opts)
   const j=new Job('warp','速率验证',()=>{})
   const file=await prepareWarp(source,w,dir,j)
   const a=await probe(file);a.warp=w
   console.log(key,reverse,idx,final,a.fps,a.duration,w.seconds)
   if(a.kind==='video'){
    const pts=(await run(cfg.probe,['-v','error','-select_streams','v:0','-show_entries','packet=pts_time','-of','csv=p=0',file])).stdout.toString().trim().split(/\r?\n/).map(Number)
    assert.equal(pts.length,final);const max=Math.max(...pts.map((x,i)=>Math.abs(x-i/rate)));console.log('PTS drift',max)
    assert(max<=.0011)
   }
   if(idx===0){
     const output=await checksum(file),failures=[]
     for(let i=0;i<output.length;i++){
      const n=reverse?output.length-1-i:i
      const orig=Math.floor((first+area(opts.curve,n/final)/area(opts.curve)*w.span)*25+.00002)
      if(output[i]!==hashes[orig])failures.push([i,orig,hashes.indexOf(output[i])])
     }
     console.log('frame errors',failures.length,failures.slice(0,8));assert.equal(failures.length,0)
   }
   if(key==='匀速'&&idx===3){
    const read=async(file:string,from:number)=>new Float32Array(Uint8Array.from((await ff(['-ss',String(from),...inputArgs(file),'-t','4','-ac','2','-ar','48000','-f','f32le','pipe:1'])).stdout).buffer)
    const x=await read(all[3].path,first),y=await read(file,0)
    const mse=y.reduce((acc,n,i)=>acc+(n-x[x.length-1-i])**2,0)/y.length
    console.log('PCM reverse MSE',mse);assert(mse<1e-10)
   }
   s.fps=rate;const t=mainTrack(s,c.type);t.clips=[c]
   const r=apply(p,[{op:'import',media:[a]},{op:'retime',id:c.id,before:c.asset,asset:a.id,offset:0,len:final,ripple:true}],'本机','变速',true).p
   const target=mainTrack(active(r),c.type).clips[0],derived=originalRange(r,target,rate)
   assert.equal(derived.source.id,source.id);assert(Math.abs(derived.span-w.span)<.001)
   assert.throws(()=>apply(r,[{op:'forget',ids:[source.id]}],'本机','删除',true))
   t.clips=[]
  }finally{await discardTemp(dir)}
 }
 console.log('速度曲线、倒放、帧序、音频、原片关联均通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
