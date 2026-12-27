
import {type Spatial,fold,speakers,lowCutoff,fieldFilter,matrixAt} from '../core/spatial'
import type {Track} from '../core/model'

type Preview={values:ReadonlyMap<string,Spatial|null>;solo:number;only:string;inspect:boolean}
let preview:Preview|null|undefined
const foldMode:Preview={values:new Map(),solo:-1,only:'',inspect:false}
let automatic=false
const current=()=>preview===undefined?automatic?foldMode:undefined:preview
export function liveSurround(active:boolean){automatic=active}
/** The sound card only needs two channels. Six independent mono buses feed either
 * one speaker at unity or a stereo fold-down. This path cannot affect export. */
export function previewField(x?:Preview|null){preview=x}
export const previewing=()=>!!current()
export class FieldDesk{
 inputs:GainNode[]=[]
 meters:AnalyserNode[]=[]
 control:GainNode[]=[]
 data=new Float32Array(2048)
 muted=-2
 driving?:Preview
 out:ChannelMergerNode
 constructor(public ctx:AudioContext,target:AudioNode){
   this.out=ctx.createChannelMerger(2)
   this.out.connect(target)
   for(const _ of speakers){
     const g=ctx.createGain(),a=ctx.createAnalyser()
     g.channelCount=1;g.channelCountMode='explicit'
     this.inputs.push(g);this.meters.push(a)
     g.connect(a)
     for(let ch=0;ch<2;ch++){
       const v=ctx.createGain()
       v.gain.value=0
       g.connect(v);v.connect(this.out,0,ch);this.control.push(v)
     }
   }
   this.update()
 }
 update(){
   const solo=current()?.solo??-1
   if(solo===this.muted)return
   const first=this.muted===-2
   this.muted=solo
   const level=solo>=0?speakers.flatMap((_,i)=>i===solo?[1,1]:[0,0]):[1,0,0,1,fold,fold,0,0,fold,0,0,fold]
   this.control.forEach((g,i)=>{
     if(first)g.gain.value=level[i]
     else g.gain.setTargetAtTime(level[i],this.ctx.currentTime,.005)
   })
 }
 peaks(){
  return this.meters.map(a=>{
    a.getFloatTimeDomainData(this.data)
    let peak=0
    for(const sample of this.data)peak=Math.max(peak,Math.abs(sample))
    return Math.max(-72,20*Math.log10(peak))
  })
 }
 release(){this.out.disconnect();for(const g of this.inputs)g.disconnect();for(const v of this.control)v.disconnect()}
}
export class FieldStrip{
 split:ChannelSplitterNode
 factors:GainNode[]=[]
 last=new Float64Array(12).fill(NaN)
 now=new Float64Array(12)
 filter:BiquadFilterNode
 send:GainNode
 filtered=false
 constructor(private desk:FieldDesk,private source:GainNode){
   const {ctx}=desk
   this.split=ctx.createChannelSplitter(2)
   source.connect(this.split)
   this.filter=ctx.createBiquadFilter()
   this.filter.type='lowpass';this.filter.frequency.value=lowCutoff;this.filter.Q.value=-3.0103
   this.send=ctx.createGain()
   this.send.connect(desk.inputs[3])
   for(let j=0;j<12;j++){
     const g=ctx.createGain(),out=desk.inputs[j>>1]
     g.gain.value=0;this.split.connect(g,j%2);g.connect((j>>1)===3?this.send:out)
     this.factors.push(g)
   }
 }
 render(t:Track,f:number){
   const r=current(),desk=this.desk
   if(!r)return
   const p=r.values.has(t.id)?r.values.get(t.id)||undefined:t.spatial
   const low=fieldFilter(p)
   if(low!==this.filtered){
    this.send.disconnect();this.filter.disconnect()
    if(low)this.send.connect(this.filter).connect(desk.inputs[3])
    else this.send.connect(desk.inputs[3])
    this.filtered=low
   }
   const mute=r.only&&r.only!==t.id
   if(!mute)matrixAt(p,f,this.now)
   else this.now.fill(0)
   for(let i=0;i<12;i++){
    if(Math.abs(this.now[i]-this.last[i])<1e-5)continue
    const g=this.factors[i].gain
    if(Number.isNaN(this.last[i]))g.value=this.now[i]
    else g.setTargetAtTime(this.now[i],desk.ctx.currentTime,.005)
    this.last[i]=this.now[i]
   }
 }
 release(){
   this.source.disconnect(this.split)
   this.split.disconnect();this.filter.disconnect();this.send.disconnect()
   for(const g of this.factors)g.disconnect()
 }
}
