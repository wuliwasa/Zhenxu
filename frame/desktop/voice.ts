import {promises as f} from 'node:fs'
import path from 'node:path'
import type {FileHandle} from 'node:fs/promises'
import {active,assert,clamp,uid,usableName} from '../core/model'
import {mix0} from '../core/sound'
import {type Projects} from './projects'
import {probe} from './media'
import {uniquePath,log,Serial} from './system'
const rate=48000
const limit=rate*6*3600
function header(count:number){
 const b=Buffer.alloc(44)
 b.write('RIFF');b.writeUInt32LE(36+count*3+(count%2),4);b.write('WAVEfmt ',8)
 b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22)
 b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*3,28);b.writeUInt16LE(3,32);b.writeUInt16LE(24,34)
 b.write('data',36);b.writeUInt32LE(count*3,40)
 return b
}
async function put(file:FileHandle,bytes:Buffer,pos:number){
 for(let at=0;at<bytes.length;){
    const result=await file.write(bytes,at,bytes.length-at,pos+at)
    if(!result.bytesWritten)throw Error('配音文件无法继续写入，请检查磁盘空间。')
    at+=result.bytesWritten
 }
}
type Take={handle:FileHandle;file:string;project:string;sequence:string;epoch:number;name:string;start:number;max:number;skip:number;count:number;token:string;order:number;last:number;duplicate?:boolean}
export type VoiceOptions={sequence:string;start:number;duration?:number;name:string;shift?:number;mutePrior?:boolean}
export class VoiceWriter{
 private item?:Take
 private serial=new Serial()
 constructor(private repo:Projects){}
 get active(){return !!this.item||this.serial.pending>0}
 get file(){return this.item?.file}
 begin(x:VoiceOptions){
  return this.serial.do(async()=>{
    const p=this.repo.require(),s=active(p)
    assert(!this.item&&s.id===x.sequence&&Number.isSafeInteger(x.start)&&x.start>=0&&x.start<1e8,'时间线已变化，请重新准备录音')
    const folder=path.dirname(this.repo.file),space=await f.statfs(folder)
    const duration=x.duration==null?limit:Math.round(x.duration*rate/s.fps)
    assert(Number.isSafeInteger(duration)&&duration>0&&duration<=limit&&space.bavail*space.bsize>Math.min(duration*3+16*1024**2,90*1024**2),'请检查配音时长与工程盘空间，单次最长 6 小时')
    const shift=clamp(Math.round(Number(x.shift)||0),-1200,1200)*48
    const name=usableName(String(x.name||'现场配音').trim().slice(0,72)||'现场配音')
    const file=await uniquePath(folder,'配音 · '+name,'.wav')
    const fd=await f.open(file,'wx')
    const count=Math.min(Math.max(0,-shift),duration)
    try{
      await put(fd,header(count),0)
      if(count)await put(fd,Buffer.alloc(count*3),44)
    }catch(e){await fd.close().catch(log);await f.unlink(file).catch(log);throw e}
    const token=uid()
    this.item={handle:fd,file,project:p.id,sequence:s.id,epoch:this.repo.epoch,name,start:x.start,max:duration,skip:Math.max(0,shift),count,token,order:0,last:0,duplicate:x.mutePrior===true}
    return {token,max:duration}
  })
 }
 push(token:string,order:number,data:ArrayBuffer){
  return this.serial.do(async()=>{
    const rec=this.item
    assert(rec&&rec.token===token&&rec.order===order&&data instanceof ArrayBuffer&&data.byteLength<=98304&&data.byteLength%3===0,'配音数据不连续，请检查音频设备')
    rec.order++
    const skip=Math.min(rec.skip,data.byteLength/3),count=Math.min(rec.max-rec.count,data.byteLength/3-skip)
    rec.skip-=skip
    if(count>0){
      await put(rec.handle,Buffer.from(data,skip*3,count*3),44+rec.count*3)
      rec.count+=count
      if(rec.count-rec.last>=rate*2){
         await put(rec.handle,header(rec.count),0);rec.last=rec.count
      }
    }
    return {samples:rec.count,full:rec.count>=rec.max}
  })
 }
 finish(token?:string,allowEmpty=false){
   return this.serial.do(async()=>{
     const rec=this.item
     if(!rec&&allowEmpty)return
     assert(rec&&(!token||rec.token===token),'没有正在写入的配音')
     this.item=undefined
     try{
       if(rec.count%2)await put(rec.handle,Buffer.alloc(1),44+rec.count*3)
       await put(rec.handle,header(rec.count),0);await rec.handle.sync()
     }finally{await rec.handle.close()}
     if(!rec.count){
       await f.unlink(rec.file).catch(log)
       if(allowEmpty)return
       throw Error('没有收到音频采样，请检查输入设备。')
     }
     try{
       const a=await probe(rec.file)
       const p=this.repo.require(),s=active(p)
       assert(this.repo.epoch===rec.epoch&&p.id===rec.project&&s.id===rec.sequence,'原工程已切换')
       const len=Math.max(1,Math.round(rec.count*s.fps/rate))
       const ops:any[]=[{op:'import',media:[a]}]
       if(rec.duplicate)for(const t of s.tracks){
          const old=t.clips[0]
          if(t.type==='audio'&&!t.locked&&t.clips.length===1&&!t.muted&&t.mix?.role==='voice'&&old&&!old.locked&&old.note==='配音录制'&&old.start===rec.start&&old.name===rec.name)ops.push({op:'track',id:t.id,patch:{muted:true}})
       }
       ops.push({op:'newTrack',type:'audio',name:'配音 · '+rec.name},{op:'track',id:'$last',patch:{mix:{...mix0,role:'voice'}}},{op:'add',asset:a.id,track:'$last',start:rec.start,len,patch:{name:rec.name,note:'配音录制'}})
       const saved=await this.repo.edit(ops,'录入本地配音',p.revision,'本机',true,p.id)
       return {file:rec.file,id:saved.ids.at(-1),samples:rec.count,start:rec.start}
     }catch(e){return {file:rec.file,samples:rec.count,error:'录音已保存，未加入时间线。'+(e as Error).message}}
   })
 }
}
