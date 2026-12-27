import {type Sheet,type Listen} from '../core/spectrum-plot'
import {type Span,sampleRate} from '../core/spectral'
import {clamp} from '../core/model'
import {state} from './store'

/** Run original and processed buffers against one sample clock. Change their
 * gains together for immediate A/B and residual monitoring, without re-seeking. */
export class Audition{
 private ctx?:AudioContext
 private watch=0
 private epoch=0
 private live?:{gains:GainNode[];players:AudioBufferSourceNode[];output:GainNode}
 private gains(mode:Listen){return mode==='before'?[1,0]:mode==='diff'?[1,-1]:[0,1]}
 select(mode:Listen){
   if(!this.live||!this.ctx)return
   const time=this.ctx.currentTime
   this.live.gains.forEach((node,i)=>{
     node.gain.cancelAndHoldAtTime(time)
     node.gain.linearRampToValueAtTime(this.gains(mode)[i],time+.008)
   })
 }
 async play(page:Sheet,mode:Listen,window:Span,loop:boolean,update:(pos:number)=>void,done:()=>void){
   this.stop()
   const token=this.epoch
   if(state.mute||!state.volume)throw Error('监听已静音，请先打开预览声音')
   const ctx=this.ctx??=new AudioContext({latencyHint:'interactive',sampleRate})
   await ctx.resume()
   if(token!==this.epoch)return
   const a=clamp(window.a,page.a,page.b-1),b=clamp(window.b,a+1,page.b)
   const length=b-a,seconds=length/sampleRate
   const clip=Math.max(1,page.content.before.level.peak,page.content.after.level.peak,page.content.diff.level.peak)
   const output=ctx.createGain()
   const volume=Math.min(1,state.volume)/clip
   output.connect(ctx.destination)
   const gains:GainNode[]=[],players:AudioBufferSourceNode[]=[]
   for(const sample of [page.content.before,page.content.after]){
     const source=ctx.createBufferSource()
     const data=ctx.createBuffer(2,length,sampleRate)
     const l=data.getChannelData(0),r=data.getChannelData(1)
     for(let j=0,i=2*(a-page.a);j<length;j++,i+=2){
       const k=loop?Math.min(1,j/80,(length-1-j)/80):1
       l[j]=sample.pcm[i]*k;r[j]=sample.pcm[i+1]*k
     }
     source.buffer=data;source.loop=loop
     const gain=ctx.createGain()
     gain.gain.value=this.gains(mode)[gains.length]
     source.connect(gain);gain.connect(output)
     gains.push(gain);players.push(source)
   }
   this.live={players,gains,output}
   const now=ctx.currentTime+.006
   const fade=Math.min(.004,seconds/3)
   output.gain.setValueAtTime(0,now)
   output.gain.linearRampToValueAtTime(volume,now+fade)
   if(!loop){
     output.gain.setValueAtTime(volume,now+seconds-fade)
     output.gain.linearRampToValueAtTime(0,now+seconds)
   }
   for(const source of players)source.start(now)
   const tick=()=>{
      if(token!==this.epoch)return
      const elapsed=Math.max(0,ctx.currentTime-now)
      if(!loop&&elapsed>=seconds){this.stop();update(a);done();return}
      update(a+Math.floor(elapsed*sampleRate)%length)
      this.watch=requestAnimationFrame(tick)
   }
   tick()
 }
 stop(){
   this.epoch++;cancelAnimationFrame(this.watch)
   if(!this.live||!this.ctx)return
   const {players,gains,output}=this.live
   this.live=undefined
   const now=this.ctx.currentTime
   output.gain.cancelAndHoldAtTime(now)
   output.gain.linearRampToValueAtTime(0,now+.006)
   players.forEach(s=>s.stop(now+.008))
   window.setTimeout(()=>{players.forEach(s=>s.disconnect());gains.forEach(s=>s.disconnect());output.disconnect()},28)
 }
 close(){this.stop();void this.ctx?.close().catch(()=>{});this.ctx=undefined}
}
