
const path=require('node:path'),fs=require('node:fs')
const {buildSync}=require('esbuild')
const {execFileSync}=require('node:child_process')
const argv=process.argv.slice(2)
if(fs.existsSync(path.resolve(__dirname,'../../deps/speech')))for(const file of ['zx_models.py','speech.py','office.py','portrait.py','sight.py','interpolate.py','steady.py','scenes.py','subject.py','treatment.py','separate.py','angles.py','rectify.py'])fs.copyFileSync(path.join(__dirname,file),path.resolve(__dirname,'../../deps/speech',file))
const dir=path.join(__dirname,'..','test')
const requested=name=>!argv.length||argv.includes(name)
if(requested('optics')||requested('opticsagent')||requested('opticreview')||requested('impact'))require('./lumen.cjs')
if(requested('psd'))require('./psd-fixture.cjs')
if(requested('board'))execFileSync(path.resolve(dir,'../../deps/speech/python.exe'),['-X','utf8',path.resolve(__dirname,'make-office.py')],{windowsHide:true,stdio:'inherit'})
fs.mkdirSync(path.resolve(dir,'../build'),{recursive:true})
if(requested('lesson'))fs.copyFileSync(path.resolve(dir,'../assets/study-reel.gz'),path.resolve(dir,'../build/study-reel.gz'))
if(requested('mesh')||requested('meshagent')||requested('matrix'))require('./surface.cjs')
if(requested('world')||requested('worldagent'))require('./glyphs.cjs')
let total=0
if(requested('stage')||requested('morph')||requested('art')||requested('templates'))buildSync({entryPoints:[path.join(dir,'../desktop/stage-worker.ts')],bundle:true,platform:'node',outfile:path.join(dir,'../build/stage-worker.js'),minify:true,target:'node22'})
if(requested('conform'))buildSync({entryPoints:[path.join(dir,'../desktop/conform-worker.ts')],bundle:true,platform:'node',outfile:path.join(dir,'../build/conform-worker.js'),minify:true,target:'node22'})
if(requested('psd'))buildSync({entryPoints:[path.join(dir,'../desktop/psd-worker.ts')],bundle:true,platform:'node',outfile:path.join(dir,'../build/psd-worker.js'),minify:true,target:'node22'})
buildSync({entryPoints:[path.join(dir,'../desktop/worker.ts')],bundle:true,platform:'node',outfile:path.join(dir,'../build/worker.js'),minify:true,target:'node22'})
for(const name of (argv.length?argv:fs.readdirSync(dir).filter(x=>x.endsWith('.test.ts')).map(x=>x.split('.')[0]))){
 console.log('\n▶ '+name)
 const file=path.join(dir,name+'.test.ts')
 const out=path.join(__dirname,'..','build',name+'.test.cjs')
 buildSync({entryPoints:[file],bundle:true,platform:'node',external:['@napi-rs/canvas','original-fs'],outfile:out,target:'node22',sourcemap:'inline'})
 execFileSync(process.execPath,['--enable-source-maps',out],{stdio:'inherit',windowsHide:true})
 total++
}
console.log('已完成 '+total+' 组测试')
