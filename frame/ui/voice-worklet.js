// This processor encodes the microphone input only. No output is written to speakers.
class LocalRecorder extends AudioWorkletProcessor{
 constructor(){
    super()
    this.writing=false;this.n=0;this.peak=0;this.samples=0
    this.data=new ArrayBuffer(12288);this.bytes=new Uint8Array(this.data)
    this.port.onmessage=({data})=>{
      if(data==='record'){this.n=0;this.samples=0;this.writing=true;this.port.postMessage('ready')}
      if(data==='stop'){this.writing=false;this.flush();this.port.postMessage('ended')}
    }
 }
 flush(){
   if(!this.n)return
   const data=this.data.slice(0,this.n*3)
   this.port.postMessage({data},[data]);this.n=0
 }
 process(inputs){
   const ch=inputs[0]?.[0]
   if(!ch)return true
   const bytes=this.bytes
   for(let i=0;i<ch.length;i++){
     const x=ch[i]
     this.peak=Math.max(this.peak,Math.abs(x))
     if(this.writing){
       const v=Math.max(-8388608,Math.min(8388607,Math.round(x*8388608))),k=this.n*3
       bytes[k]=v&255;bytes[k+1]=(v>>8)&255;bytes[k+2]=(v>>16)&255
       if(++this.n===4096)this.flush()
     }
   }
   this.samples+=ch.length
   if(this.samples>=1920){this.port.postMessage({peak:this.peak});this.samples=0;this.peak=0}
   return true
 }
}
registerProcessor('zx-record',LocalRecorder)
