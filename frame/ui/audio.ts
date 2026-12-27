
import {type Track,type Clip,type Sequence,clamp,gain} from '../core/model'
import {type Interval,type Mixer,ducking,mixOf,stereo} from '../core/sound'
import {hasField} from '../core/spatial'
import {offsetAt,type Curves} from '../core/automation'
import {FieldDesk,FieldStrip,previewing,liveSurround} from './field-audio'
import {state,toast} from './store'
import {hasRack,type Rack} from '../core/rack'
import {clock} from './clock'
export const rackPreview=new Map<string,Rack>()
let moduleReady=false,loadRack:Promise<boolean>|undefined
export async function prepareRack(){
 const ac=mixer()
 if(!loadRack)loadRack=ac.audioWorklet.addModule('./rack-worklet.js').then(()=>{
   moduleReady=true;clock.paint();return true
 }).catch(e=>{console.error(e);toast('音频效果监听模块未载入，请重新打开软件。导出使用独立渲染。',true);return false})
 return loadRack
}

let ctx:AudioContext|undefined
let analyser:AnalyserNode|undefined
let fieldDesk:FieldDesk|undefined
let lastSequence:Sequence|undefined,lastFold=false,lastRouting=false
function monitorMode(s:Sequence){
 if(lastSequence!==s||lastFold!==state.foldAudio){
   lastSequence=s;lastFold=state.foldAudio
   lastRouting=hasField(s)
   liveSurround(lastRouting&&lastFold)
 }
}
export const speakerPeaks=()=>fieldDesk?.peaks()||[-72,-72,-72,-72,-72,-72]
let main:GainNode,listener:GainNode,masterPeaks:Meter
export const mixDraft:Record<string,{db?:number;mix?:Mixer;automation?:Curves}>={}
const channels=new Map<string,Channel>()
const target=(p:AudioParam,v:number)=>{
 if(Math.abs(p.value-v)>.0001)p.setTargetAtTime(v,ctx!.currentTime,.005)
}
export function mixer(){
 if(!ctx){
   ctx=new AudioContext({latencyHint:'interactive',sampleRate:48000})
   const limit=ctx.createDynamicsCompressor()
   limit.threshold.value=-.18;limit.knee.value=0;limit.ratio.value=20;limit.attack.value=.001;limit.release.value=.06
   main=ctx.createGain();listener=ctx.createGain();listener.gain.value=state.mute?0:state.volume
   main.connect(limit);limit.connect(listener);listener.connect(ctx.destination)
   masterPeaks=new Meter(ctx,limit)
   analyser=ctx.createAnalyser();analyser.fftSize=4096;analyser.smoothingTimeConstant=.68;limit.connect(analyser)
 }
 if(ctx.state==='suspended')void ctx.resume()
 return ctx
}
export const unlockAudio=()=>{if(ctx?.state==='suspended')void ctx.resume()}
class Meter{
 left:AnalyserNode;right:AnalyserNode;arr=new Float32Array(2048)
 constructor(context:AudioContext,input:AudioNode){
  const split=context.createChannelSplitter(2)
  this.left=context.createAnalyser();this.right=context.createAnalyser()
  input.connect(split);split.connect(this.left,0);split.connect(this.right,1)
 }
 value(probe:AnalyserNode){
   probe.getFloatTimeDomainData(this.arr)
   let peak=0
   for(let i=0;i<this.arr.length;i++)peak=Math.max(peak,Math.abs(this.arr[i]))
   return Math.max(-72,20*Math.log10(peak))
 }
 read(){return [this.value(this.left),this.value(this.right)]}
}
export function readMeter(id:string){
 return (id==='master'?masterPeaks:channels.get(id)?.peaks)?.read()||[-72,-72]
}
class Channel{
 field?:FieldStrip
 fieldUpdate(t:Track|undefined,f:number){
   if(t&&previewing()){
     if(!this.field){
       fieldDesk??=new FieldDesk(ctx!,main)
       this.output.disconnect(main)
       this.field=new FieldStrip(fieldDesk,this.output)
     }
     this.field.render(t,f)
   }else if(this.field){
     this.field.release();this.field=undefined;this.output.connect(main)
   }
 }
 rack?:AudioWorkletNode;current?:Rack;currentId='';last=-1;prevPlay=false
 input:GainNode;output:GainNode;left:GainNode;right:GainNode;peaks:Meter
 low:BiquadFilterNode;mid:BiquadFilterNode;high:BiquadFilterNode;cut:BiquadFilterNode;comp:DynamicsCompressorNode
 constructor(ctx:AudioContext){
  const source=this.input=ctx.createGain()
  source.channelCount=2;source.channelCountMode='explicit'
  const filter=(type:BiquadFilterType,hz:number)=>{
    const f=ctx.createBiquadFilter()
    f.type=type;f.frequency.value=hz;f.Q.value=1;return f
  }
  this.cut=filter('highpass',10);this.cut.Q.value=-3
  this.low=filter('lowshelf',120);this.mid=filter('peaking',1800);this.high=filter('highshelf',6000)
  this.comp=ctx.createDynamicsCompressor()
  this.comp.threshold.value=-18;this.comp.knee.value=6;this.comp.ratio.value=1;this.comp.attack.value=.012;this.comp.release.value=.17
  const split=ctx.createChannelSplitter(2),combine=ctx.createChannelMerger(2)
  this.left=ctx.createGain();this.right=ctx.createGain();this.output=ctx.createGain()
  source.connect(this.cut).connect(this.low).connect(this.mid).connect(this.high).connect(this.comp).connect(split)
  split.connect(this.left,0);split.connect(this.right,1);this.left.connect(combine,0,0);this.right.connect(combine,0,1)
  combine.connect(this.output).connect(main)
  this.peaks=new Meter(ctx,this.output)
 }
 insert(config:Rack|undefined,f:number,fps:number){
   const enabled=hasRack(config)
   if(!moduleReady&&enabled){void prepareRack();return}
   if(!enabled&&!this.rack)return
   const reset=this.prevPlay!==clock.playing||f<this.last||Math.abs(f-this.last)>fps*.65
   this.last=f;this.prevPlay=clock.playing
   if(!this.rack&&enabled){
     const node=new AudioWorkletNode(ctx!,'zx-inserts',{processorOptions:{rack:config},numberOfInputs:1,numberOfOutputs:1,channelCount:2,channelCountMode:'explicit',outputChannelCount:[2]})
     node.onprocessorerror=()=>{this.dropNode();toast('音轨效果监听中断，请检查效果参数。',true)}
     this.input.disconnect()
     this.input.connect(node).connect(this.cut);this.rack=node
     this.current=config;this.currentId=JSON.stringify(config)
   }else if(this.rack&&(this.current!==config||reset)){
     this.current=config
     const key=JSON.stringify(config)
     if(reset||key!==this.currentId){
       this.currentId=key
       this.rack.port.postMessage({rack:config,reset})
     }
   }
 }
 dropNode(){
   if(this.rack){
     this.rack.port.postMessage({stop:true});this.rack.disconnect();this.rack=undefined;this.current=undefined
     this.input.disconnect();this.input.connect(this.cut)
   }
 }
 update(track:Track,seq:Sequence,f:number,ranges:Interval[]){
   this.fieldUpdate(track,f)
   this.insert(rackPreview.get(track.id)||track.rack,f,seq.fps)
   const d=mixDraft[track.id],mix=d?.mix||mixOf(track)
   const curves=d?.automation||track.automation
   const [l,r]=stereo(clamp(mix.pan+offsetAt(curves,'pan',f),-1,1))
   target(this.left.gain,l);target(this.right.gain,r)
   target(this.low.gain,mix.lows);target(this.mid.gain,mix.mids);target(this.high.gain,mix.highs)
   target(this.cut.frequency,mix.highpass||2);target(this.comp.ratio,Math.max(1,mix.compression))
   const muted=track.muted||state.solo.length&&!state.solo.includes(track.id)
   target(this.output.gain,muted?0:gain(d?.db??track.db)*gain(offsetAt(curves,'db',f))*ducking(mix,f,seq,ranges))
 }
 release(){this.field?.release();this.dropNode();this.input.disconnect();this.output.disconnect()}
}
export function updateMain(s:Sequence){
 if(!ctx)return
 monitorMode(s)
 if(fieldDesk){
   fieldDesk.update()
   for(const [id,bus] of channels)bus.fieldUpdate(s.tracks.find(t=>t.id===id),clock.frame)
   if(!previewing()){fieldDesk.release();fieldDesk=undefined}
 }
 for(const [id,bus] of channels)if(bus.rack){
   const t=s.tracks.find(t=>t.id===id)
   if(t)bus.insert(rackPreview.get(id)||t.rack,clock.frame,s.fps)
 }
 target(main.gain,gain(mixDraft.master?.db??s.masterDb))
 target(listener.gain,state.mute?0:state.volume)
}
export function route(t:Track,seq:Sequence,frame:number,ranges:Interval[]){
 const ctx=mixer()
 monitorMode(seq)
 if(!channels.has(t.id))channels.set(t.id,new Channel(ctx))
 const bus=channels.get(t.id)!
 bus.update(t,seq,frame,ranges)
 return bus.input
}
export function resetMix(keep?:Set<string>){
 for(const [id,channel] of channels)if(!keep?.has(id)){channel.release();channels.delete(id)}
 if(!keep){lastSequence=undefined;liveSurround(false)}
 if(!keep&&fieldDesk){fieldDesk.release();fieldDesk=undefined}
 for(const k of Object.keys(mixDraft))if(!keep?.has(k))delete mixDraft[k]
}
export function monitorChain(ctx:AudioContext,input:AudioNode,c:Clip,bus:GainNode,volume:number){
 const nodes:AudioNode[]=[]
 let last:AudioNode=input
 const add=(node:AudioNode)=>{last.connect(node);last=node;nodes.push(node)}
 if(c.voice||c.denoise){
   const hp=ctx.createBiquadFilter();hp.type='highpass';hp.frequency.value=c.voice?80:55;add(hp)
 }
 if(c.denoise){
   const lp=ctx.createBiquadFilter();lp.type='lowpass';lp.frequency.value=9800;add(lp)
 }
 if(c.voice){
   const comp=ctx.createDynamicsCompressor()
   comp.threshold.value=-17.72;comp.ratio.value=3;comp.attack.value=.012;comp.release.value=.16;comp.knee.value=6;add(comp)
 }
 const gain=ctx.createGain();gain.gain.value=volume;add(gain);gain.connect(bus)
 return {nodes,gain}
}
export type Signal={audio?:MediaElementAudioSourceNode;gain?:GainNode;nodes?:AudioNode[];signature?:string;bus?:GainNode}
export function sendAudio(x:Signal,el:HTMLMediaElement,c:Clip,bus:GainNode,volume:number){
 const ctx=mixer()
 if(!x.audio)x.audio=ctx.createMediaElementSource(el)
 const signature=String(!!c.denoise)+String(!!c.voice)
 if(!x.gain||x.bus!==bus||x.signature!==signature){
   x.audio.disconnect();x.nodes?.forEach(v=>v.disconnect())
   x.bus=bus;x.signature=signature
   const chain=monitorChain(ctx,x.audio,c,bus,volume)
   x.nodes=chain.nodes;x.gain=chain.gain
 }
 target(x.gain.gain,volume)
 el.muted=false
}

const bins=new Float32Array(2048)
export function spectrum(){
 if(!analyser)return
 analyser.getFloatFrequencyData(bins)
 return bins
}
