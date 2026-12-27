import assert from 'node:assert/strict'
import path from 'node:path'
import {setup,sample} from './util'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import {Job} from '../desktop/jobs'
import {prepareWarp} from '../desktop/retime'
import {active,project,makeClip,mainTrack} from '../core/model'
import {warpRequest} from '../agent/retime'
import {apply} from '../core/edit'
import {type Interpolation,originalRange,makeWarp,area,speedPresets,validWarp} from '../core/retime'
async function raw(file:string,alpha=false){
 return (await ff([...inputArgs(file),'-an','-fps_mode','passthrough','-c:v','rawvideo','-pix_fmt',alpha?'bgra':'bgr24','-threads','1','-f','rawvideo','pipe:1'],{max:1024**2*100})).stdout
}
async function main(){
 setup()
 const w=384,h=192,fps=24,W=54,H=56
 const p=project('补帧回归',w,h,fps)
 const dir=await makeTemp()
 try{
  const a=path.join(dir,'motion.mkv'),alpha=path.join(dir,'alpha.mkv')
  for(const [file,trans] of [[a,false],[alpha,true]] as const){
    await ff(['-f','lavfi','-i','color=c=0x14191d'+(trans?'@0':'')+':s=384x192:d=1:r=12,format=rgba','-f','lavfi','-i','color=c=0xef5414:s=54x56:d=1:r=12,format=rgba,drawbox=x=7:y=9:w=9:h=31:color=white:t=fill,drawbox=x=16:y=31:w=27:h=8:color=black:t=fill','-filter_complex',"[0][1]overlay=x='54+(n-1)*12':y=70:format=rgb"+(trans?",format=bgra":",format=bgr0,drawbox=enable='gte(t,0.75)':x=0:y=0:w=384:h=192:color=0x167eea:t=fill"),'-an','-c:v','ffv1','-threads','4',file])
    const src=await probe(file)
    p.media=[src]
    assert.equal(!!src.alpha,trans)
    const c=makeClip(src,0,fps,{len:24})
    mainTrack(active(p),'video').clips=[c]
    const n=trans?4:3,width=w*h*n
    const input=await raw(file,trans)
    const origin=(x:Buffer,i:number)=>{
      let sx=0,sy=0,count=0
      for(let t=0;t<w*h;t++){
        const j=i*width+t*n
        if((trans&&x[j+3]>128)||(!trans&&x[j+2]>140&&x[j]<170)){
          count++;sx+=t%w;sy+=Math.floor(t/w)
        }
      }
      return [sx/count,sy/count,count]
    }
    const base=origin(input,0)
    console.log('起点',base,src.fps,src.alpha)
    const modes:Interpolation[]=trans?['flow']:['flow','flowFast','blend']
    for(const method of modes)for(const reverse of method==='flow'&&!trans?[false,true]:[false]){
      const {source,warp}=makeWarp(p,c,fps,{curve:[[0,.5],[1,.5]],method,reverse,ripple:true})
      assert(validWarp(warp))
      const job=new Job('warp','补帧测试',()=>{})
      const sub=await makeTemp(dir)
      const result=await prepareWarp(source,warp,sub,job)
      const bytes=await raw(result,trans)
      assert.equal(bytes.length,48*width)
      const at=(f:number)=>reverse?47-f:f
      const err=[],size=[]
      for(let i=0;i<48;i++){
        const j=at(i),source=Math.floor(i/4),reference=input.subarray(source*width,(source+1)*width)
        const frame=bytes.subarray(j*width,(j+1)*width)
        if(i%4===0||!trans&&i>=32&&i<36)assert.equal(Buffer.compare(frame,reference),0,'原帧保持 '+i)
        if(method==='blend'||i>=(trans?44:32))continue
        const [x,y,k]=origin(bytes,j)
        err.push(Math.abs(x-(base[0]+i*3)))
        size.push(Math.abs(k/base[2]-1))
        assert(Math.abs(y-base[1])<1)
      }
      if(err.length)console.log(method,reverse, '质心最大误差', Math.max(...err),'面积误差',Math.max(...size))
      if(err.length){
        assert(Math.max(...err)<1.5)
        assert(Math.max(...size)<.08)
      }
    }
  }
  const input=await sample()
  for(const [index,rate] of [[0,30000/1001],[6,30]]){
    const a=input[index]
    const c=makeClip(a,0,rate,{len:28,offset:.64})
    p.media=[a]
    const opts={curve:speedPresets['子弹时间'],method:'flowFast' as const,reverse:false,ripple:true}
    const {source,warp,len}=makeWarp(p,c,rate,opts)
    const job=new Job('warp','补帧测试',()=>{})
    const result=await prepareWarp(source,warp,await makeTemp(dir),job)
    const out=await probe(result)
    assert.equal(out.audio,a.audio)
    out.warp=warp
    assert.equal(Math.round(out.duration*rate),len)
    const raw=originalRange({...p,media:[...p.media,out]},makeClip(out,0,rate,{len}),rate)
    assert.equal(raw.method,'flowFast')
    console.log('源可变帧率',!!a.vfr,rate,len,out.duration,out.audio)
  }
  assert.equal(warpRequest('第二个镜头光流慢放到0.35倍')?.speed,.35)
  assert.equal(warpRequest('快速光流补帧，子弹时间')?.method,'flowFast')
 }finally{await discardTemp(dir)}
}
main().catch(e=>{console.error(e);process.exitCode=1})
