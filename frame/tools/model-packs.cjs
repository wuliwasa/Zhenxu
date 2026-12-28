'use strict'
// Offline, data-only packs. No executable is installed from an add-on.
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const catalog=require('../assets/model-packs.json')
const base=path.resolve(__dirname,'../../deps')
const packFiles=Object.values(catalog).flatMap(p=>p.files)
function packModel(id,root){
 const item=catalog[id]
 assert(item&&Object.hasOwn(catalog,id),'unknown model')
 const output=path.join(root,'帧序-'+item.label+'.zxmodel')
 fs.mkdirSync(root,{recursive:true})
 assert(!fs.existsSync(output),'已有相同文件 '+output)
 const tmp=fs.mkdtempSync(path.join(root,'.model-')),name=path.join(tmp,'model.pack'),chunk=Buffer.allocUnsafe(2**20)
 try{
   const fd=fs.openSync(name,'wx')
   const put=b=>{let pos=0;while(pos<b.length){const n=fs.writeSync(fd,b,pos,b.length-pos);assert(n);pos+=n}}
   try{
     put(Buffer.from(('ZHENXU-MODEL-1 '+id).padEnd(32,' '),'ascii'))
     for(const part of item.files){
       const hash=crypto.createHash('sha256')
       const src=fs.openSync(path.join(base,part.name),'r')
       try{
         assert.equal(fs.fstatSync(src).size,part.size)
         for(;;){
           const n=fs.readSync(src,chunk,0,chunk.length,null)
           if(!n)break
           const slice=chunk.subarray(0,n)
           hash.update(slice);put(slice)
         }
         assert.equal(hash.digest('hex'),part.sha256,'模型来源不符 '+part.name)
       }finally{fs.closeSync(src)}
     }
     fs.fsyncSync(fd)
   }finally{fs.closeSync(fd)}
   fs.renameSync(name,output)
   console.log(item.label,fs.statSync(output).size)
   return output
 }finally{if(fs.existsSync(name))fs.unlinkSync(name);fs.rmdirSync(tmp)}
}
if(require.main===module){
 const dest=path.resolve(process.argv[2]||'../release/可选模型')
 for(const id of process.argv.length>3?process.argv.slice(3):Object.keys(catalog))packModel(id,dest)
}
module.exports={packFiles,packModel}
