import {type Sequence,type Clip,type Asset,type Track,atKey,gain,end} from '../core/model'
import {type Row,first} from '../core/timeline-index'
import {type Interval,audioFade,afIn,afOut} from '../core/sound'
import {hz,pageSize,toSample} from '../core/preview'
import {mixer,route,monitorChain} from './audio'
import {clock} from './clock'
import {call,state} from './store'

type Page={key:string;hash:string;page:number;stamp:number;priority:number;buffer?:AudioBuffer;failed?:boolean;pending?:boolean}
type Piece={p:Page;t:Track;c:Clip;from:number;to:number;origin:number;offset:number}
type Source={node:AudioBufferSourceNode;from:number;to:number}
type Signal={input:GainNode;c:Clip;bus:GainNode;nodes:AudioNode[];gain:GainNode;sources:Map<string,Source>}

function release(x:Signal){
  for(const {node} of x.sources.values()){
    node.onended=null;node.stop();node.disconnect()
  }
  x.sources.clear();x.input.disconnect();x.nodes.forEach(n=>n.disconnect())
}
const cacheSize=40
const step=(c:Clip,f:number)=>gain(atKey(c,f).db)*audioFade(c,f)
function envelope(ctx:AudioContext,c:Clip,x:Signal,zero:number,origin:number,at:number,fps:number){
 const v=x.gain.gain
 const now=Math.max(ctx.currentTime,zero+at/hz)
 const begin=Math.max(0,(now-zero-origin/hz)*fps)
 const duration=(c.len-begin)/fps
 v.cancelScheduledValues(0)
 if(!c.keys.length&&!afIn(c)&&!afOut(c)||duration<=.0001){
    v.value=step(c,begin)
    return
 }
 // Four seconds of subframe points at a time. Long clips are extended
 // on the next page to keep cost bounded while changing the inspector.
 const span=Math.min(5,duration)
 const values=new Float32Array(Math.max(2,Math.ceil(span*200)+1))
 for(let i=0;i<values.length;i++)values[i]=step(c,begin+span*fps*i/(values.length-1))
 v.setValueCurveAtTime(values,now,span)
}
export class Scheduler{
 private taps=new Map<string,{key:number;node:AudioBufferSourceNode;gain:GainNode;out:AudioNode[]}>()
 private jogged=0
 private lastTap=0
 private pages=new Map<string,Page>()
 private live=new Map<string,Signal>()
 private handled=new Set<string>()
 private stamp=0
 private inFlight=0
 private session=-1
 private active=false
 private timer=0
 private ready=0
 private sequence?:Sequence
 constructor(private refresh:()=>void){}
 clear(){
   this.stop()
   this.pages.clear();this.handled.clear()
   clearTimeout(this.timer);this.timer=0
 }
 private stop(){
   this.noTaps()
   this.live.forEach(release);this.live.clear()
   this.active=false;this.ready=0
 }
 has(id:string){return this.handled.has(id)}
 private request(){
   if(this.inFlight>=4)return
   const todo=Array.from(this.pages.values()).filter(p=>!p.pending&&!p.failed&&!p.buffer&&p.stamp===this.stamp).sort((a,b)=>a.priority-b.priority)
   while(this.inFlight<4&&todo.length){
     const p=todo.shift()!
     p.pending=true;this.inFlight++
     call<Float32Array>('pcm',{page:p.page,hash:p.hash}).then(samples=>{
       if(this.pages.get(p.key)!==p)return
       if(!samples.length){this.pages.delete(p.key);return}
       if(samples.length!==pageSize*2)throw Error('无效音频分段')
       const buffer=new AudioBuffer({length:pageSize,numberOfChannels:2,sampleRate:hz})
       buffer.getChannelData(0).set(samples.subarray(0,pageSize))
       buffer.getChannelData(1).set(samples.subarray(pageSize))
       p.buffer=buffer
     }).catch(()=>{p.failed=true}).finally(()=>{
       this.inFlight--;p.pending=false
       if(this.pages.get(p.key)===p&&(clock.playing||this.listen())&&p.stamp===this.stamp)this.refresh()
       this.request()
     })
   }
 }
 private page(a:Asset,page:number,priority:number){
   const key=a.hash+':'+page
   let item=this.pages.get(key)
   if(!item){
     item={key,hash:a.hash,page,stamp:this.stamp,priority}
     this.pages.set(key,item)
   }
   item.priority=item.stamp===this.stamp?Math.min(item.priority,priority):priority
   item.stamp=this.stamp
   return item
 }
 private collect(rows:Row[],s:Sequence,assets:Map<string,Asset>){
   const frame=clock.frame,play=clock.playing,start=toSample((play?clock.first:frame)/s.fps)
   const limit=play?Math.min(clock.right,frame+s.fps*1.32):frame+s.fps*.85
   const now=toSample(frame/s.fps)-start,horizon=toSample(limit/s.fps)-start
   const list:Piece[]=[]
   for(const row of rows){
     const t=row.t
     if(t.muted||t.type==='text')continue
     for(let i=first(row,frame);i<row.clips.length;i++){
       const orig=row.clips[i]
       if(orig.start>=limit)break
       const c=state.draft?.id===orig.id?state.draft:state.layers?.get(orig.id)??orig
       if(end(c)<=frame||c.freeze||c.muted||c.speed!==1)continue
       const a=assets.get(c.asset!)
       if(!a||a.offline||a.changed||!a.audio)continue
       const origin=toSample(c.start/s.fps)-start
       const tail=toSample((play?Math.min(clock.right,end(c)):end(c))/s.fps)-start
       let from=Math.max(now,origin),offset=toSample(c.offset)+from-origin
       const group:Piece[]=[]
       let failed=false
       while(from<tail&&from<horizon&&offset<toSample(a.duration)){
         const page=Math.floor(offset/pageSize)
         const p=this.page(a,page,from-now)
         if(p.failed){failed=true;break}
         const to=Math.min(tail,from+pageSize-offset%pageSize)
         group.push({p,t,c,from,to,origin,offset:offset%pageSize})
         offset+=to-from;from=to
       }
       if(failed||!group.length)continue
       this.handled.add(c.id)
       list.push(...group)
     }
   }
   if(this.pages.size>cacheSize){
     const unused=Array.from(this.pages.values()).filter(p=>!p.pending&&p.stamp!==this.stamp).sort((a,b)=>a.stamp-b.stamp)
     for(const p of unused){
       if(this.pages.size<=cacheSize)break
       this.pages.delete(p.key)
     }
   }
   if(play||this.listen()){clearTimeout(this.timer);this.timer=0;this.request()}
   else if(!this.timer)this.timer=window.setTimeout(()=>{this.timer=0;this.request()},85)
   return list
 }
 private schedule(x:Piece,ctx:AudioContext,bus:GainNode,seq:Sequence){
   if(!x.p.buffer)return
   let channel=this.live.get(x.c.id)
   if(channel&&(channel.bus!==bus||channel.c!==x.c&&(
      channel.c.start!==x.c.start||channel.c.offset!==x.c.offset||channel.c.len!==x.c.len||channel.c.asset!==x.c.asset||channel.c.voice!==x.c.voice||channel.c.denoise!==x.c.denoise
   ))){
      release(channel);channel=undefined
   }
   if(!channel){
     const input=ctx.createGain()
     channel={input,bus,c:x.c,...monitorChain(ctx,input,x.c,bus,1),sources:new Map()}
     this.live.set(x.c.id,channel)
   }
   const before=channel.sources.has(x.p.key)
   if(before&&channel.c===x.c)return
   channel.c=x.c
   envelope(ctx,x.c,channel,this.ready,x.origin,Math.max(0,x.origin),seq.fps)
   if(before)return
   const when=this.ready+x.from/hz
   const late=Math.max(0,Math.ceil((ctx.currentTime-when)*hz))
   if(x.to-x.from<=late)return
   const node=ctx.createBufferSource()
   node.buffer=x.p.buffer
   node.connect(channel.input)
   const live=channel
   channel.sources.set(x.p.key,{node,from:x.from,to:x.to})
   node.onended=()=>{
     node.disconnect()
     if(live.sources.get(x.p.key)?.node===node)live.sources.delete(x.p.key)
   }
   node.start(when+late/hz,(x.offset+late)/hz,(x.to-x.from-late)/hz)
 }
 private listen(){
   return state.scrub&&!state.modal&&!state.mute&&clock.frame===clock.jogAt&&performance.now()-clock.jogTime<175
 }
 private noTaps(){
   for(const x of this.taps.values()){
     x.node.onended=null;x.node.stop();x.node.disconnect();x.out.forEach(n=>n.disconnect())
   }
   this.taps.clear()
 }
 private scrub(pieces:Piece[],seq:Sequence,ranges:Interval[]){
   const now=performance.now()
   if(!this.listen()){
     if(!state.scrub||state.mute||state.modal)this.noTaps()
     return
   }
   if(this.jogged===clock.jog)return
   const relevant=pieces.filter(x=>x.from===0)
   if(!relevant.length||relevant.some(x=>!x.p.buffer)&&now-clock.jogTime<75)return
   if(now-this.lastTap<26){this.refresh();return}
   const ctx=mixer(),time=ctx.currentTime+.004
   // Fade out the outgoing grain so rapid direction changes never hard cut it.
   for(const x of this.taps.values()){
     x.gain.gain.cancelAndHoldAtTime(time)
     x.gain.gain.linearRampToValueAtTime(0,time+.004)
     x.node.stop(time+.005)
   }
   this.taps.clear()
   this.jogged=clock.jog;this.lastTap=now
   for(const x of relevant){
     const duration=Math.min(.082,x.to/hz)
     if(!x.p.buffer||duration<.005)continue
     const volume=step(x.c,clock.frame-x.c.start)
     const bus=route(x.t,seq,clock.frame,ranges)
     const node=ctx.createBufferSource()
     node.buffer=x.p.buffer
     const chain=monitorChain(ctx,node,x.c,bus,0)
     const g=chain.gain.gain,edge=Math.min(.004,duration*.25)
     g.setValueAtTime(0,time)
     g.linearRampToValueAtTime(volume,time+edge)
     g.setValueAtTime(volume,time+duration-edge)
     g.linearRampToValueAtTime(0,time+duration)
     const signal={key:this.jogged,node,gain:chain.gain,out:chain.nodes}
     this.taps.set(x.c.id,signal)
     node.onended=()=>{
       node.disconnect();chain.nodes.forEach(n=>n.disconnect())
       if(this.taps.get(x.c.id)===signal)this.taps.delete(x.c.id)
     }
     node.start(time,x.offset/hz,duration)
   }
 }
 update(seq:Sequence,rows:Row[],assets:Map<string,Asset>,ranges:Interval[]){
   this.handled.clear();this.stamp++
   if(this.session!==clock.session||this.sequence!==seq||state.source){
     this.stop()
     this.session=clock.session;this.sequence=seq
   }
   if(state.source||clock.rate!==1&&clock.playing)return
   const pieces=this.collect(rows,seq,assets)
   if(!clock.playing)return this.scrub(pieces,seq,ranges)
   for(const [id,x] of this.live)if(!this.handled.has(id)&&(!x.sources.size||end(x.c)<=clock.frame||!pieces.some(piece=>piece.c.id===id))){
     release(x);this.live.delete(id)
   }
   if(!pieces.length)return
   if(!this.active){
     if(pieces.some(x=>x.from<=hz*.08&&!x.p.buffer)&&state.modal?.name!=='voice'&&clock.prime())return
     this.ready=clock.sync(mixer())
     this.active=true
   }
   const tracks=new Map<string,GainNode>()
   for(const x of pieces){
     const bus=tracks.get(x.t.id)||route(x.t,seq,clock.frame,ranges)
     tracks.set(x.t.id,bus)
     this.schedule(x,mixer(),bus,seq)
   }
 }
}
