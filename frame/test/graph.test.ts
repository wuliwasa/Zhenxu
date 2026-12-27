import assert from 'node:assert/strict'
import path from 'node:path'
import {base,sample as assets} from './util'
import {makeClip,atKey,project,mainTrack,active,uid,newKey,gain,type Clip} from '../core/model'
import {pack,unpack,sample,moveKnots,insertKey,shape,put,reverseKnots} from '../core/spline'
import {props,type Axis} from '../core/curve-math'
import {validate,apply,sliceClip} from '../core/edit'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {probe} from '../desktop/media'
import {render} from '../desktop/render'
import {Job} from '../desktop/jobs'
import {clipFx} from '../desktop/mixing'
import {attributes} from '../core/clipboard'
import {animate} from '../core/motion'
function close(a:number,b:number,e=1e-7){
 assert(Math.abs(a-b)<e,'差异 '+a+' 和 '+b)
}
async function test(){
 const media=await assets(),dir=await makeTemp()
 try{
  const file=path.join(dir,'Box.png')
  await ff(['-f','lavfi','-i','color=c=0x88f422:s=132x132','-frames:v','1','-threads','1',file])
  const img=await probe(file),p=project('图表编辑器',640,360,24000/1001),s=active(p)
  p.media=[...media,img]
  const c=makeClip(img,4,s.fps,{len:67,x:.16,y:.62,scale:.13}),t=mainTrack(s,'video')
  t.clips=[c]
  const l=unpack(c)
  l.x=[{f:0,v:.16,arc:[.16,-.07]},{f:49,v:.75,arc:[.02,.03]},{f:66,v:.66}]
  l.y=[{f:0,v:.6,arc:[-.5,-.4]},{f:66,v:.6}]
  l.scale=[{f:5,v:.17,arc:[.22,.16]},{f:66,v:.17}]
  l.opacity=[{f:3,v:.38,arc:[.55,.26]},{f:51,v:.38,arc:'hold'},{f:60,v:.94}]
  l.rotation=[{f:6,v:0,arc:'hold'},{f:22,v:0},{f:35,v:45},{f:42,v:90}]
  l.db=[{f:0,v:-8,arc:[-25,-12]},{f:27,v:-8,arc:[6,3]},{f:66,v:-14}]
  c.keys=pack(c,l);validate(p)
  const a=unpack(c)
  const next={...c,keys:pack(c,a)}
  const check=(v:Clip,f:number,actual=f,k?:Axis)=>{
    for(const name of props)if(!k||name!==k)close(sample(l[name],name,actual,c[name]),atKey(v,f)[name])
  }
  for(const name of props)assert.deepEqual(a[name].map(q=>q.f),l[name].map(q=>q.f))
  for(let i=0;i<=264;i++)check(next,i/4)
  for(const [left,right] of [[7,35],[11,68],[8,14],[13,19],[2,73],[4,43],[43,71]]){
    const z=sliceClip(c,left,right,s.fps)
    z.keys=pack(z,unpack(z))
    for(let i=0;i<=4*(right-left-1);i++)check(z,i/4,Math.max(0,Math.min(66,i/4+left-4)))
  }
  const moved={...c,keys:insertKey(c,31,{rotation:195})}
  const rel=apply(p,[{op:'key',id:c.id,frame:14,patch:{scale:.7}}],'本机','单属性')
  for(let i=0;i<=264;i++){
    check(moved,i/4,i/4,'rotation')
    check(mainTrack(active(rel.p),'video').clips[0],i/4,i/4,'scale')
  }
  const simple={...c,keys:[{...newKey(c,0),ease:[.1,.3] as [number,number]},{...newKey(c,66),rotation:180}]}
  const v={...simple,keys:insertKey(simple,51,{db:-9})}
  for(let i=0;i<=132;i++)close(atKey(v,i/2).rotation,atKey(simple,i/2).rotation)
  const reversed=reverseKnots(l.opacity,c.len)
  for(let i=0;i<=66;i++)close(sample(reversed,'opacity',i,1),sample(l.opacity,'opacity',66-i,1))
  const pts=moveKnots(l.rotation,'rotation',[22,35],24,10,67)
  assert.deepEqual(pts.fs,[28,41])
  const modulation=put(l.scale,'scale',29,sample(l.scale,'scale',29,1))
  for(let i=0;i<=264;i++)close(sample(modulation,'scale',i/4,1),atKey(c,i/4).scale)
  const voice=makeClip(media[0],4,s.fps,{len:c.len,keys:c.keys})
  const applied=animate(voice,'spin',1,s.fps)
  const replacement={...voice,keys:[newKey(voice,14),{...newKey(voice,50),rotation:120,db:-7}]}
  const paste=attributes(p,replacement,s.fps,voice,['motion'])!
  for(let i=0;i<=264;i++){
    const ref=atKey(c,i/4).db
    close(atKey({...voice,keys:applied},i/4).db,ref)
    close(atKey({...voice,...paste.patch},i/4).db,ref)
  }
  console.log('拆分、剪短、延长、回放、反向、粘贴与独立属性均通过')
  const movie=await render(p,{format:'mov',codec:'prores4444',quality:'master',alpha:true,qc:true,subs:false,name:uid()},dir,new Job('e','动画曲线',()=>{}))
  const data=(await ff(['-i',movie.file,'-pix_fmt','rgba','-threads','1','-f','rawvideo','pipe:1'],{max:100*1024**2})).stdout
  let bad=0,worstXY=0,worstOpacity=0,worstScale=0
  for(let i=0;i<c.len;i++){
    const k=atKey(c,i),expected=Math.round(k.opacity*255)
    let alpha=0,xx=0,yy=0,max=0
    for(let y=0;y<s.h;y++)for(let x=0;x<s.w;x++){
      const a=data[4*((y+(i+c.start)*s.h)*s.w+x)+3]
      if(!a)continue
      alpha+=a;xx+=(x+.5)*a;yy+=(y+.5)*a;max=Math.max(max,a)
    }
    const delta=Math.max(Math.abs(k.x*s.w-xx/alpha),Math.abs(k.y*s.h-yy/alpha)),op=Math.abs(expected-max),sz=Math.abs(Math.sqrt(alpha/max)-k.scale*s.h)
    if(delta>1.5||op>3||sz>3.5){if(bad<3)console.log('偏差',i,{delta,op,sz,max,expected});bad++}
    worstXY=Math.max(worstXY,delta);worstOpacity=Math.max(worstOpacity,op);worstScale=Math.max(worstScale,sz)
  }
  console.log('ProRes4444 67 帧', {worstXY,worstOpacity,worstScale,bad})
  assert(worstXY<1&&worstOpacity<=2&&worstScale<2)
  const source=media[3].path
  const audio=async(filters:string[])=>(await ff(['-i',source,'-t','2.74','-af',['aresample=48000','aformat=channel_layouts=stereo',...filters].join(','),'-f','f32le','pipe:1'])).stdout
  const orig=await audio([]),vol=await audio(clipFx(voice,s.fps,4,71))
  let maxError=0,samples=0
  assert.equal(orig.length,vol.length)
  for(let i=0;i<vol.length;i+=8){
    const a=orig.readFloatLE(i),b=vol.readFloatLE(i)
    if(Math.abs(a)<.002)continue
    const sampleIndex=Math.round(voice.start/s.fps*48000)+i/8,f=sampleIndex/48000*s.fps-voice.start
    const expected=gain(atKey(voice,f).db)
    maxError=Math.max(maxError,Math.abs(b/a-expected));samples++
  }
  console.log('48 kHz 音量独立曲线有效采样点',samples,'绝对增益最大误差',maxError)
  assert(samples>20000&&maxError<.0003)
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
