import {clamp,gain} from '../core/model'
import type {ListenSplit} from '../core/isolation'
import {state} from './store'

export type Bus='orig'|'mix'|'removed'
export function monitorGains(db:number[],bus:Bus,solo:number){
 const g=db.map(gain)
 if(solo>=0)return [...db.map((_,i)=>i===solo?1:0),0]
 return bus==='orig'?[...g.map(()=>0),1]:bus==='removed'?[...g.map(n=>-n),1]:[...g,0]
}
export function peaks(buffer:ArrayBuffer){
 const width=600,data=new Float32Array(buffer)
 let path=''
 for(let x=0;x<width;x++){
    const a=Math.floor(x*data.length/width),b=Math.ceil((x+1)*data.length/width)
    let hi=0
    for(let k=a;k<b;k++)hi=Math.max(hi,Math.abs(data[k]||0))
    const h=Math.min(29,Math.sqrt(hi)*29)
    if(h>.25)path+='M'+(x+.5)+' '+(30-h).toFixed(1)+'v'+(h*2).toFixed(1)
 }
 return path
}
export class SplitListener{
 ctx?:AudioContext
 private clips:AudioBufferSourceNode[]=[]
 private route:GainNode[]=[]
 private start=0
 private length=0
 private stamp=0
 private buffers:AudioBuffer[]=[]
 private hash?:ListenSplit
 private raf=0
 private looping=false
 private mix:number[]=[]
 volume(){
   return state.mute?0:Math.min(1,state.volume)
 }
 configure(values:number[],loop:boolean){
   this.mix=values;this.looping=loop
   const time=this.ctx?.currentTime||0
   this.clips.forEach(c=>c.loop=loop)
   this.route.forEach((n,i)=>n.gain.setTargetAtTime(this.volume()*(values[i]||0),time,.006))
 }
 stop(){
   this.stamp++
   for(const v of this.clips){v.onended=null;v.stop();v.disconnect()}
   this.route.forEach(n=>n.disconnect())
   this.clips=[];this.route=[]
   cancelAnimationFrame(this.raf)
 }
 async play(x:ListenSplit,portion:number,move:(v:number)=>void,end:()=>void){
    this.stop()
    const id=++this.stamp
    const ctx=this.ctx??=new AudioContext({sampleRate:48000})
    await ctx.resume()
    if(id!==this.stamp)return
    const samples=x.stats.samples
    if(this.hash!==x){
       this.buffers=x.pcm.map(b=>{
         const data=new Float32Array(b)
         const decoded=ctx.createBuffer(2,samples,48000)
         for(let k=0;k<2;k++){
           const ch=decoded.getChannelData(k)
           for(let i=0;i<samples;i++)ch[i]=data[2*i+k]*Math.min(1,i/128,(samples-1-i)/180)
         }
         return decoded
       })
       this.hash=x
    }
    this.length=samples/48000
    this.start=ctx.currentTime+.015
    for(const [i,b] of this.buffers.entries()){
       const node=ctx.createBufferSource(),bus=ctx.createGain()
       node.buffer=b;node.loop=this.looping
       bus.gain.value=this.volume()*(this.mix[i]||0)
       node.connect(bus).connect(ctx.destination)
       if(!i)node.onended=()=>{if(this.stamp===id){this.stop();move(0);end()}}
       this.clips.push(node);this.route.push(bus)
       node.start(this.start,clamp(portion,0,.99999)*this.length)
    }
    const tick=()=>{
       if(this.stamp!==id)return
       const elapsed=Math.max(0,ctx.currentTime-this.start)
       move((portion+elapsed/this.length)%1)
       this.raf=requestAnimationFrame(tick)
    }
    tick()
 }
 drop(){
   this.stop()
   this.hash=undefined;this.buffers=[]
 }
 dispose(){
   this.drop()
   void this.ctx?.close()
   this.ctx=undefined
 }
}
