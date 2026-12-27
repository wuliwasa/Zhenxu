
/** Prepare portable x64 runtime from pinned, pre-verified dependencies. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const root=path.resolve(__dirname,'..'),source=path.resolve(root,'../deps'),folder=path.resolve(root,'../release/帧序')
const to=(...a)=>path.join(folder,...a),from=(...a)=>path.join(source,...a)
const main=to('帧序.exe')
const pkg=require('../package.json')
const action=process.argv[2]||'all'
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
const fingerprints={
 'speech/isolation/dpdfnet2_48khz_hr.onnx':'7f0575a5cec0ba4ffd8f8bd657e06d007e4ccdd955d76faab922b9d3291dc14b',
 'speech/isolation/dpdfnet8_48khz_hr.onnx':'7b3afbb260a08fe9af3d16e3bda992971be1e7e951d1dee7c2d235f5c43f5631',
 'speech/isolation/htdemucs.onnx':'abaac48bc8fd55fa672268c8f13228b9b00f52f0c4cd10945048982eca4643bc',
 'speech/segment/vision_encoder.onnx':'4f30aacd3aaefbca81a0b7fe4c1fc96345570ea0a6f80ced599493d1b3be2e8c',
 'speech/segment/vision_encoder.onnx_data':'e83df9866a5afe68ea7f0f721f18f65137fc3acbf0da1c74e946d363e09c69cc',
 'speech/segment/prompt_encoder_mask_decoder.onnx':'874414704c5d686db7d206a35f6e15d26563d50c8c4468fccc6739bd7e491dcf',
 'speech/segment/prompt_encoder_mask_decoder.onnx_data':'e9874d900dd4134ed60eab1e97910327c2419e0b2954485d8fd6e7f1a1470f47',
 'speech/yunet/model.onnx':'ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0',
 'speech/portrait/model.onnx':'07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9',
 'speech/model/model.bin':'3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671',
 'vision/Qwen3.5-4B-Q4_K_M.gguf':'00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4',
 'vision/mmproj-F16.gguf':'cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864'
}
async function verifyModels(base){
 for(const [name,expected] of Object.entries(fingerprints))if(expected!==await digest(path.join(base,name)))throw Error('模型校验未通过 '+name)
 console.log(Object.keys(fingerprints).length+' 个模型文件已通过 SHA256 校验')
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
 cp(from('speech'),path.join(engines,'speech'),file=>!['__pycache__','bin','.git','pythonw.exe'].includes(path.basename(file))&&!file.endsWith('.pyc'))
 for(const type of fs.existsSync(from('infer12'))?['infer','infer12']:['infer'])for(const file of fs.readdirSync(from(type))){
   if(file==='ggml-rpc.dll')continue
   if(file.startsWith('LICENSE')||file.startsWith('ggml')&&file.endsWith('.dll')||['libomp.dll','llama.dll','llama-common.dll','llama-server-impl.dll','llama-server.exe','mtmd.dll'].includes(file))cp(from(type,file),path.join(engines,type,file))
 }
 console.log('视觉模型')
 cp(from('vision'),path.join(engines,'vision'))
 console.log('运行库准备完成')
}
async function appFiles(){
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
 cp(from('speech','isolation'),to('resources','engines','speech','isolation'))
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
 if(fs.existsSync(to('resources','engines')))for(const file of ['speech.py','office.py','portrait.py','sight.py','interpolate.py','steady.py','scenes.py','subject.py','treatment.py','separate.py','angles.py','rectify.py'])cp(path.join(root,'tools',file),to('resources','engines','speech',file))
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
