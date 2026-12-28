'use strict'
// Portable package format: uint32le manifest byte count, UTF-8 manifest,
// then exact file bytes in manifest order. Offsets and sizes are 64-bit.
// No embedded shell script, machine-local path or saved user preference.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const manifest='安装文件校验.json'
const installer='帧序安装.exe'
const prev=path.resolve(__dirname,'../../../bench/安装记录')
const csc='C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe'
const hash=data=>createHash('sha256').update(data).digest('hex')
function regular(file,dir=false){
 const st=fs.lstatSync(file)
 assert(!st.isSymbolicLink()&&(dir?st.isDirectory():st.isFile())&&path.relative(file,fs.realpathSync.native(file))==='', '不接受链接或特殊文件 '+file)
 return st
}
function check(doc){
 assert(doc.name==='帧序'&&/^\d+\.\d+\.\d+$/.test(doc.version)&&Array.isArray(doc.sha256)&&doc.sha256.length>0&&doc.sha256.length<100000,'安装清单不正确')
 let total=0
 const seen=new Set()
 for(const row of doc.sha256){
   assert(Array.isArray(row)&&row.length===3)
   const [name,size,sum]=row
   assert(typeof name==='string'&&name.length<245&&!/[\/:*?"<>|\x00-\x1f]/.test(name)&&!seen.has(name.toLowerCase()),'路径不正确或重复 '+name)
   const parts=name.split('\\')
   assert(!['工程','缓存','数据','音乐库',manifest].includes(parts[0])&&parts.every(v=>v&&!/[. ]$/.test(v)&&!/^(?:con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$)(?:\.|$)/i.test(v)),'不支持此清单路径 '+name)
   assert(!/\.(?:zxproj|zxrec|log|mp3|mp4|wav|mkv|mov|webm|pyc)$/i.test(name)&&!parts.some(v=>/^\.env(?:\.|$)/i.test(v)),'拒绝打包运行期间生成的文件 '+name)
   assert(Number.isSafeInteger(size)&&size>=0&&typeof sum==='string'&&/^[a-f0-9]{64}$/.test(sum))
   total+=size
   seen.add(name.toLowerCase())
 }
 assert(Number.isSafeInteger(total)&&total===doc.size)
 for(const key of ['帧序.exe','resources\\app.asar','zx-agent.exe'])assert(seen.has(key),'缺少组件 '+key)
}
// Trust only the release builder's own previous checksums. Never use another
// machine's existing manifest as authority to overwrite a file.
function lightweight(doc){return doc.sha256.some(([name])=>name==='resources\\engines\\lite.json')}
function trusted(history,version,lite){
 if(!fs.existsSync(history))return []
 regular(history,true)
 const result=[]
 for(const name of fs.readdirSync(history).sort()){
   if(!/^[\da-f]{64}\.json$/.test(name))continue
   const file=path.join(history,name)
   if(regular(file).size>64*1024**2)continue
   const body=fs.readFileSync(file)
   assert(hash(body)+'.json'===name,'历史清单校验失败 '+name)
   const doc=JSON.parse(body.toString('utf8').replace(/^\uFEFF/,'')),v=doc.version
   if(lightweight(doc)!==lite)continue
   if(/^\d+\.\d+\.\d+$/.test(v)&&v.localeCompare(version,'en',{numeric:true})<=0)result.push(hash(body))
 }
 return result
}
function pack(source,file,raw,doc){
 const fd=fs.openSync(file,'wx'),block=Buffer.allocUnsafe(1024*1024),whole=createHash('sha256')
 function write(buf){
   whole.update(buf)
   let pos=0
   while(pos<buf.length){
     const n=fs.writeSync(fd,buf,pos,buf.length-pos)
     assert(n,'写入安装数据失败')
     pos+=n
   }
 }
 try{
   const header=Buffer.alloc(4);header.writeUInt32LE(raw.length)
   write(header);write(raw)
   let done=0
   for(const [name,size,sum] of doc.sha256){
     const input=path.join(source,name),sha=createHash('sha256')
     assert(regular(input).size===size,'文件长度不一致 '+name)
     const src=fs.openSync(input,'r')
     try{
       let count=0
       for(;;){
         const n=fs.readSync(src,block,0,block.length,null)
         if(!n)break
         const data=block.subarray(0,n)
         count+=n;sha.update(data);write(data)
       }
       assert(count===size&&sha.digest('hex')===sum,'源文件校验失败 '+name)
     }finally{fs.closeSync(src)}
     if(++done%1000===0)console.log('打包',done,'/',doc.sha256.length)
   }
   fs.fsyncSync(fd)
   return whole.digest('hex')
 }finally{fs.closeSync(fd)}
}
function build(source,out,history=prev,runtime=false){
 assert(source&&out&&process.platform==='win32','用法 node tools/setup/build.cjs <源文件夹> <安装输出文件夹>')
 source=path.resolve(source);out=path.resolve(out)
 regular(source,true)
 const rel=path.relative(source,out)
 assert(path.isAbsolute(rel)||rel.startsWith('..\\')||rel==='..','请将安装包放在源目录以外')
 const manifestPath=path.join(source,manifest)
 assert(regular(manifestPath).size<64*1024**2)
 let raw=fs.readFileSync(manifestPath)
 const doc=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''))
 check(doc)
 const lite=lightweight(doc),old=trusted(history,doc.version,lite)
 // Keep first-party development sources and workstation QA notes out of the
 // team installer. All redistributable license/source folders remain intact.
 const developer=hash(raw)
 if(runtime){
   doc.sha256=doc.sha256.filter(([name])=>!/^源码[\\/]/.test(name)&&!['源码和构建.md','本机验收记录.md'].includes(name))
   doc.size=doc.sha256.reduce((sum,x)=>sum+x[1],0)
   check(doc)
   raw=Buffer.from(JSON.stringify(doc))
   if(!old.includes(developer))old.push(developer)
 }
 fs.mkdirSync(out,{recursive:true});regular(out,true)
 const title=(lite?'帧序轻量版-':'帧序-')+doc.version+'.bin',target=path.join(out,title),exe=path.join(out,lite?'帧序轻量版安装.exe':installer)
 assert(!fs.existsSync(target)&&!fs.existsSync(exe),'输出目录已有同名安装包，请使用其他目录')
 const stage=fs.mkdtempSync(path.join(out,'.zx-package-'))
 const bin=path.join(stage,title),temp=path.join(stage,installer),config=path.join(stage,'Release.cs')
 function publish(file,dest){
   try{fs.linkSync(file,dest)}catch(e){if(e.code==='EEXIST')throw e;fs.copyFileSync(file,dest,fs.constants.COPYFILE_EXCL)}
 }
 try{
   const digest=pack(source,bin,raw,doc)
   const size=fs.statSync(bin).size
   assert(size===doc.size+raw.length+4)
   const fields={Developer:developer,Version:doc.version,Payload:title,Hash:digest,Manifest:hash(raw),Trusted:old.join(','),BytesLabel:(doc.size/1e9).toFixed(2)+' GB'}
   const constants=Object.entries(fields).map(([k,v])=>'internal const string '+k+' = '+JSON.stringify(v)+';')
   constants.push('internal const long Bytes = '+size+'L;','internal static readonly bool Lite = '+lite+';')
   fs.writeFileSync(config,'\uFEFFinternal static class Release {\r\n'+constants.join('\r\n')+'\r\n}\r\n',{flag:'wx'})
   const icon=path.resolve(__dirname,'../../build/icon.ico')
   const flags=['/nologo','/utf8output','/codepage:65001','/platform:x64','/target:winexe','/optimize+','/out:'+temp,
      '/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Web.Extensions.dll','/r:Microsoft.CSharp.dll',
      '/win32manifest:'+path.join(__dirname,'app.manifest')]
   if(fs.existsSync(icon))flags.push('/win32icon:'+icon)
   execFileSync(csc,[...flags,config,path.join(__dirname,'Files.cs'),path.join(__dirname,'Setup.cs')],{stdio:'inherit',windowsHide:true})
   publish(bin,target);publish(temp,exe)
   const details={version:doc.version,entries:doc.sha256.length,bytes:size,package:target,sha256:digest,setup:exe,setupSHA256:hash(fs.readFileSync(exe)),priorManifests:old.length}
   console.log(JSON.stringify(details))
   return details
 }finally{
   for(const file of [temp,bin,config])if(fs.existsSync(file))fs.unlinkSync(file)
   fs.rmdirSync(stage)
 }
}
module.exports=build
if(require.main===module){
 try{build(process.argv[2],process.argv[3],prev,process.argv.includes('--runtime-only'))}catch(e){console.error(e.message);process.exitCode=1}
}
