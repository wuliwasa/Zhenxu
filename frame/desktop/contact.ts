import path from 'node:path'
import {assert,type Asset} from '../core/model'
import {analyzeMotion} from '../core/motion-review'
import {sampleMoments} from '../core/shot-samples'
import {ff} from './system'
import {extractJPEG,inputArgs} from './media'
import {checkAssets} from './projects'

type Sample={asset:string;seconds?:number}
/** Contact sheet and a keyed index. No paths, filenames, words or embedded metadata. */
export async function contacts(media:Asset[],samples:Sample[],signal:AbortSignal){
 assert(Array.isArray(samples)&&samples.length>0&&samples.length<=12,'一次请选择 1 到 12 个采样点')
 const list=samples.map((x,i)=>{
   const a=media.find(a=>a.id===x?.asset)
   assert(a&&a.kind!=='audio'&&!a.offline&&!a.changed,'采样点 '+(i+1)+' 没有可读的授权画面')
   const seconds=x.seconds??0
   assert(Number.isFinite(seconds)&&seconds>=0&&(a.kind==='image'?seconds===0:seconds<a.duration),'采样点 '+(i+1)+' 的秒数超出原片')
   return {a,seconds}
 })
 const entries=Array.from(new Set(list.map(v=>v.a))).map(a=>({...a}))
 await checkAssets(entries)
 assert(entries.every(a=>!a.changed&&!a.offline),'有素材已移动或改变，需重新授权')
 const {CanvasElement,Image,GlobalFonts}=require(path.resolve(__dirname,'../node_modules/@napi-rs/canvas-win32-x64-msvc/skia.win32-x64-msvc.node'))
 GlobalFonts.enableSystemFonts()
 const loadImage=(bytes:Buffer)=>new Promise<any>((resolve,reject)=>{
   const image=new Image()
   image.onload=()=>resolve(image)
   image.onerror=()=>reject(Error('该帧解码失败'))
   image.src=bytes
 })
 const w=384,h=216,b=30,cols=Math.min(3,list.length),rows=Math.ceil(list.length/cols)
 const sheet=new CanvasElement(w*cols,rows*(h+b)),ctx=sheet.getContext('2d')
 ctx.fillStyle='#0e1114';ctx.fillRect(0,0,sheet.width,sheet.height)
 let next=0
 await Promise.all(Array.from({length:Math.min(2,list.length)},async()=>{
    while(next<list.length){
      signal.throwIfAborted()
      const i=next++,{a,seconds}=list[i]
      const t=a.kind==='image'?0:Math.min(seconds,Math.max(0,a.duration-1/Math.max(1,a.fps||30)))
      const img=await loadImage(await extractJPEG(a,t,w,h,signal,a.path,false,true))
      signal.throwIfAborted()
      const x=i%cols*w,y=Math.floor(i/cols)*(h+b)
      ctx.drawImage(img,x+(w-img.width)/2,y+(h-img.height)/2)
      ctx.fillStyle='#232930';ctx.fillRect(x,y+h,w-1,b-1)
      ctx.fillStyle='#60e0bd';ctx.font='bold 17px Arial';ctx.fillText(String(i+1).padStart(2,'0'),x+13,y+h+20)
      ctx.fillStyle='#f4f5f6';ctx.font='15px Arial';ctx.fillText(a.kind==='image'?'STILL':t.toFixed(3)+' s',x+52,y+h+20)
      list[i].seconds=t
    }
 }))
 return {samples:list.map(({a,seconds},i)=>({number:i+1,asset:a.id,seconds})),preview:{mimeType:'image/jpeg',data:(await sheet.encode('jpeg',90)).toString('base64')}}
}


/** Keep each request bounded, even for a multi-hour source. Offset is in source seconds. */
export async function survey(media:Asset[],id:string,offset:number,signal:AbortSignal,remember?:(motion:ReturnType<typeof analyzeMotion>)=>void){
 const a=media.find(a=>a.id===id)
 assert(a&&a.kind!=='audio'&&!a.offline&&!a.changed,'请选择可读的授权画面')
 if(a.kind==='image')return {...await contacts(media,[{asset:id,seconds:0}],signal),next:null}
 assert(Number.isFinite(offset)&&offset>=0&&offset<a.duration,'offset 需要原片内的秒数')
 const from=offset,to=Math.min(offset+30,a.duration),next=to<a.duration?to:null
 const src={...a}
 await checkAssets([src])
 assert(!src.changed&&!src.offline,'素材已移动或改变，请重新连接')
 let moments:ReturnType<typeof sampleMoments>=[],fallback=false
 try{
   const hz=6,width=64,height=36
   const {stdout}=await ff(['-ss',String(from),...inputArgs(a.path,a,2),'-t',String(to-from),
    '-map','0:V:0','-an','-vf','fps='+hz+',scale='+width+':'+height+':flags=area,format=gray','-f','rawvideo','pipe:1'],
    {timeout:16000,signal,nice:true,max:512*1024})
   moments=sampleMoments(stdout,from,to,hz,width*height)
   if(remember&&moments.length){
     const motion=analyzeMotion(stdout,from,hz,width,height)
     remember(motion)
     for(const seconds of motion.bars.slice(0,3)){
       if(seconds>=to)continue
       const close=moments.find(v=>Math.abs(v.seconds-seconds)<.09)
       if(close)close.hint='移动竖带，核对是否遮挡'
       else moments.push({seconds,hint:'移动竖带，核对是否遮挡',light:0,change:0})
     }
     moments.sort((a,b)=>a.seconds-b.seconds)
   }
 }catch{signal.throwIfAborted()}
 if(!moments.length){
    fallback=true
    const count=Math.min(7,Math.max(1,Math.ceil((to-from)*2)))
    moments=Array.from({length:count},(_,i)=>({seconds:from+(to-from)*i/count,hint:'等距取样',light:0,change:0}))
 }
 const sheet=await contacts(media,moments.map(m=>({asset:id,seconds:m.seconds})),signal)
 const samples=sheet.samples.map((v,i)=>({...v,hint:moments[i].hint,...(!fallback&&!moments[i].hint.startsWith('移动竖带')?{light:moments[i].light,change:moments[i].change}:{})}))
 return {...sheet,samples,from,to,next,guide:'按原片秒数排列。亮度和变化值仅供定位，请用 zx_frame 查看动作前后和遮挡，结合台词定剪点。next 非空时作为 offset 继续。'}
}
