const path=require('node:path'),fs=require('node:fs')
require('esbuild').buildSync({entryPoints:['core/stage-presets.ts','core/illustrate.ts','core/stage.ts'],outdir:'build/sheet',outExtension:{'.js':'.cjs'},platform:'node',bundle:true})
const {createCanvas}=require('@napi-rs/canvas')
const {preset,presetNames}=require('../build/sheet/stage-presets.cjs')
const {illustrate}=require('../build/sheet/illustrate.cjs')
const {validStage}=require('../build/sheet/stage.cjs')
const W=384,H=216
const sheet=createCanvas(W*4,6*H),out=sheet.getContext('2d')
const total=performance.now()
for(const [i,k] of presetNames.entries()){
 const p=preset(k,{w:1920,h:1080,fps:30,frames:150})
 if(!validStage(p))throw Error('无效 '+k)
 const t=performance.now()
 const c=createCanvas(W*2,H*2),g=c.getContext('2d')
 illustrate(g,p,({blow:11,paper:23,echo:38,trail:53})[k]||60,W*2,H*2)
 const alpha=g.getImageData(0,0,c.width,c.height).data
 let peak=0,count=0
 for(let j=3;j<alpha.length;j+=4){peak=Math.max(peak,alpha[j]);if(alpha[j]>5)count++}
 if(!count)throw Error('空白 '+k)
 console.log(k,Math.round(performance.now()-t),peak,count)
 const x=i%4*W,y=Math.floor(i/4)*H
 const grad=out.createLinearGradient(x,y,x+W,y+H)
 grad.addColorStop(0,'#131724');grad.addColorStop(1,'#173344')
 out.fillStyle=grad;out.fillRect(x,y,W,H)
 out.drawImage(c,x,y,W,H);out.fillStyle='#8293ad';out.font='12px Consolas';out.fillText(String(i+1)+' '+k,x+9,y+17)
}
console.log('total',Math.round(performance.now()-total))
fs.writeFileSync('../bench/UI/art-sheet.png',sheet.toBuffer('image/png'))
