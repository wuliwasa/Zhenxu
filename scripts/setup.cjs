'use strict'
const {root,join,deps,mkdir,run,copy,download,batch,unpack,matches,hash}=require('./files.cjs')
const path=require('node:path'),fs=require('node:fs'),arg=x=>process.argv.includes('--'+x)
async function desktop(){
 const version=require('../frame/package.json').devDependencies.electron
 const file='electron-v'+version+'-win32-x64.zip'
 const sha256=require('../frame/node_modules/electron/checksums.json')[file]
 await unpack({file,sha256,url:'https://github.com/electron/electron/releases/download/v'+version+'/'+file},'electron','electron.exe')
 const media='ffmpeg-9.1-essentials_build'
 await unpack({file:media+'.zip',sha256:'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd',url:'https://github.com/GyanD/codexffmpeg/releases/download/9.1/'+media+'.zip'},'media',path.join(media,'bin','ffmpeg.exe'))
 if(!arg('generate-lesson')){
    const zip=join('frame','assets','first-lesson.zip')
    if(!await matches(zip,require('../frame/assets/study.json').sha256))throw Error('请恢复仓库配套示例文件 first-lesson.zip')
    copy(zip,join('deps','first-lesson.zip'))
 }
 console.log('已准备 Electron、FFmpeg 和 FFprobe。')
}
async function fonts(){
 const all=require('../frame/assets/open-fonts/catalog.json').flatMap(f=>f.files)
 await batch(all,async item=>{
   const out=path.join(deps,'fonts',item.file)
   if(!await matches(out,item.sha256))copy(await download(item),out)
 })
 console.log('已核验字体',require('../frame/tools/fonts.cjs').verifyFonts().length)
}
async function main(){
 if(process.platform!=='win32'||process.arch!=='x64'||Number(process.versions.node.split('.')[0])<24)throw Error('请使用 Windows x64 与 Node.js 24 或更高版本。')
 const tag=join('frame','node_modules','.zx-lock')
 const resolved=await hash(join('frame','package-lock.json'))
 if(!fs.existsSync(join('frame','node_modules','electron','checksums.json'))||!fs.existsSync(tag)||fs.readFileSync(tag,'utf8')!==resolved){
    const cli=path.join(path.dirname(process.execPath),'node_modules','npm','bin','npm-cli.js')
    const args=['ci','--prefix','frame','--ignore-scripts','--include=dev','--include=optional','--no-fund','--no-audit',...(arg('offline')||process.env.ZX_OFFLINE==='1'?['--offline']:[])]
    const npm=fs.existsSync(cli)?cli:process.env.npm_execpath
    if(!npm||!fs.existsSync(npm))throw Error('请先安装带 npm 的 Node.js 24，再运行 npm.cmd run setup。')
    run(process.execPath,[npm,...args])
    fs.writeFileSync(tag,resolved)
 }
 await desktop()
 if(arg('fonts')||arg('full')||arg('lite'))await fonts()
 const models=arg('models')||arg('full')
 if(arg('lite')&&(models||arg('python')||arg('vision')||arg('cuda')))throw Error('单独使用 --lite 即可构建轻量版')
 await require('./models.cjs')({speech:arg('python')||models,vision:arg('vision')||models,cuda:arg('cuda'),lite:arg('lite')})
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
