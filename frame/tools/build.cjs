
const fs=require('node:fs'),p=require('node:path'),es=require('esbuild'),cp=require('node:child_process')
const dev=process.argv.includes('--dev')
const root=p.resolve(__dirname,'..')
process.chdir(root);if(fs.existsSync('../deps/speech'))for(const f of ['zx_models.py','speech.py','office.py','portrait.py','sight.py','interpolate.py','steady.py','scenes.py','subject.py','treatment.py','separate.py','angles.py','rectify.py'])fs.copyFileSync('tools/'+f,'../deps/speech/'+f);fs.mkdirSync('build',{recursive:true})
const base={bundle:true,charset:'utf8',legalComments:'eof',minify:!dev,logLevel:'warning',sourcemap:dev?'inline':false,loader:{'.md':'text'}}
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data: blob: zxmedia:; connect-src 'self' blob: zxmedia:; media-src zxmedia:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self' zxmedia://fonts; object-src 'none'; form-action 'none'; base-uri 'none'"><title>帧序</title><link rel="stylesheet" href="mainUI.css"></head><body style="margin:0;background:#111316"><div id="root"></div><script src="mainUI.js"></script></body></html>`
fs.writeFileSync('build/index.html',html)
fs.writeFileSync('build/world.html',`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; img-src blob:; connect-src blob:; object-src 'none'; form-action 'none'; base-uri 'none'"><title>帧序 · 三维合成</title></head><body><script src="world-render.js"></script></body></html>`)
fs.copyFileSync('node_modules/mediabunny/dist/bundles/mediabunny.min.mjs','build/mediabunny.min.mjs')
fs.copyFileSync('assets/study-reel.gz','build/study-reel.gz')
fs.copyFileSync('assets/study.jpg','build/study.jpg')
fs.copyFileSync('ui/voice-worklet.js','build/voice-worklet.js')
const {version,name,main,description}=require('../package.json')
fs.writeFileSync('build/package.json',JSON.stringify({name,version,main,description,productName:'帧序'}))
function icon(){
 const {Resvg}=require('@resvg/resvg-js')
 const svg=fs.readFileSync('assets/logo.svg','utf8').replace(/^\uFEFF/,'')
 const sizes=[16,24,32,40,48,64,96,128,256],s=Buffer.alloc(6+16*sizes.length),frames=[s]
 s.writeUInt16LE(1,2);s.writeUInt16LE(sizes.length,4)
 let offset=s.length
 sizes.forEach((size,k)=>{
   const b=new Resvg(svg,{fitTo:{mode:'width',value:size}}).render().asPng()
   const pos=6+16*k;s[pos]=s[pos+1]=size%256;s.writeUInt16LE(1,pos+4);s.writeUInt16LE(32,pos+6);s.writeUInt32LE(b.length,pos+8);s.writeUInt32LE(offset,pos+12)
   frames.push(b);offset+=b.length
 })
 fs.writeFileSync('build/icon.ico',Buffer.concat(frames))
}
async function build(){
 icon()
 require('./surface.cjs')
 require('./lumen.cjs')
 require('./glyphs.cjs')
 const bundle=(entry,file)=>es.build({...base,entryPoints:[entry],outfile:'build/'+file,external:['electron','original-fs'],format:'cjs',platform:'node',target:'node22'})
 const jobs=[bundle('desktop/world-preload.ts','world-preload.js'),es.build({...base,entryPoints:['ui/three-engine.ts'],outfile:'build/world.mjs',format:'esm',platform:'browser',target:'chrome132'}),es.build({...base,entryPoints:['ui/world-render.ts'],outfile:'build/world-render.js',format:'iife',platform:'browser',target:'chrome132'}),es.build({...base,entryPoints:['ui/spectrum-worker.ts'],outfile:'build/spectrum-worker.js',format:'esm',platform:'browser',target:'chrome132'}),es.build({...base,entryPoints:['ui/stream-worker.ts'],outfile:'build/stream-worker.js',format:'esm',platform:'browser',target:'chrome132'}),es.build({...base,entryPoints:['ui/rack-worklet.ts'],outfile:'build/rack-worklet.js',format:'iife',platform:'browser',target:'chrome132'}),bundle('desktop/conform-worker.ts','conform-worker.js'),bundle('desktop/stage-worker.ts','stage-worker.js'),bundle('desktop/psd-worker.ts','psd-worker.js'),bundle('desktop/worker.ts','worker.js'),bundle('desktop/distribution.ts','verify.cjs'),bundle('desktop/app.ts','main.js'),bundle('desktop/preload.ts','preload.js'),bundle('agent/bridge.ts','bridge.cjs'),es.build({...base,entryPoints:['ui/index.tsx'],outfile:'build/mainUI.js',jsx:'automatic',platform:'browser',target:'chrome132',define:{'process.env.NODE_ENV':'"production"'}})]
 await Promise.all(jobs)
 if(process.platform==='win32'&&(!dev||!fs.existsSync('build/zx-agent.exe')))cp.execFileSync(p.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),['/nologo','/optimize+','/platform:anycpu','/target:exe','/out:build\\zx-agent.exe','/win32icon:build\\icon.ico','/codepage:65001','tools\\bridge.cs'])
 console.log('帧序 '+version+' 已构建')
}
build().catch(e=>{console.error(e);process.exitCode=1})
