import {sample,base} from './util'
import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import {join} from 'node:path'
import {active,makeClip,project,mainTrack,defaultStyle} from '../core/model'
import {presetInk} from '../core/letter-presets'
import {validate} from '../core/edit'
import {layoutText,wrapText} from '../core/caption'
import {inputArgs,probe} from '../desktop/media'
import {ff} from '../desktop/system'
import {frame,render} from '../desktop/render'
import {imageEngine} from '../desktop/pictures'
import {Job} from '../desktop/jobs'
async function run(){
 const w=640,h=360,n=24
 const p=project('动效字母版',w,h,30),s=active(p),t=mainTrack(s,'text')
 p.media=await sample()
 const src=mainTrack(s,'video'),a=mainTrack(s,'audio')
 const root=join(base,'动效字混合')
 await fs.mkdir(root,{recursive:true})
 const c=(f:number,len:number,text:string,dynamic=true)=>makeClip(undefined,f,s.fps,{text,len,
    style:{...defaultStyle(false),size:.163},kinetic:dynamic?presetInk('glass',len,s.fps):undefined})
 a.clips=[makeClip(p.media[3],0,30,{len:n})]
 const pcm=(f:string)=>ff([...inputArgs(f),'-map','0:a:0','-f','s24le','-ar','48000','pipe:1']).then(r=>r.stdout)
 const mov=async()=>render(p,{format:'mov',quality:'master',codec:'prores4444',subs:true,qc:true,alpha:true},root,new Job('test','混合',()=>{}))
 t.clips=[c(0,24,'普通文字',false)]
 const control=await mov()
 t.clips=[c(1,7,'第一段'),c(9,6,'普通字',false),c(16,8,'第三段')]
 validate(p)
 const result=await mov(),file=result.file
 const source=await probe(file)
 const orig=await pcm(control.file),withText=await pcm(file)
 assert(orig.length&&orig.equals(withText),'动效没有改变 PCM')
 assert.equal(result.report.frames,n)
 const alpha=await ff([...inputArgs(file),'-map','0:v:0','-vf','alphaextract,format=gray','-threads','2','-f','rawvideo','-pix_fmt','gray','pipe:1'])
 const counts=Array.from({length:n},(_,i)=>alpha.stdout.subarray(i*w*h,(i+1)*w*h).filter(x=>x>80).length)
 console.log('4444 复核',source.pixelFormat,counts,'PCM 相同',orig.length)
 assert.equal(counts.length,n)
 assert(counts[0]===0&&counts[4]>800&&counts[8]===0&&counts[11]>500&&counts[15]===0&&counts[20]>800)
 const capture=async(i:number,short=360,deep=false,subs=true)=>imageEngine()(await frame(p,i,short,undefined,s,true,true,subs,deep)).ensureAlpha().raw().toBuffer({resolveWithObject:true})
 const ink=async(i:number,deep=false,subs=true)=>{
    const {data,info}=await capture(i,360,deep,subs)
    let total=0
    for(let j=3;j<data.length;j+=4)if(data[j]>80)total++
    return total
 }
 src.clips=[makeClip(p.media[0],0,30,{len:n})]
 src.matte={source:t.id,mode:'alpha'}
 t.hidden=true
 validate(p)
 const matte=await ink(4,true)
 console.log('文字轨道遮罩面积',matte)
 assert(matte>1000&&matte<w*h*.24)
 assert((await ink(8,true))===0)
 delete src.matte
 t.hidden=false
 const mixed=await capture(4)
 assert.equal(mixed.data.filter((v,i)=>i%4===3&&v>240).length,w*h)
 src.clips=[]
 t.clips=[{...c(0,24,'字幕行'),caption:true}]
 assert((await ink(12,true))>1000)
 assert.equal(await ink(12,true,false),0)
 assert.deepEqual(wrapText('我🧑‍🚀é好',1),['我','🧑‍🚀','é','好'])
 s.w=3840;s.h=2160
 const letters=c(0,24,'这是刚好跨过换行临界的一行字')
 letters.style!.size=.136
 letters.kinetic=presetInk('breath',24,30)
 t.clips=[letters]
 let hit=false
 for(let px=200;px<400;px++){
   letters.style!.size=px/2160
   if(layoutText(letters,640,360).lines.length!==layoutText(letters,s.w,s.h).lines.length){hit=true;break}
 }
 assert(hit)
 const extent=async(h:number)=>{
   const {data,info}=await capture(12,h)
   let first=info.height,stop=-1
   for(let i=3;i<data.length;i+=4)if(data[i]>72){const y=Math.floor(i/4/info.width);first=Math.min(first,y);stop=Math.max(stop,y)}
   console.log('字形高度',info.width,info.height,first,stop)
   return (stop-first)/info.height
 }
 const small=await extent(360),large=await extent(2160)
 assert(small>.02&&Math.abs(large-small)<.017,'低清预览换行偏差过大')
 console.log('混合 ASS 与逐字动效的多段透明母版、带声图层、文字遮罩、隐藏字幕与 4K 换行核对通过')
}
run().catch(e=>{console.error(e);process.exitCode=1})
