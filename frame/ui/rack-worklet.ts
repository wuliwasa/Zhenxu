
import {StereoRack,type Rack} from '../core/rack'
declare class AudioWorkletProcessor{port:MessagePort}
declare function registerProcessor(id:string,ctor:any):void
class Processor extends AudioWorkletProcessor{
 rack:StereoRack
 next?:StereoRack
 blockL=new Float32Array(512)
 blockR=new Float32Array(512)
 fade=0
 stopped=false
 constructor(info:{processorOptions:{rack:Rack}}){
   super()
   this.rack=new StereoRack(info.processorOptions.rack)
   this.port.onmessage=({data})=>{
     if(data.stop){this.stopped=true;return}
     if(data.reset){this.rack=new StereoRack(data.rack);this.fade=0;this.next=undefined}
     else{this.next=new StereoRack(data.rack);this.fade=0}
   }
 }
 process(ins:Float32Array[][],outs:Float32Array[][]){
   if(this.stopped)return false
   const [left,right]=outs[0],len=left.length
   const [a,b]=ins[0]||[]
   if(a){left.set(a);right.set(b||a)}
   else{left.fill(0);right.fill(0)}
   const next=this.next
   if(next){
     if(this.blockL.length<len){this.blockL=new Float32Array(len);this.blockR=new Float32Array(len)}
     this.blockL.set(left);this.blockR.set(right)
   }
   this.rack.run(left,right,len)
   if(next){
     next.run(this.blockL,this.blockR,len)
     for(let i=0;i<len;i++){
       const x=Math.min(1,++this.fade/384)
       left[i]+=(this.blockL[i]-left[i])*x;right[i]+=(this.blockR[i]-right[i])*x
     }
     if(this.fade>=384){this.rack=next;this.next=undefined}
   }
   return true
 }
}
registerProcessor('zx-inserts',Processor)
