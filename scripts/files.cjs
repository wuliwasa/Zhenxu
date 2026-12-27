'use strict'
// GPL-3.0-only. Only fixed, digest-checked upstream downloads are executed.
// Private project data, git configuration and the installed editor are never consulted.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {execFileSync,spawn}=require('node:child_process')
const root=path.resolve(__dirname,'..'),join=(...p)=>path.join(root,...p)
const tmp=join('download'),deps=join('deps')
const offline=process.argv.includes('--offline')||process.env.ZX_OFFLINE==='1'
const mkdir=p=>fs.mkdirSync(p,{recursive:true})
const safeName=v=>{if(!/^[\w.+-]+$/.test(v)||v.includes('..'))throw Error('Invalid upstream filename');return v}
function run(command,args,opt={}){
 return execFileSync(command,args,{cwd:root,windowsHide:true,stdio:'inherit',...opt})
}
function copy(src,dest){mkdir(path.dirname(dest));fs.copyFileSync(src,dest)}
async function hash(file){
 const h=crypto.createHash('sha256')
 for await(const data of fs.createReadStream(file))h.update(data)
 return h.digest('hex')
}
async function matches(file,sum){
 return fs.existsSync(file)&&fs.lstatSync(file).isFile()&&await hash(file)===sum
}
function fetchFile(url,file){
 if(new URL(url).protocol!=='https:')throw Error('Only HTTPS is supported')
 return new Promise((ok,no)=>{
   const p=spawn('curl.exe',['-q','-fLsS','--proto','=https','--retry','2','--connect-timeout','35','--speed-limit','64','--speed-time','120','-o',file,url],{stdio:'inherit',windowsHide:true})
   p.on('error',no)
   p.on('exit',status=>status===0?ok():no(Error('下载失败 ('+status+') '+url)))
 })
}
async function download({url,file,sha256}){
 if(!/^[0-9a-f]{64}$/.test(sha256))throw Error('Missing checksum for '+file)
 const final=path.join(tmp,safeName(file))
 if(await matches(final,sha256))return final
 if(fs.existsSync(final))throw Error('下载缓存校验失败，请移开 '+final+' 后重试')
 if(offline)throw Error('离线缓存缺少 '+file+'，下载来源 '+url)
 mkdir(tmp)
 const part=final+'.'+crypto.randomUUID()+'.part'
 console.log('下载并核验',file)
 try{
   await fetchFile(url,part)
   if(!await matches(part,sha256))throw Error('上游内容校验失败 '+file)
   fs.renameSync(part,final)
 }finally{if(fs.existsSync(part))fs.unlinkSync(part)}
 return final
}
async function batch(items,job,limit=3){
 let index=0,failed
 async function handle(){
   while(!failed&&index<items.length){
     const x=items[index++]
     try{await job(x)}catch(e){failed=e}
   }
 }
 await Promise.all(Array.from({length:Math.min(limit,items.length)},handle))
 if(failed)throw failed
}
async function unpack(item,sub,marker){
 const target=path.join(deps,sub)
 const receipt=path.join(tmp,'.'+sub+'.sha256')
 if(fs.existsSync(path.join(target,marker))&&fs.existsSync(receipt)&&fs.readFileSync(receipt,'utf8')===item.sha256)return
 const archive=await download(item)
 mkdir(deps);mkdir(tmp)
 if(fs.existsSync(target))throw Error('已有未标记的运行目录，请先移开 '+target)
 const scratch=fs.mkdtempSync(path.join(deps,'.unpack-'))
 run('tar.exe',['-xf',archive,'-C',scratch])
 if(!fs.existsSync(path.join(scratch,marker)))throw Error('运行库目录结构不匹配 '+item.file)
 fs.renameSync(scratch,target)
 fs.writeFileSync(receipt,item.sha256)
}
module.exports={root,join,offline,tmp,deps,mkdir,run,copy,hash,matches,fetchFile,download,batch,unpack}
