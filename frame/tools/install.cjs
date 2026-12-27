'use strict'
/**
 * Copies the verified Windows distribution into one user-requested directory.
 * No registry edits, drivers, file associations, shell commands or user profile changes.
 * An update never touches files outside the previous manifest, and refuses local edits.
 */
const fs=require('node:fs'),f=fs.promises,path=require('node:path'),{randomUUID}=require('node:crypto'),assert=require('node:assert/strict')
const {title,fileAt,digest,readList,verify}=require('../build/verify.cjs')
const work=path.resolve(__dirname,'..','..')
const source=path.join(work,'release','帧序')
const dest=process.argv[3]&&path.isAbsolute(process.argv[3])?path.resolve(process.argv[3]):''
assert(dest && dest!==path.parse(dest).root,'请明确指定独立安装目录，例如 node tools/install.cjs plan "D:\\Apps\\Zhenxu"')
const history=path.join(work,'bench','安装记录')
const mode=process.argv[2]||'plan'
assert(['plan','apply','check'].includes(mode)&&process.platform==='win32')
const exclusive=fs.constants.COPYFILE_EXCL
const stat=file=>f.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
const dirs=new Map()
function guard(dir){
 const key=path.resolve(dir)
 assert(key===dest||key.startsWith(dest+path.sep))
 if(dirs.has(key))return dirs.get(key)
 const task=(async()=>{
   if(key!==dest)await guard(path.dirname(key))
   let st=await stat(key)
   if(!st&&mode==='apply'){await f.mkdir(key);st=await f.lstat(key)}
   if(st)assert(st.isDirectory()&&!st.isSymbolicLink()&&(await f.realpath(key)).toLowerCase()===key.toLowerCase(),'目标目录不是普通目录 '+key)
 })()
 dirs.set(key,task);return task
}
async function parallel(list,fn){
 let i=0
 await Promise.all(Array.from({length:4},async()=>{while(i<list.length)await fn(list[i++])}))
}
async function same(file,hash){
 const st=await stat(file)
 return !!(st&&st.isFile()&&!st.isSymbolicLink()&&hash===await digest(file))
}
async function main(){
 if(mode==='check'){
    const result=await verify(dest);console.log(result);assert.equal(result.bad,0);return
 }
 const doc=await readList(source)
 assert(doc.sha256.some(([n])=>n==='帧序.exe')&&doc.sha256.some(([n])=>n==='resources\\app.asar')&&doc.sha256.some(([n])=>n==='zx-agent.exe'))
 const incoming=path.join(source,title),prior=path.join(dest,title)
 const stamp=await digest(incoming)
 const baseline=await stat(dest)
 await guard(dest)
 let previous=new Map(),old
 if(baseline&&await stat(prior)){
    const info=await f.lstat(prior)
    assert(info.isFile()&&!info.isSymbolicLink()&&info.size<64*1024**2)
    old=await digest(prior)
    assert(await same(path.join(history,old+'.json'),old),'已有安装清单不属于此次交付，请保留该目录')
    previous=new Map((await readList(dest)).sha256.map(([name,,hash])=>[name,hash]))
 }
 const fresh=[],changed=[]
 await parallel(doc.sha256,async row=>{
    const [name,size,hash]=row,file=fileAt(dest,name)
    await guard(path.dirname(file))
    const st=await stat(file)
    if(!st){fresh.push(row);return}
    assert(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1,'拒绝改动链接或目录 '+name)
    if(st.size===size&&await same(file,hash))return
    const prior=previous.get(name)
    assert(prior&&await same(file,prior),'保留已修改或原有文件 '+file)
    changed.push(row)
 })
 const added=fresh.concat(changed).reduce((n,x)=>n+x[1],0)
 console.log({dest,version:doc.version,files:doc.sha256.length,bytes:doc.size,newFiles:fresh.length,updates:changed.length,required:added,manifest:stamp})
 if(mode==='plan')return
 const space=await f.statfs(dest)
 assert(space.bavail*space.bsize>added+128*1024**2,'可用空间不足')
 await f.mkdir(history,{recursive:true})
 const checkpoint=path.join(history,stamp+'.json')
 if(!await same(checkpoint,stamp))await f.copyFile(incoming,checkpoint,exclusive)
 assert(await same(checkpoint,stamp))
 const backup=path.join(history,'更新前-'+Date.now())
 if(changed.length){
    await parallel(changed,async([name])=>{
       const saved=fileAt(backup,name)
       await f.mkdir(path.dirname(saved),{recursive:true})
       await f.copyFile(fileAt(dest,name),saved,exclusive)
       assert(await same(saved,previous.get(name)),'原文件变化 '+name)
    })
 }
 const publish=async(src,file,hash,priorHash)=>{
   const temp=path.join(path.dirname(file),'.zx-install-'+randomUUID())
   const sourceEntry=await f.lstat(src)
   assert(sourceEntry.isFile()&&!sourceEntry.isSymbolicLink())
   await f.copyFile(src,temp,exclusive)
   const copy=await f.lstat(temp,{bigint:true})
   const ownCopy=async()=>{
      const now=await f.lstat(temp,{bigint:true}).catch(e=>{if(e.code!=='ENOENT')throw e})
      return !!(now&&now.isFile()&&!now.isSymbolicLink()&&now.dev===copy.dev&&now.ino===copy.ino)
   }
   try{
     for(let tries=0;;tries++){
        assert(await ownCopy()&&(await f.lstat(temp)).nlink===1&&await same(temp,hash),'复制后校验未通过 '+src)
        const existing=await stat(file)
        if(existing)assert(priorHash&&existing.nlink===1&&await same(file,priorHash),'文件在安装时已有修改，停止 '+file)
        if(!existing){await f.link(temp,file);break}
        try{await f.rename(temp,file);return}
        catch(e){
           if(tries>=5||!['EPERM','EBUSY','EACCES'].includes(e.code))throw e
           await new Promise(resolve=>setTimeout(resolve,200*2**tries))
        }
     }
   }finally{
      if(await ownCopy())await f.unlink(temp)
   }
 }
 const files=fresh.concat(changed).filter(([n])=>n!=='帧序.exe')
 await parallel(files,([name,,hash])=>publish(fileAt(source,name),fileAt(dest,name),hash,previous.get(name)))
 if(stamp!==old)await publish(incoming,prior,stamp,old)
 const exe=fresh.concat(changed).find(([n])=>n==='帧序.exe')
 if(exe)await publish(fileAt(source,exe[0]),fileAt(dest,exe[0]),exe[2],previous.get(exe[0]))
 const result=await verify(dest)
 console.log(result);assert.equal(result.bad,0);assert(await same(prior,stamp))
}
main().catch(e=>{console.error(e);process.exitCode=1})
