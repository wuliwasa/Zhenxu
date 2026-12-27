
import {imageEngine} from '../desktop/pictures'
import {probe,inputArgs} from '../desktop/media'
import path from 'node:path'
import assert from 'node:assert/strict'
import {base,sample} from './util'
import {keyTable,type Keyer,keyPresets,validKeyer} from '../core/keyer'
import {frame,render} from '../desktop/render'
import {Job} from '../desktop/jobs'
import {ff} from '../desktop/system'
import {active,mainTrack,makeClip,project,clamp} from '../core/model'
const cases=[[0,230,0,255],[18,98,16,255],[33,39,187,255],[166,42,29,255],[106,90,36,128],[140,70,22,0],[88,140,74,255],[66,68,72,255],[240,251,244,255],[0,0,0,255]]
async function main(){
 await sample()
 const w=1000,h=540
 const raw=Buffer.alloc(w*h*4)
 for(let i=0;i<w*h;i++){
    const x=i%w
    const colors=cases[Math.floor(x/100)]
    if(i/w<360)raw.set(colors,i*4)
    else{
      const weight=clamp((x-150)/700,0,1)
      raw.set([Math.round(weight*201),Math.round(220-99*weight),Math.round(weight*75),255],i*4)
    }
 }
 const file=path.join(base,'渐变幕布.png')
 const sharp=imageEngine()
 await sharp(raw,{raw:{width:w,height:h,channels:4}}).png().toFile(file)
 const a=await probe(file)
 const p=project('细节键控',w,h,25),s=active(p)
 p.media=[a]
 const t=mainTrack(s,'video'),c=makeClip(a,0,25,{len:12})
 t.clips=[c]
 const check=async(k:Keyer)=>{
   c.keyer=k
   const png=await frame(p,0,h,undefined,s,true,true)
   const data=await sharp(png).ensureAlpha().raw().toBuffer()
   const pixel=(x:number,y:number)=>Array.from(data.subarray((y*w+x)*4,(y*w+x)*4+4))
   const values=cases.map((_,i)=>pixel(i*100+50,122))
   console.log(k.space,k.invert?'反向':'',values.map(v=>v[3]))
   return {pixel,values}
 }
 const k=keyPresets[0].settings
 const plain=await check({...k,spill:0})
 const clean=await check(k)
 assert.equal(clean.values[0][3],0);assert.equal(clean.values[1][3],0)
 assert.equal(clean.values[2][3],255);assert.equal(clean.values[3][3],255)
 assert.equal(clean.values[4][3],128);assert.equal(clean.values[5][3],0)
 assert.equal(clean.values[7][3],255);assert.equal(clean.values[8][3],255)
 const alpha=Array.from({length:1000},(_,x)=>clean.pixel(x,450)[3])
 const edge=alpha.filter(v=>v>8&&v<247)
 console.log('幕布过渡带宽',edge.length)
 assert(edge.length>30)
 const at=alpha.findIndex(a=>a>101)
 const b=plain.pixel(at,450),d=clean.pixel(at,450)
 console.log('溢色校正前后',b,d)
 assert(d[1]<b[1]-10&&d[3]===b[3])
 const inv=await check({...k,invert:true})
 for(const i of [0,1,2,3])assert.equal(inv.values[i][3]+clean.values[i][3],255)
 assert.equal((await check({...k,samples:['#2222cc']})).values[2][3],0)
 const black=await check(keyPresets[2].settings)
 assert.equal(black.values[9][3],0)
 const wht=await check(keyPresets[3].settings)
 assert.equal(wht.values[8][3],0)
 const trim=await check({...k,feather:3,shift:-6})
 const grow=await check({...k,feather:3,shift:6})
 const diff=trim.pixel(199,190)[3]-grow.pixel(199,190)[3]
 assert(diff< -120)
 const result=await render(p,{format:'mov',quality:'master',codec:'prores4444',subs:true,qc:true,alpha:true},base,new Job('test','',()=>{}))
 const aout=await ff([...inputArgs(result.file),'-an','-frames:v','1','-vf','alphaextract','-pix_fmt','gray','-f','rawvideo','pipe:1'])
 console.log('4444 透明度',cases.map((_,i)=>aout.stdout[100*w+50+i*100]))
 assert(Math.abs(aout.stdout[100*w+450]-128)<4&&aout.stdout[100*w+550]<2)
 assert(!validKeyer({...k,white:.5,black:.51}))
 assert.equal(keyTable(k).length,4*33**3)
 console.log('支持亮度键、多色、边缘收缩扩张、原有透明保护与抑制溢色')
}
main().catch(e=>{console.error(e);process.exitCode=1})
