
/** Prepare portable x64 runtime from pinned, pre-verified dependencies. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const lite=process.argv.includes('--lite')
const root=path.resolve(__dirname,'..'),source=path.resolve(root,'../deps'),folder=path.resolve(root,lite?'../release/帧序轻量版':'../release/帧序')
const to=(...a)=>path.join(folder,...a),from=(...a)=>path.join(source,...a)
const main=to('帧序.exe')
const pkg=require('../package.json')
const action=process.argv.slice(2).find(x=>!x.startsWith('--'))||'all'
function cp(a,b,filter){
 if(!fs.existsSync(a))throw Error('缺少文件 '+a)
 fs.mkdirSync(path.dirname(b),{recursive:true})
 if(fs.statSync(a).isFile()){if(!filter||filter(a))fs.copyFileSync(a,b);return}
 fs.mkdirSync(b,{recursive:true})
 {
  for(const name of fs.readdirSync(a))if(!filter||filter(path.join(a,name)))cp(path.join(a,name),path.join(b,name),filter)
 }
}
function write(rel,text){const file=to(rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text)}
const members=new Set(['源码','许可','resources','locales','帧序.exe','zx-agent.exe','chrome_100_percent.pak','chrome_200_percent.pak','d3dcompiler_47.dll','dxcompiler.dll','dxil.dll','ffmpeg.dll','icudtl.dat','libEGL.dll','libGLESv2.dll','LICENSE','LICENSES.chromium.html','resources.pak','snapshot_blob.bin','v8_context_snapshot.bin','vk_swiftshader_icd.json','vk_swiftshader.dll','vulkan-1.dll',...fs.readdirSync(path.join(root,'docs')).filter(name=>!name.startsWith('许可'))])
function listFiles(folder,top=true){
 return fs.readdirSync(folder,{withFileTypes:true}).flatMap(x=>{
 if(top&&!members.has(x.name))return []
 if(/^(?:\.env(?:\..*)?|debug\.log|__pycache__|\.git|\.cache)$/i.test(x.name)||/\.(?:pyc|zxproj|log|mp3|mp4|mov|wav|mkv|webm)$/i.test(x.name))throw Error('安装目录出现未预期的运行文件 '+x.name)
 const child=path.join(folder,x.name)
 if(x.isSymbolicLink())throw Error('安装包不使用链接 '+child)
 return x.isDirectory()?listFiles(child,false):[child]
 })
}
async function digest(file){
 const hash=crypto.createHash('sha256')
 for await(const part of fs.createReadStream(file))hash.update(part)
 return hash.digest('hex')
}
const {packFiles}=require('./model-packs.cjs')
const blocked=new Set(packFiles.map(x=>x.name))
function liteAllowed(name){
 const normal=name.replaceAll('\\','/')
 return !blocked.has(normal)&&!/\.(?:gguf|bin|onnx|onnx_data|safetensors|ckpt|tflite|caffemodel|pth|pt|pkl)$/i.test(normal)&&
   !/^(?:vision|infer12)\/|\/cv2\/data\/.*\.xml$|\/onnxruntime\/datasets\/|\/(?:numpy|av)\/(?:[^/]+\/)*tests\//i.test(normal)
}
async function verifyModels(base){
 if(lite){
   if(base!==source){
     if(!fs.existsSync(path.join(base,'lite.json')))throw Error('请先生成轻量版运行库')
     const extra=listFiles(base,false).map(f=>path.relative(base,f)).filter(n=>!liteAllowed(n))
     if(extra.length)throw Error('轻量版混入了额外的模型文件 '+extra[0])
     console.log('轻量版已核对，未携带模型权重')
   }
   return
 }
 if(fs.existsSync(path.join(base,'lite.json')))throw Error('请使用仅含完整版的构建目录')
 for(const {name,sha256} of packFiles)if(sha256!==await digest(path.join(base,name)))throw Error('模型校验未通过 '+name)
 console.log(packFiles.length+' 个模型文件已通过 SHA256 校验')
}
async function runtime(){
 await verifyModels(source)
 console.log('运行库',folder)
 if(fs.readFileSync(from('electron','version'),'utf8').trim()!=='43.2.0')throw Error('请使用指定 Electron 版本')
 for(const item of fs.readdirSync(from('electron'))){
  if(['resources','electron.exe','locales','version'].includes(item))continue
  cp(from('electron',item),to(item))
 }
 for(const locale of ['en-US','zh-CN','zh-TW'])cp(from('electron','locales',locale+'.pak'),to('locales',locale+'.pak'))
 if(!fs.existsSync(main))cp(from('electron','electron.exe'),main)
 const media=from('media','ffmpeg-9.1-essentials_build')
 const engines=to('resources','engines')
 for(const bin of ['ffmpeg.exe','ffprobe.exe'])cp(path.join(media,'bin',bin),path.join(engines,bin))
 for(const name of ['LICENSE','README.txt'])cp(path.join(media,name),to('许可','FFmpeg',name))
 for(const name of ['react','react-dom','scheduler','lucide-react'])cp(path.join(root,'node_modules',name,'LICENSE'),to('许可',name+'.txt'))
 console.log('语音引擎')
 cp(from('speech'),path.join(engines,'speech'),file=>!['__pycache__','bin','.git','pythonw.exe'].includes(path.basename(file))&&!file.endsWith('.pyc')&&(!lite||liteAllowed(path.relative(source,file))))
 for(const type of lite||!fs.existsSync(from('infer12'))?['infer']:['infer','infer12'])for(const file of fs.readdirSync(from(type))){
   if(file==='ggml-rpc.dll')continue
   if(file.startsWith('LICENSE')||file.startsWith('ggml')&&file.endsWith('.dll')||['libomp.dll','llama.dll','llama-common.dll','llama-server-impl.dll','llama-server.exe','mtmd.dll'].includes(file))cp(from(type,file),path.join(engines,type,file))
 }
 if(lite)write('resources/engines/lite.json',JSON.stringify({lite:true,version:pkg.version}))
 else cp(from('vision'),path.join(engines,'vision'))
 console.log('运行库准备完成')
}
async function appFiles(){
 if(lite&&fs.existsSync(to('resources/engines/lite.json')))write('resources/engines/lite.json',JSON.stringify({lite:true,version:pkg.version}))
 require('./fonts.cjs').installFonts(to('resources','fonts'),to('许可','开源字体'))
 const rc=require('rcedit')
 if(!fs.existsSync(main))throw Error('先运行 node tools/package.cjs runtime')
 let prior=''
 try{prior=JSON.parse(fs.readFileSync(to('安装文件校验.json'),'utf8')).version}catch{}
 if(prior!==pkg.version){
   await rc(main,{icon:path.join(root,'build','icon.ico'),'version-string':{FileDescription:'帧序 · 本地剪辑工作台',ProductName:'帧序',OriginalFilename:'帧序.exe',InternalName:'Zhenxu',CompanyName:'帧序',LegalCopyright:'Copyright © 2026 wuliwasa'},'file-version':pkg.version,'product-version':pkg.version})
 }
 const resvg='@resvg/resvg-js-win32-x64-msvc/resvgjs.win32-x64-msvc.node'
 cp(path.join(root,'node_modules',resvg),to('resources','node_modules',resvg))
 cp(path.join(root,'node_modules/@resvg/resvg-js/LICENSE'),to('许可','resvg-js.txt'))
 for(const name of ['sharp','@img/sharp-win32-x64','@img/colour','semver','detect-libc']){
   const source=path.join(root,'node_modules',name)
   const license=fs.readdirSync(source).find(key=>/^LICENSE(\.|$)/i.test(key))
   cp(source,to('resources','node_modules',name),file=>!['src','install'].includes(path.basename(file)))
   if(license)cp(path.join(source,license),to('许可',name.replaceAll('/','-')+'.txt'))
 }
 if(!lite)cp(from('speech','isolation'),to('resources','engines','speech','isolation'))
 for(const n of ['DPDFNet','demucs','demucs-onnx'])cp(from('speech','isolation',n+'-LICENSE.txt'),to('许可',n+'.txt'))
 cp(path.join(root,'assets','earcut-LICENSE.txt'),to('许可','earcut.txt'))
 for(const name of ['ag-psd','pako','base64-js','three']){
   const source=path.join(root,'node_modules',name)
   const license=fs.readdirSync(source).find(key=>/^LICENSE(\.|$)/i.test(key))
   if(license)cp(path.join(source,license),to('许可',name+'.txt'))
 }
 for(const file of ['src','LICENSE','package.json'])cp(path.join(root,'node_modules/mediabunny',file),to('许可','mediabunny',file))
 cp(path.join(root,'node_modules/@napi-rs/canvas-win32-x64-msvc'),to('resources','node_modules','@napi-rs','canvas-win32-x64-msvc'))
 cp(path.join(root,'node_modules/@napi-rs/canvas/LICENSE'),to('许可','napi-rs-canvas.txt'))
 const stage=path.join(root,'build','asar-content')
 fs.mkdirSync(stage,{recursive:true})
 for(const key of ['study-reel.gz','study.jpg','world.html','world.mjs','world-render.js','world-preload.js','icon.ico','main.js','worker.js','conform-worker.js','stage-worker.js','psd-worker.js','preload.js','voice-worklet.js','rack-worklet.js','stream-worker.js','spectrum-worker.js','mediabunny.min.mjs','mainUI.js','mainUI.css','index.html','package.json'])cp(path.join(root,'build',key),path.join(stage,key))
 const asar=await import('@electron/asar')
 fs.mkdirSync(to('resources'),{recursive:true})
 await asar.createPackage(stage,to('resources','app.asar'))
 if(await digest(from('first-lesson.zip'))!==require('../assets/study.json').sha256)throw Error('示例原件不符')
 const boot=from('electron','resources','default_app.asar')
 if(await digest(boot)!=='06d4a28be095a80eff94dbd18edcfac5b5805e1b5538e0fb7cee7c7ae81db76a')throw Error('开发版启动器与锁定版本不符')
 cp(boot,to('resources','engines','electron-dev','default_app.asar'))
 cp(from('first-lesson.zip'),to('resources','engines','first-lesson.zip'))
 cp(path.join(root,'build','glyphs.exe'),to('resources','glyphs.exe'))
 cp(path.join(root,'build','lumen.exe'),to('resources','lumen.exe'))
 cp(path.join(root,'build','surface.exe'),to('resources','surface.exe'))
 cp(path.join(root,'build','bridge.cjs'),to('resources','bridge.cjs'))
 cp(path.join(root,'build','zx-agent.exe'),to('zx-agent.exe'))
 if(fs.existsSync(to('resources','engines')))for(const file of ['zx_models.py','speech.py','office.py','portrait.py','sight.py','interpolate.py','steady.py','scenes.py','subject.py','treatment.py','separate.py','angles.py','rectify.py'])cp(path.join(root,'tools',file),to('resources','engines','speech',file))
 console.log('已写入程序文件')
}
function addSource(){
 for(const part of ['ui','core','desktop','agent','assets','tools','test','docs','package.json','package-lock.json','tsconfig.json'])cp(path.join(root,part),to('源码','frame',part),file=>!file.endsWith('.pyc')&&!file.includes('__pycache__'))
 const publicRoot=path.dirname(root)
 for(const part of ['scripts','notices','docs','package.json','LICENSE','NOTICE.md','README.md','README.en.md','CONTRIBUTING.md','一键启动.cmd','.gitignore','.gitattributes'])cp(path.join(publicRoot,part),to('源码',part))
 cp(path.join(publicRoot,'LICENSE'),to('许可','帧序-GPL-3.0.txt'))
 cp(path.join(publicRoot,'NOTICE.md'),to('许可','NOTICE.md'))
 cp(path.join(publicRoot,'notices'),to('许可','上游'))
 for(const name of fs.readdirSync(path.join(root,'docs'))){
  if(name.startsWith('许可'))cp(path.join(root,'docs',name),to('许可',name))
  else cp(path.join(root,'docs',name),to(name))
 }
}
async function manifest(){
 await verifyModels(to('resources','engines'))
 const files=listFiles(folder)
 let size=0
 const data=[]
 for(const file of files){
   const bytes=fs.statSync(file).size;size+=bytes
   data.push([path.relative(folder,file),bytes,await digest(file)])
 }
 write('安装文件校验.json',JSON.stringify({name:'帧序',version:pkg.version,size,sha256:data}))
 console.log('已生成 SHA256 清单',data.length,'项',size,'字节')
}
async function run(){
 if(action==='check')await verifyModels(to('resources','engines'))
 if(['runtime','all'].includes(action))await runtime()
 if(['app','all'].includes(action))await appFiles()
 if(['source','all'].includes(action))addSource()
 if(['manifest','all'].includes(action))await manifest()
}
run().catch(e=>{console.error(e);process.exitCode=1})
