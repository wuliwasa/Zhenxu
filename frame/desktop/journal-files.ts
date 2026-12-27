/** Local, versioned edit records. Kept apart from the disposable media cache.
 * Only fixed leaf names are derived from client requests. Read limits apply
 * before decompressing, and no paths in a record are used to open a file.
 */
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {createHash} from 'node:crypto'
import {gzip,gunzip} from 'node:zlib'
import {promisify} from 'node:util'
import {assert} from '../core/model'
import {type RunCard,journalRoutes,recordStates,stepKinds} from '../core/journal'
import {safeFolder,diskId} from './guard'
import {type Recording,MAX_RAW} from './record'
import {atomic,shortHash} from './system'
const zip=promisify(gzip),unzip=promisify(gunzip)
const header=16*1024
const sig=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex')
export const validRun=(id:string)=>typeof id==='string'&&/^[a-f0-9]{16}$/.test(id)
export function storeFolder(file:string,project:string){
 return path.join(path.dirname(file),'.帧序过程',shortHash(project))
}
export function recordFile(dir:string,id:string){
 assert(validRun(id),'记录编号无效')
 return path.join(dir,id+'.zxrec')
}
export function stillFile(dir:string,id:string,index:number){
 assert(validRun(id)&&Number.isInteger(index)&&index>=0&&index<4096,'回看帧编号无效')
 return path.join(dir,id+'-'+index+'.zxjpg')
}
export async function saveRecord(dir:string,r:Recording){
 const card=r.detail.card,location=recordFile(dir,card.id)
 const raw=Buffer.from(JSON.stringify(r))
 assert(raw.length<=MAX_RAW,'剪辑过程文件较大，请分批提交')
 const payload=await zip(raw,{level:3})
 const bytes=Buffer.from(JSON.stringify({format:'ZXE1',card,size:payload.length,stamp:sig(payload)})+'\n')
 assert(bytes.length<header,'记录信息过长，请精简剪辑要求')
 await safeFolder(dir)
 await atomic(location,Buffer.concat([bytes,payload]))
 return bytes.length+payload.length
}
function checkCard(raw:Buffer,project:string,id:string){
 const offset=raw.indexOf(10)+1
 assert(offset>1&&offset<header,'剪辑记录头部不完整')
 const h=JSON.parse(raw.toString('utf8',0,offset))
 const c:RunCard=h.card
 assert(h.format==='ZXE1'&&c?.project===project&&c.id===id&&validRun(c.session)&&Object.hasOwn(journalRoutes,c.source)&&Object.hasOwn(recordStates,c.state)&&
   [c.count,c.before,c.start,c.end,c.turns].every(Number.isSafeInteger)&&c.count>0&&c.count<=4096&&(c.wantPhotos==null||Number.isSafeInteger(c.wantPhotos)&&c.wantPhotos>=0&&c.wantPhotos<=c.count)&&[c.title,c.subject,c.model||'',c.error||''].every(x=>typeof x==='string'&&x.length<=600)&&
   Number.isInteger(h.size)&&h.size>0&&h.size<=MAX_RAW+1024**2&&/^[a-f0-9]{64}$/.test(h.stamp),'记录格式不符')
 return {card:c,size:h.size as number,stamp:h.stamp as string,offset}
}
export async function cardAt(dir:string,project:string,id:string){
 const file=recordFile(dir,id),info=await fs.lstat(file)
 assert(info.isFile()&&!info.isSymbolicLink()&&info.size<=MAX_RAW+1024**2+header,'剪辑记录不可用')
 const fd=await fs.open(file,'r')
 try{
   const buf=Buffer.alloc(Math.min(header,info.size))
   const {bytesRead}=await fd.read(buf)
   const parsed=checkCard(buf.subarray(0,bytesRead),project,id)
   assert(info.size===parsed.offset+parsed.size,'剪辑记录大小不符')
   return {card:parsed.card,bytes:info.size}
 }finally{await fd.close()}
}
export async function readRecord(dir:string,project:string,id:string):Promise<Recording>{
 await safeFolder(dir,false)
 const file=recordFile(dir,id)
 const stamp=await diskId(file)
 assert((await fs.stat(file)).size<=MAX_RAW+1024**2+header,'剪辑记录过大')
 const raw=await fs.readFile(file)
 assert(stamp===await diskId(file),'记录已更新，请重新选择')
 const h=checkCard(raw,project,id),tail=raw.subarray(h.offset)
 assert(tail.length===h.size&&sig(tail)===h.stamp,'剪辑记录校验未通过，原工程没有改动')
 const r:Recording=JSON.parse((await unzip(tail,{maxOutputLength:MAX_RAW})).toString('utf8'))
 const d=r?.detail
 assert(r?.schema===1&&Array.isArray(r.pool)&&Array.isArray(r.frames)&&Array.isArray(d?.steps)&&d?.steps.length===h.card.count&&r.frames.length===d.steps.length&&
    JSON.stringify(d.card)===JSON.stringify(h.card)&&(d.origin==null||typeof d.origin==='string')&&typeof d.brief==='string'&&Array.isArray(d.log)&&d.log.length<=4096&&d.log.every(x=>typeof x.text==='string'&&Number.isSafeInteger(x.time)&&(x.picture==null||typeof x.picture==='string'&&x.picture.length<=820000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(x.picture)))&&
    Array.isArray(d.scope)&&d.scope.every(t=>typeof t==='string')&&Array.isArray(d.requests)&&d.requests.every(x=>typeof x.model==='string'&&Number.isFinite(x.ms)&&Number.isSafeInteger(x.images)&&Number.isSafeInteger(x.time)&&[x.input,x.output].every(q=>q==null||Number.isSafeInteger(q)))&&
    d.steps.every((s,i)=>s&&typeof s.kind==='string'&&Object.hasOwn(stepKinds,s.kind)&&[s.name,s.title,s.why].every(t=>typeof t==='string')&&
      [s.frame,s.frames,s.w,s.h,s.time,s.clips,s.tracks,s.previous,s.branch].every(Number.isSafeInteger)&&s.previous<i&&s.previous>=-1&&s.w>0&&s.h>0&&s.fps>0&&s.fps<=120&&
      Number.isFinite(s.fps)&&Array.isArray(s.notes)&&s.notes.every(t=>typeof t==='string')),'剪辑记录内容无效')
 return r
}
export async function getStill(dir:string,id:string,i:number){
 const file=stillFile(dir,id,i),info=await fs.lstat(file).catch(()=>null)
 if(!info||!info.isFile()||info.isSymbolicLink()||info.size<100||info.size>5*1024**2)return
 const raw=await fs.readFile(file),b=raw.subarray(64)
 if(raw.toString('ascii',0,64)!==sig(b)||b[0]!==255||b[1]!==216)return
 return b
}
export async function putStill(dir:string,id:string,i:number,b:Buffer){
 const target=stillFile(dir,id,i)
 assert(b.length<=5*1024**2&&b.readUInt16BE(0)===0xffd8,'回看图片格式无效')
 await safeFolder(dir,false)
 await atomic(target,Buffer.concat([Buffer.from(sig(b)),b]))
}
