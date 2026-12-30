import path from 'node:path'
import {storyRows,type StoryRow} from '../core/story-pass'
import {type Sequence,type Project,assert,clamp,lengthOf,tc} from '../core/model'
import {reviewShots,type SceneCheck} from '../core/shot-review'
import {audit} from '../core/quality'
import {frame} from './render'
import {checkAssets} from './projects'
export type Proof={frame:number;data:Buffer}
export async function mosaic(frames:Proof[],s:Pick<Sequence,'w'|'h'|'fps'>,cols:number,compact=false){
 assert(frames.length>0&&frames.length<=24,'未取得审片画面')
 const {CanvasElement,Image,GlobalFonts}=require(path.resolve(__dirname,'../node_modules/@napi-rs/canvas-win32-x64-msvc/skia.win32-x64-msvc.node'))
 GlobalFonts.enableSystemFonts()
 const vertical=s.h>s.w,w=vertical?(compact?176:250):(compact?288:426),h=vertical?(compact?282:400):(compact?168:240)
 const gutter=compact?20:26
 cols=Math.min(frames.length,Math.max(1,cols))
 const canvas=new CanvasElement(w*cols,(h+gutter)*Math.ceil(frames.length/cols)),ctx=canvas.getContext('2d')
 ctx.fillStyle='#101416';ctx.fillRect(0,0,canvas.width,canvas.height)
 for(const [i,entry] of frames.entries()){
   const image=await new Promise<any>((resolve,reject)=>{
     const img=new Image()
     img.onload=()=>resolve(img);img.onerror=()=>reject(Error('审片抽帧解码失败'));img.src=entry.data
   })
   const x=i%cols*w,y=Math.floor(i/cols)*(h+gutter),ratio=Math.min((w-2)/image.width,h/image.height)
   const iw=image.width*ratio,ih=image.height*ratio
   ctx.drawImage(image,x+(w-iw)/2,y+(h-ih)/2,iw,ih)
   ctx.fillStyle='#23292a';ctx.fillRect(x,y+h,w-2,gutter-1)
   ctx.font='bold '+(compact?12:15)+'px Consolas';ctx.fillStyle='#79e2ca'
   ctx.fillText('F'+entry.frame,x+7,y+h+gutter-6)
   ctx.fillStyle='#f1f4f4';ctx.fillText(tc(entry.frame,s.fps),x+(compact?77:99),y+h+gutter-6)
 }
 return canvas.encode('jpeg',compact?84:91) as Promise<Buffer>
}
export async function readProof(p:Project,s:Sequence,indices:number[],signal:AbortSignal,compact:boolean,show?:(item:Proof)=>Promise<void>){
 const rows:Proof[]=[]
 for(const f of indices){
   signal.throwIfAborted()
   const short=Math.round(Math.min(compact?230:340, (compact?576:850)*Math.min(s.w,s.h)/Math.max(s.w,s.h)))
   const item={frame:f,data:await frame(p,f,short,signal,s)}
   signal.throwIfAborted()
   await show?.(item);rows.push(item)
 }
 return rows
}
export type ScreenArgs={overview?:boolean;offset?:number;limit?:number;center?:number;pictures?:boolean}
export function boardPage(s:Sequence,rows:SceneCheck[],args:ScreenArgs){
 const {offset=0,limit=2,center,pictures=true}=args,total=rows.length,frames=lengthOf(s)
 assert(typeof pictures==='boolean','pictures 必须是布尔值')
 assert(Number.isSafeInteger(offset)&&offset>=0&&offset<=total,'镜头序号超出范围')
 assert(Number.isSafeInteger(limit)&&limit>=1&&limit<=(pictures?2:40),'一次取 1–2 镜画面，纯文字可取 40 镜')
 let shots:SceneCheck[],at:number[],next:number|null=null
 if(center!=null){
   assert(Number.isSafeInteger(center)&&center>=0&&center<frames,'中心帧超出范围')
   const start=Math.max(0,center-4),stop=Math.min(frames,center+5)
   at=Array.from({length:stop-start},(_,k)=>k+start)
   shots=rows.filter(q=>q.start<stop&&q.until>start)
 }else{
   shots=rows.slice(offset,offset+limit)
   next=offset+shots.length<total?offset+shots.length:null
   at=shots.flatMap(q=>q.sample)
 }
 return {total,next,shots,samples:pictures?[...new Set(at)].sort((a,b)=>a-b):[]}
}
export function overviewPage(rows:StoryRow[],args:ScreenArgs){
 const {offset=0,limit=9,pictures=true}=args,total=rows.length
 assert(args.center==null&&typeof pictures==='boolean','overview 与 center 请分开使用，pictures 必须为布尔值')
 assert(Number.isSafeInteger(offset)&&offset>=0&&offset<=total,'总览区间序号超出范围')
 assert(Number.isSafeInteger(limit)&&limit>=1&&limit<=12,'总览一次取 1 到 12 个区间')
 const shots=rows.slice(offset,offset+limit)
 return {overview:true,total,next:offset+shots.length<total?offset+shots.length:null,shots,
   samples:pictures?shots.map(q=>q.sample):[],guide:'按编号逐格核对画面、原片秒数 from/to、字幕 captions 与同秒转写 speech。转写为空不代表没有对白。核查重复动作、口型、遮脸，疑点改用 center。'}
}
export async function screen(p:Project,s:Sequence,args:ScreenArgs,signal:AbortSignal,sheet?:StoryRow[]){
 assert(args.overview===undefined||typeof args.overview==='boolean','overview 必须为布尔值')
 const page=args.overview?overviewPage(sheet??storyRows(s),args):boardPage(s,reviewShots(s,audit(p,s).issues),args)
 const meta={project:p.id,sequence:s.id,revision:p.revision,fps:s.fps,...page}
 if(!page.samples.length)return meta
 const used=new Set(s.tracks.flatMap(t=>t.clips.map(c=>c.asset)))
 const assets=p.media.filter(a=>used.has(a.id)).map(a=>({...a}))
 await checkAssets(assets)
 assert(assets.every(a=>!a.offline&&!a.changed),'工程中有离线或已更换的素材，请在本机核对')
 const pictures=await readProof(p,s,page.samples,signal,!!args.overview)
 const preview=await mosaic(pictures,s,3,!!args.overview)
 signal.throwIfAborted()
 return {...meta,preview:{mimeType:'image/jpeg',data:preview.toString('base64')}}
}
