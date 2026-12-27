
import {type Clip,type Project,type Sequence,type Asset,findClip,mediaBy,clamp,assert,active} from '../core/model'
import {type Palette,noMatch,matchColors,matchPatch,balance} from '../core/profile'
import {flat} from '../core/looks'
import {extractJPEG} from './media'
import {imageEngine} from './pictures'
import {processTask} from './tracking'
import {Job} from './jobs'
import {checkAssets,Projects} from './projects'
export async function colorProbe(a:Asset,c:Clip,s:Sequence,at?:number,signal?:AbortSignal){
 const crop=c.crop
 const fps=s.fps
 const local=clamp(at==null?Math.floor(c.len/2):Math.round(at)-c.start,0,c.len-1)
 const pos=c.offset+(c.freeze?0:local*c.speed/fps)
 const w=Math.min(500,a.w),h=Math.min(340,a.h)
 const png=await extractJPEG(a,pos,w,h,signal,a.path,true)
 const img=imageEngine()(png).ensureAlpha().toColourspace('srgb')
 const {width=0,height=0}=await img.metadata()
 const left=Math.floor(width*crop.l),top=Math.floor(height*crop.t)
 const inside=img.extract({left,top,width:Math.max(1,width-left-Math.floor(width*crop.r)),height:Math.max(1,height-top-Math.floor(height*crop.b))})
 return inside.resize({width:184,height:144,fit:'inside'}).raw().toBuffer()
}
export async function measurement(p:Project,s:Sequence,c:Clip,signal?:AbortSignal,at?:number){
 const a=mediaBy(p,c.asset)
 if(!a||a.kind==='audio'||a.offline||a.changed)throw Error(c.name+' · 原片不可用')
 const frames:Buffer[]=[]
 const single=a.kind==='image'||c.freeze||c.len<s.fps*.6||at!=null
 for(const mark of single?[at]:[.24,.51,.79].map(k=>c.start+Math.floor(k*c.len))){
    frames.push(await colorProbe(a,c,s,mark,signal))
 }
 return processTask<Palette>({mode:'profile',frames,clip:c,luts:c.grade?.lut?{[c.grade.lut]:p.luts?.[c.grade.lut]}:{}},signal)
}
export type MatchRequest={targets:string[];source?:string;amount:number;protect:boolean;at?:number;auto?:boolean}
export async function matchShots(p:Project,s:Sequence,x:MatchRequest,job:Job,base=0,span=1){
 const ref=x.source?findClip(s,x.source)?.c:undefined
 assert(x.auto||ref&&ref.type==='video'&&ref.asset,'请选择可用的参考镜头')
 const ids=new Set(x.targets)
 const clips=s.tracks.filter(t=>!t.locked&&t.type==='video').flatMap(t=>t.clips.filter(c=>!c.locked&&ids.has(c.id)&&c.asset&&c!==ref))
 assert(clips.length>0,'请至少选一个参考镜头之外的可编辑片段')
 const photos=new Set([ref?.asset,...clips.map(c=>c.asset)])
 const list=p.media.filter(a=>photos.has(a.id)).map(a=>({...a}))
 await checkAssets(list)
 assert(list.every(a=>!a.offline&&!a.changed),'参考镜头或待调画面已移走或变更，请先检查素材')
 const master=ref?await measurement(p,s,ref,job.signal,x.at):undefined
 const changes:{id:string;patch:Partial<Clip>}[]=[],warnings:string[]=[]
 for(const [i,c] of clips.entries()){
   await job.checkpoint()
   job.update(base+span*i/clips.length,(x.auto?'白平衡':'镜头匹配')+' · '+(i+1)+' / '+clips.length+'　'+c.name.slice(0,40))
   try{
     if(ref&&master){
       const full=noMatch(c)
       const a=await measurement(p,s,full.grade?{...full,grade:{...full.grade,amount:1}}:full,job.signal)
       changes.push({id:c.id,patch:matchPatch(c,matchColors(a,master,ref.name,x.amount,x.protect))})
     }else{
       const a=await measurement(p,s,{...c,grade:undefined,saturation:1,contrast:1,brightness:1,hue:0},job.signal)
       if(a.confidence<.012)throw Error('中性色不足')
       changes.push({id:c.id,patch:{grade:{...flat,...c.grade,...balance(a.gray)}}})
     }
   }catch(e){job.check();warnings.push(c.name.slice(0,40)+' · '+(e as Error).message.slice(0,120))}
 }
 job.check()
 if(!changes.length)throw Error('没有可校正的画面。'+(warnings[0]||''))
 const message=(ref?'以「'+ref.name.slice(0,48)+'」为参考，匹配':'自动白平衡 · ')+changes.length+' 段'+(warnings.length?'，跳过 '+warnings.length+' 段。'+warnings[0]:'')
 return {changes,warnings,message}
}
export async function commitMatch(repo:Projects,p:Project,x:MatchRequest,job:Job){
 const result=await matchShots(p,active(p),x,job,0,.96)
 for(const w of result.warnings.slice(0,20))job.say(w)
 await repo.edit(result.changes.map(o=>({...o,op:'set'})),x.auto?'自动白平衡':'镜头色彩匹配',p.revision,'本机',true,p.id,()=>!job.signal.aborted)
 return {message:result.message}
}
