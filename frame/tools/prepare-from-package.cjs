'use strict'
/** Restore a local dev dependency tree from a release. Does not read data, cache or projects. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {readList,fileAt,digest}=require('../build/verify.cjs')
const sourceRoot=path.resolve(__dirname,'..')
const pkg=require('../package.json')
const dev=path.resolve(sourceRoot,'../deps')
const installed=process.argv[2]?path.resolve(process.argv[2]):''
const runtimeFiles=new Set(['帧序.exe','chrome_100_percent.pak','chrome_200_percent.pak','d3dcompiler_47.dll','dxcompiler.dll','dxil.dll','ffmpeg.dll','icudtl.dat','libEGL.dll','libGLESv2.dll','LICENSE','LICENSES.chromium.html','resources.pak','snapshot_blob.bin','v8_context_snapshot.bin','vk_swiftshader_icd.json','vk_swiftshader.dll','vulkan-1.dll'])
function map(key){
 if(/^resources\\fonts\\[A-Za-z0-9-]+\.(ttf|otf)$/.test(key))return 'fonts\\'+path.basename(key)
 const folder='media\\ffmpeg-9.1-essentials_build\\'
 if(runtimeFiles.has(key)||/^locales\\(zh-CN|zh-TW|en-US)\.pak$/.test(key))return 'electron\\'+(key==='帧序.exe'?'electron.exe':key)
 if(/^许可\\FFmpeg\\(LICENSE|README\.txt)$/.test(key))return folder+path.basename(key)
 if(!key.startsWith('resources\\engines\\'))return
 const sub=key.slice('resources\\engines\\'.length)
 if(sub==='first-lesson.zip')return sub
 if(sub==='electron-dev\\default_app.asar')return 'electron\\resources\\default_app.asar'
 if(['ffmpeg.exe','ffprobe.exe'].includes(sub))return folder+'bin\\'+sub
 if(/^(infer12|infer|speech|vision)\\/.test(sub))return sub
}
async function main(){
 assert(process.platform==='win32'&&installed,'请指定一份已核验的 Windows 帧序程序目录')
 assert(!dev.toLowerCase().startsWith(installed.toLowerCase()+path.sep),'请先将源码复制到独立开发目录')
 const list=await readList(installed)
 assert.equal(list.version,pkg.version,'请使用同版本安装文件')
 const rows=list.sha256.filter(([name])=>!!map(name))
 assert(rows.some(([k])=>k==='帧序.exe')&&rows.some(([k])=>k.endsWith('ffprobe.exe')))
 assert(rows.some(([k])=>map(k)==='electron\\resources\\default_app.asar'),'安装文件缺少 Electron 开发启动器，请检查版本。')
 assert(!fs.existsSync(dev),'请使用独立开发目录，保留现有 deps')
 const space=fs.statfsSync(sourceRoot)
 assert(space.bavail*space.bsize>rows.reduce((n,r)=>n+r[1],0)+128*1024**2,'可用空间不足')
 fs.mkdirSync(dev)
 let i=0
 async function worker(){
   while(i<rows.length){
    const [name,,expected]=rows[i++],origin=fileAt(installed,name),file=fileAt(dev,map(name))
    assert.equal(path.normalize(fs.realpathSync(origin)).toLowerCase(),origin.toLowerCase(),'依赖路径包含链接')
    fs.mkdirSync(path.dirname(file),{recursive:true})
    await fs.promises.copyFile(origin,file,fs.constants.COPYFILE_EXCL)
    assert.equal(await digest(file),expected,'内容与安装清单不符 '+name)
   }
 }
 await Promise.all(Array.from({length:4},worker))
 fs.writeFileSync(path.join(dev,'electron','version'),pkg.devDependencies.electron,{flag:'wx'})
 console.log('已复制并核对 '+rows.length+' 项运行依赖，开发目录 '+dev)
}
main().catch(e=>{console.error(e);process.exitCode=1})
