
import {frameBias} from '../core/pts'
import {type Asset,type Clip,type Project,type Sequence,active,findClip,mediaBy,clamp,assert,dimensions} from '../core/model'
import {type Attention,frameBox,focusPatch,canReframe} from '../core/framing'
import {processTask} from './tracking'
import {inputArgs,mediaFile,ingestColor} from './media'
import {type Job} from './jobs'
import {type Projects,checkAssets} from './projects'
import {ff,exists,log,reportError,shortHash} from './system'
import {type Goal,instructions} from '../agent/intents'
import {protectFaces} from '../core/sight'
import {Sight} from './sight'
const cache=new Map<string,Attention[]>()
export async function analyzeFraming(s:Sequence,c:Clip,a:Asset,j:Job,staticView=false){
 const box=frameBox(s,c,a)
 if(box.window>.99)throw Error('画面已经适应当前比例，无需重构图')
 const id=shortHash(JSON.stringify([a.hash,s.w,s.h,s.fps,c.len,c.offset,c.speed,c.crop]))
 const u=c.crop,mw=a.w*(1-u.l-u.r),mh=a.h*(1-u.t-u.b)
 const factor=144/Math.max(mw,mh)
 const w=Math.max(16,Math.round(mw*factor)),h=Math.max(16,Math.round(mh*factor))
 const step=Math.max(1,Math.round(s.fps/5),Math.ceil(c.len/560)),frames:number[]=[]
 for(let f=0;f<c.len;f+=step){frames.push(f);if(a.kind==='image')break}
 const size=w*h*3
 let attention=cache.get(id)
 if(!attention){
   const bytes=new ArrayBuffer(size*frames.length),view=new Uint8Array(bytes)
   let pos=0
   const src=await exists(mediaFile(a,'proxy'))?mediaFile(a,'proxy'):a.path
   const seek=Math.floor(Math.max(0,c.offset-.32)*4)/4
   const rate=s.fps/(step*c.speed)
   const vf=a.kind==='image'?[]:['settb=AVTB','setpts=PTS-'+Math.round((c.offset-seek)*1e6)+'-'+(frameBias(a)),'fps='+rate.toFixed(9)+':round=up:start_time=0','tpad=stop_mode=clone:stop_duration='+Math.max(1,3/rate).toFixed(6)]
   vf.push(...ingestColor(a,src===a.path))
   if(u.l||u.r||u.t||u.b)vf.push('crop=iw*'+(1-u.l-u.r)+':ih*'+(1-u.t-u.b)+':iw*'+u.l+':ih*'+u.t)
   vf.push('scale='+w+':'+h+':flags=area','format=rgb24')
   await ff([...(seek?['-ss',seek.toFixed(5)]:[]),...inputArgs(src),'-an','-map','0:V:0','-vf',vf.join(','),'-frames:v',String(frames.length),'-c:v','rawvideo','-threads','1','-f','rawvideo','pipe:1'],
    {signal:j.signal,nice:true,chunk:d=>{view.set(d,pos);pos+=d.length}})
   assert(pos===bytes.byteLength,'镜头解码不完整，请检查原片')
   attention=await processTask<Attention[]>({mode:'attention',bytes,w,h,frames,box},j.signal)
   if(cache.size>128)cache.delete(cache.keys().next().value!)
   cache.set(id,attention)
 }
 const patch=focusPatch(c,s,box,attention,staticView)
 return {patch,box,attention}
}
export async function applyFraming(repo:Projects,p:Project,id:string,j:Job,mode:string){
 const s=active(p),hit=findClip(s,id),a=mediaBy(p,hit?.c.asset)
 if(!hit||!a||a.kind==='audio'||!canReframe(hit.c)||hit.track.locked)throw Error('请先选中未锁定、未变换、无蒙版和关键帧的画面片段')
 j.update(.1,'分析画面分布和运动方向')
 const source={...a}
 await checkAssets([source]);assert(!source.changed&&!source.offline,'请先重新链接素材')
 const {patch,attention}=await analyzeFraming(s,hit.c,a,j,mode==='fixed')
 const scanner=new Sight(j)
 let faces=false
 try{
    j.update(.78,'核对人物是否超出画幅')
    const proposed={...hit.c,...patch}
    const found=await scanner.inspect(s,proposed,a,180,4)
    const checked=protectFaces(s,proposed,a,found,mode==='fixed',attention)
    if(checked.patch){Object.assign(patch,checked.patch);faces=true}
 }catch(e){j.check();log('复核人物',e)}finally{scanner.close()}
 j.check()
 const changed=patch.keys.length||patch.x!==.5||patch.y!==.5
 await repo.edit([{op:'set',id,patch}],'智能构图',p.revision,'本机',true,p.id,()=>!j.signal.aborted)
 return {message:faces?'已减少人物裁切，取景和关键帧可编辑':changed?(patch.keys.length?'已生成 '+patch.keys.length+' 个构图关键帧':'已调整画面中心'):'没有显著的偏离主体，已居中铺满'}
}
export async function frameVersions(p:Project,list:Sequence[],goal:Goal,j:Job,notes:string[],picked?:Set<string>,adjusted?:Map<Clip,Attention[]>){
 const raw=goal.prompt
 const requested=/智能构图|智能裁切|跟随主体|主体居中|跟踪主体/.test(instructions(raw))
 if(goal.autoFrame===false||(!requested&&(!['mix','talk','story','shorts'].includes(goal.mode)||!goal.ratio&&!goal.paired))||/不裁切|固定构图|中心裁切|居中裁切|不移动|不跟随|不重构图|不要智能构图|完整画面|虚化背景|背景虚化|保留黑边/.test(raw))return
 const map=new Map(p.media.map(a=>[a.id,a]))
 const work=list.flatMap(s=>{
   const layers=s.tracks.filter(t=>t.type==='video'&&!t.hidden&&!t.locked&&t.clips.length)
   const targets=picked?layers.flatMap(t=>t.clips).filter(c=>picked.has(c.id)):layers.at(-1)?.clips||[]
   return targets.filter(c=>canReframe(c)&&(requested||c.fit==='cover')&&map.has(c.asset!)&&frameBox(s,c,map.get(c.asset!)!).window<.83).map(c=>({s,c}))
 })
 if(!work.length)return
 let changed=0,motion=0,failed=0
 for(const [i,{s,c}] of work.entries()){
   await j.checkpoint()
   j.update(.6+.059*i/work.length,'匹配画幅与画面重心 · '+(i+1)+' / '+work.length)
   try{
    const {patch,attention}=await analyzeFraming(s,c,map.get(c.asset!)!,j,/固定取景/.test(raw))
    if(patch.keys.length)motion++
    if(patch.keys.length||patch.x!==.5||patch.y!==.5)changed++
    Object.assign(c,patch);adjusted?.set(c,attention)
   }catch(e){j.check();log('构图',e);failed++}
 }
 notes.push('在本机分析 '+work.length+' 个画幅不一致的镜头，调整 '+changed+' 个画面中心，其中 '+motion+' 个保留可编辑的运动路径。'+(failed?failed+' 个镜头未能分析，保留原构图。':''))
}
