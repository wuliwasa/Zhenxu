'use strict'
// Small local media runtime plus opt-in speech and vision weights. No global Python, PATH change, GPU driver or key required.
const fs=require('node:fs'),path=require('node:path')
const {run,join,deps,mkdir,tmp,copy,hash,matches,batch,unpack,download}=require('./files.cjs')
const manifest=require('./runtime.lock.json')
async function python(check){
 const folder=path.join(deps,'speech'),exe=path.join(folder,'python.exe'),lib=path.join(folder,'Lib','site-packages')
 const stamp=path.join(tmp,'.wheelset')
 const lock=await hash(join('scripts','runtime.lock.json'))
 const test=()=>run(exe,['-I','-B','-c','import cv2,av,numpy,opencc,onnxruntime,ctranslate2,faster_whisper;print("Python audio and image modules OK")'])
 await unpack({url:'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip',file:'python-3.12.10-embed-amd64.zip',sha256:'4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3'},'speech','python.exe')
 fs.writeFileSync(path.join(folder,'python312._pth'),'python312.zip\r\n.\r\nLib\\site-packages\r\nimport site\r\n')
 if(fs.existsSync(stamp)&&fs.readFileSync(stamp,'utf8')===lock&&fs.existsSync(path.join(lib,'av','__init__.py'))){if(check)test();return}
 await batch(manifest.wheels,download,4)
 const wheel=manifest.wheels.find(w=>w.name==='pip')
 const req=manifest.wheels.filter(w=>w!==wheel).map(w=>w.name+'=='+w.version+' --hash=sha256:'+w.sha256).join('\n')+'\n'
 const requirements=path.join(tmp,'python-lock.txt')
 fs.writeFileSync(requirements,req)
 mkdir(lib)
 const launch='import runpy,sys;sys.path.insert(0,sys.argv.pop(1));runpy.run_module("pip",run_name="__main__")'
 run(exe,['-I','-B','-c',launch,path.join(tmp,wheel.file),'--isolated','--disable-pip-version-check','install','--no-index','--no-deps','--require-hashes','--no-compile','--no-cache-dir','--upgrade','--only-binary=:all:','--target',lib,'--find-links',tmp,'-r',requirements])
 test()
 fs.writeFileSync(stamp,lock)
}
async function infer(cuda){
 const url='https://github.com/ggml-org/llama.cpp/releases/download/b13688/'
 const base='llama-b13688-bin-win-vulkan-x64.zip',accel='llama-b13688-bin-win-cuda-12.4-x64.zip'
 await unpack({file:base,sha256:'55f5444c6f44865b81926c06ddb05e0b16516a7bbb5693bf301730875ef2faf3',url:url+base},'infer','llama-server.exe')
 if(cuda)await unpack({file:accel,sha256:'e7354cbfdeea33cf4d43aa509018ff58349aab5969fd4bb6fd16d5a6afd9d7c9',url:url+accel},'infer12','llama-server.exe')
}
module.exports=async({speech,vision,cuda,lite})=>{
 // A lightweight package keeps the local runtimes for later offline add-ons.
 // Its builder never enters the model download path.
 await python(speech)
 if(vision||lite)await infer(cuda)
 const needed=obj=>!lite&&(obj.dest.startsWith('speech/')?speech:vision)
 const to=obj=>{
    const out=path.resolve(deps,obj.dest)
    if(!out.startsWith(deps+path.sep))throw Error('模型路径越界')
    return out
 }
 for(const item of manifest.licenses.filter(x=>lite||needed(x))){
    const src=join(item.source)
    if(!await matches(src,item.sha256))throw Error('模型许可校验失败 '+item.source)
    if(!await matches(to(item),item.sha256))copy(src,to(item))
    if(item.dest==='infer/LICENSE-llama.cpp'&&fs.existsSync(path.join(deps,'infer12')))copy(src,path.join(deps,'infer12','LICENSE-llama.cpp'))
 }
 await batch(manifest.models.filter(needed),async item=>{
   if(!await matches(to(item),item.sha256))copy(await download(item),to(item))
   if(!await matches(to(item),item.sha256))throw Error('模型校验失败 '+item.dest)
 },2)
 console.log('已核验本机模型和配置文件',manifest.models.filter(needed).length)
}
