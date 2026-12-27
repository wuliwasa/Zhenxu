
import {type FontRequest,type Contours,type World,validPaths,titleKey,checkWorld,type Resources,type ModelStamp,validThree} from '../core/world'
import {assert, type Asset} from '../core/model'
import {processTask} from './tracking'
import {openFamily} from '../core/fonts'
import {children,Serial,run} from './system'
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process'
import {createInterface} from 'node:readline'
import {promises as f} from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {checkAssets} from './projects'

const fifo=new Serial()
let process3:ChildProcessWithoutNullStreams|undefined
let idle:NodeJS.Timeout|undefined
let waiting:((e:Error|null,data?:string)=>void)|undefined
export function closeGlyphs(){
 clearTimeout(idle)
 const worker=process3
 if(!worker)return
 process3=undefined
 waiting?.(Error('轮廓服务已结束'))
 try{worker.kill()}catch{}
}
let familyCache:string[]|undefined
export async function systemFonts(){
 if(familyCache)return familyCache
 const dir=path.basename(__dirname)==='app.asar'?path.dirname(__dirname):__dirname
 const {stdout}=await run(path.join(dir,'glyphs.exe'),['--list'],{timeout:7000,max:4*1024*1024})
 const values=JSON.parse(stdout.toString('utf8'))
 if(!Array.isArray(values))throw Error('本机字体列表不可用')
 return familyCache=values.filter(x=>typeof x==='string'&&x.trim()&&x.length<=128)
}
function service(){
 if(process3&&!process3.killed)return process3
 const dir=path.basename(__dirname)==='app.asar'?path.dirname(__dirname):__dirname
 const child=process3=spawn(path.join(dir,'glyphs.exe'),['--pipe'],{windowsHide:true,shell:false,stdio:'pipe'})
 children.add(child)
 const fail=()=>{if(child===process3)closeGlyphs()}
 const read=createInterface({input:child.stdout,crlfDelay:Infinity})
 read.on('line',line=>{if(child===process3)waiting?.(null,line)})
 child.on('error',fail);child.stdin.on('error',fail)
 child.stderr.resume()
 child.once('close',()=>{children.delete(child);fail();read.close()})
 return child
}
export function glyphs(list:FontRequest[]){
 assert(Array.isArray(list)&&list.length>0&&list.length<=36,'请检查文字图层数')
 const requests=list.map(q=>{
   assert(q&&typeof q.family==='string'&&q.family.length<=128&&q.family.trim()&&typeof q.text==='string'&&q.text.length<=180&&q.text.trim()&&q.text.split('\n').length<=12&&typeof q.italic==='boolean'&&typeof q.bold==='boolean','三维文字最多 180 个字符和 12 行，请核对字体与样式')
   return {text:q.text,family:q.family,bold:q.bold,italic:q.italic}
 })
 assert(fifo.pending<16,'文字轮廓正在排队，请稍候')
 return fifo.do(async()=>{
   const kit=requests.filter(q=>openFamily(q.family))
   const local=requests.filter(q=>!openFamily(q.family))
   const shapes=kit.length?await processTask<Contours[]>({mode:'open-fonts-3d',requests:kit}):[]
   assert(shapes.length===kit.length&&shapes.every((s,i)=>validPaths(s,kit[i].text.split('\n').length)),'无法提取内置字体轮廓')
   if(!local.length)return shapes
   clearTimeout(idle)
   const child=service()
   try{
     const data=await new Promise<string>((resolve,reject)=>{
        const alarm=setTimeout(()=>closeGlyphs(),12000)
        waiting=(e,line)=>{
           waiting=undefined;clearTimeout(alarm)
           if(e)reject(e)
           else resolve(line!)
        }
        child.stdin.write(JSON.stringify(local)+'\n','utf8')
     })
     const paths=JSON.parse(data)
     if(paths?.error)throw Error('文字轮廓提取失败 · '+String(paths.error).slice(0,120))
     assert(Array.isArray(paths)&&paths.length===local.length&&paths.every((a,i)=>validPaths(a,local[i].text.split('\n').length)),'无法提取立体字轮廓，请换一种字体')
     let a=0,b=0
     return requests.map(q=>openFamily(q.family)?shapes[a++]:paths[b++] as Contours)
   }finally{
     idle=setTimeout(closeGlyphs,20000)
     idle.unref()
   }
 })
}
export async function withOutlines(d:World){
 checkWorld(d)
 const missing=new Map<string,FontRequest>()
 for(const a of d.nodes)if(a.text&&a.kind==='text'&&!a.text.paths)missing.set(titleKey(a.text),a.text)
 if(!missing.size){checkWorld(d,true);return d}
 const paths=await glyphs([...missing.values()]),byKey=new Map([...missing.keys()].map((k,i)=>[k,paths[i]]))
 const out=structuredClone(d)
 for(const a of out.nodes)if(a.text&&a.kind==='text'&&!a.text.paths)a.text.paths=byKey.get(titleKey(a.text))
 checkWorld(out,true);return out
}

// A standard top-level MOV user type box. Only the internal editable source
// contains it. Normal renders decode picture pixels, never these attachments.
const tag=Buffer.from('75756964d5216f85fa8e4501a40c394b7336129c','hex')
const digest=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex')
export function filesOf(d:World,models:Resources){
 const needed=checkWorld(d,true),data=new Map<string,Uint8Array>()
 for(const item of needed){
    const bytes=models.get(item.key)
    assert(bytes instanceof Uint8Array&&bytes.byteLength===item.bytes,'缺少三维模型 · '+item.name)
    data.set(item.key,bytes)
 }
 return data
}
export async function stampWorld(file:string,d:World,models:Resources){
 const src=filesOf(d,models)
 const list:ModelStamp[]=[]
 if(!src.size)return list
 let len=24
 for(const [key,data] of src){
    len+=data.length
    list.push({key,size:data.length,hash:digest(data)})
 }
 const header=Buffer.alloc(24)
 header.writeUInt32BE(len);tag.copy(header,4)
 const out=await f.open(file,'a')
 try{
   await out.writeFile(header)
   for(const data of src.values())await out.writeFile(data)
   await out.sync()
 }finally{await out.close()}
 return list
}
export async function readWorld(asset:Asset){
 const record=asset.world
 assert(record&&validThree(record)&&asset.kind==='video'&&asset.alpha&&!asset.audio,'这段素材没有可编辑的三维合成')
 const rows=record.models
 const files=new Map<string,Uint8Array>()
 if(!rows.length)return files
 const clone={...asset};await checkAssets([clone])
 assert(!clone.offline&&!clone.changed,'三维原片离线或已更改，请先重新链接')
 const input=await f.open(clone.path,'r')
 try{
   const size=rows.reduce((s,m)=>s+m.size,24)
   let pos=clone.size-size
   const part=async(n:number)=>{
      const data=new Uint8Array(n)
      let offset=0
      while(offset<n){
         const {bytesRead}=await input.read(data,offset,n-offset,pos)
         assert(bytesRead>0,'三维模型缺少数据，请用原始合成文件重新链接')
         offset+=bytesRead;pos+=bytesRead
      }
      return data
   }
   assert(pos>=8,'不完整的三维源文件')
   const head=Buffer.from(await part(24))
   assert(head.readUInt32BE()===size&&head.subarray(4).equals(tag),'三维源文件未保留可编辑模型，请使用原始合成文件')
   for(const item of rows){
     const data=await part(item.size)
     assert(digest(data)===item.hash,'内嵌模型校验失败，请检查原片')
     files.set(item.key,data)
   }
   return files
 }finally{await input.close()}
}
