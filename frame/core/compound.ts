
import {mapField} from './spatial'
import {rebaseAutomation,shiftAutomation} from './automation'
import {active,type Asset,type Clip,type Project,type Sequence,type Track,assert,seqClone,lengthOf,end,uid,sorted,track,makeClip,mediaBy,findClip,now} from './model'
export type Composite={sequence:string;alpha:boolean;built:string;dirty?:boolean}
export type CompositeRequest={ids?:string[];name?:string;alpha?:boolean;asset?:string;parent?:string}
export function instances(p:Project,asset:string){
 return p.sequences.flatMap(s=>s.tracks.flatMap(t=>t.clips.filter(c=>c.asset===asset).map(c=>({s,t,c}))))
}
export function validateComps(p:Project){
 const links=p.media.filter(a=>a.compound)
 if(!links.length)return
 const all=new Map(p.sequences.map(s=>[s.id,s])),seen=new Set<string>()
 const refs=new Map(links.map(a=>[a.id,a.compound!.sequence]))
 for(const a of links){
   const c=a.compound!
   assert(!a.warp&&c&&all.has(c.sequence)&&typeof c.alpha==='boolean'&&typeof c.built==='string'&&c.built.length<60&&(c.dirty==null||typeof c.dirty==='boolean'),'复合片段需要保留对应子时间线')
   assert(!seen.has(c.sequence),'同一子时间线只能有一个已发布版本');seen.add(c.sequence)
 }
 const done=new Set<string>(),visiting=new Set<string>()
 function visit(id:string){
  if(done.has(id))return
  assert(!visiting.has(id),'不能把复合片段放进它自身或相互引用的子时间线')
  assert(visiting.size<64,'复合片段嵌套过深')
  visiting.add(id)
  for(const t of all.get(id)!.tracks)for(const c of t.clips){
   const sub=c.asset&&refs.get(c.asset)
   if(sub)visit(sub)
  }
  done.add(id);visiting.delete(id)
 }
 for(const s of p.sequences)visit(s.id)
}
export function markChanges(prev:Project,next:Project){
 const assets=next.media.filter(a=>a.compound)
 if(!assets.length)return
 const oldMedia=new Map(prev.media.map(a=>[a.id,a]))
 const newMedia=new Map(next.media.map(a=>[a.id,a]))
 const oldSeq=new Map(prev.sequences.map(s=>[s.id,s]))
 const seq=new Map(next.sequences.map(s=>[s.id,s]))
 for(const a of assets){
   const m=a.compound!,s=seq.get(m.sequence),old=oldMedia.get(a.id)
   if(!s||!old||old.hash!==a.hash||m.dirty)continue
   const relink=s.tracks.some(t=>t.clips.some(c=>c.asset&&oldMedia.get(c.asset)?.hash!==newMedia.get(c.asset)?.hash))
   if(relink||JSON.stringify(oldSeq.get(m.sequence))!==JSON.stringify(s))m.dirty=true
 }
}
export function prepareComposite(p:Project,request:CompositeRequest){
 const old=request.asset?mediaBy(p,request.asset):undefined
 const parent=active(p)
 if(request.asset){
   if(!old?.compound)throw Error('找不到复合片段')
   const seq=p.sequences.find(s=>s.id===old.compound!.sequence)
   if(!seq)throw Error('找不到子时间线')
   const copies=instances(p,old.id)
   assert(copies.every(({c,t})=>!t.locked&&!c.locked),'有引用被锁定，无法更新，请先解锁')
   assert(seq.tracks.some(t=>t.clips.length),'子时间线中没有可用内容')
   return {seq,old,start:0,layer:0,alpha:old.compound.alpha,audioOnly:old.kind==='audio'}
 }
 const ids=new Set(request.ids||[])
 const list=parent.tracks.flatMap((t,index)=>t.clips.filter(c=>ids.has(c.id)).map(c=>({t,c,index})))
 assert(list.length&&list.length===ids.size,'请先选中需要合成的片段')
 assert(list.every(({t,c})=>!c.locked&&!t.locked),'选择中包含锁定片段')
 assert(parent.tracks.length<128,'请预留一条复合轨道')
 const audioOnly=!list.some(x=>x.t.type!=='audio')
 const start=list.reduce((a,b)=>Math.min(a,b.c.start),Infinity),stop=list.reduce((a,b)=>Math.max(a,end(b.c)),0)
 const layer=list.find(x=>audioOnly||x.t.type!=='audio')!.index
 const partial={...parent,marks:parent.marks.filter(x=>x.frame>=start&&x.frame<stop),tracks:parent.tracks.map(t=>({...t,clips:t.clips.filter(c=>ids.has(c.id))})).filter(t=>t.clips.length)}
 const seq=seqClone(partial,String(request.name||'复合片段').trim().slice(0,120)||'复合片段')
 seq.masterDb=0;delete seq.in;delete seq.out
 for(const m of seq.marks)m.frame-=start
 for(const t of seq.tracks){
   if(t.spatial)t.spatial=mapField(t.spatial,r=>rebaseAutomation(r,start,stop))
   if(t.automation)t.automation=rebaseAutomation(t.automation,start,stop)
   for(const c of t.clips)c.start-=start
 }
 return {seq,start,layer,alpha:!audioOnly&&request.alpha!==false,audioOnly}
}
export function insertComposite(p:Project,seq:Sequence,a:Asset,start:number,layer:number,ids:string[]){
 const parent=active(p),set=new Set(ids)
 for(const t of parent.tracks)t.clips=t.clips.filter(c=>!set.has(c.id))
 const t=track(a.kind==='audio'?'audio':'video',seq.name)
 const c=makeClip(a,start,parent.fps,{len:lengthOf(seq),name:seq.name,color:'#71558c'})
 t.clips=[c]
 parent.tracks.splice(layer,0,t)
 p.media.push(a);p.sequences.push(seq)
 return c.id
}
export function refreshComposite(p:Project,asset:Asset,parent:string|undefined,resize:(c:Clip,ratio:number)=>void){
 const old=mediaBy(p,asset.id)
 if(!old||!old.compound)throw Error('找不到需要更新的复合片段')
 assert(old.kind===asset.kind,'复合片段类型不能改变')
 const copies=instances(p,asset.id)
 const affected=new Map<string,Map<string,{delta:number;end:number;id:string}[]>>()
 for(const {s,t,c} of copies){
   assert(!c.locked&&!t.locked,'复合片段引用被锁定')
   assert(c.type!=='audio'||asset.audio,'有独立的音轨引用，请保留子时间线的声音')
   const full=!c.freeze&&c.offset===0&&Math.abs(c.len-Math.round(old.duration*s.fps/c.speed))<=1
   if(full){
     const before=c.len,stop=end(c)
     const len=Math.max(1,Math.round(asset.duration*s.fps/c.speed))
     if(len!==before){
      if(!affected.has(s.id))affected.set(s.id,new Map())
      const items=affected.get(s.id)!
      if(!items.has(t.id))items.set(t.id,[])
      items.get(t.id)!.push({end:stop,delta:len-before,id:c.id})
      resize(c,len/before)
     }
   }else assert(c.offset<asset.duration&&(c.freeze||c.len<=Math.round((asset.duration-c.offset)*s.fps/c.speed)+1),'新时长短于已裁切引用，请先调整父时间线的片段范围')
 }
 for(const s of p.sequences)if(affected.has(s.id))for(const t of s.tracks){
   const items=affected.get(s.id)!.get(t.id)
   if(!items)continue
   for(const c of t.clips){
     const delta=items.reduce((n,x)=>x.end<=c.start&&x.id!==c.id?n+x.delta:n,0)
     if(delta){assert(!c.locked,'后方有锁定片段，请先解锁');c.start+=delta}
   }
 }
 Object.assign(old,asset,{tag:old.tag,notes:old.notes,starred:old.starred})
 if(parent&&copies.some(x=>x.s.id===parent))p.active=parent
 return copies.filter(x=>x.s.id===p.active).map(x=>x.c.id)
}
export function expandComposite(p:Project,id:string){
 const s=active(p),hit=findClip(s,id),a=mediaBy(p,hit?.c.asset)
 if(!hit||!a?.compound||hit.c.locked||hit.track.locked)throw Error('请选择未锁定的复合片段')
 const inner=p.sequences.find(x=>x.id===a.compound!.sequence)
 if(!inner)throw Error('子时间线已不存在')
 const c=hit.c
 assert(!c.freeze&&c.offset===0&&c.speed===1&&s.fps===inner.fps&&s.w===inner.w&&s.h===inner.h&&c.len===lengthOf(inner),'仅支持展开未裁切、未变速且尺寸帧率一致的完整复合片段')
 const copy=seqClone(inner,'展开'),index=s.tracks.indexOf(hit.track)
 const ids:string[]=[]
 for(const t of copy.tracks){
   if(t.spatial)t.spatial=mapField(t.spatial,r=>shiftAutomation(r,hit.c.start))
   if(t.automation)t.automation=shiftAutomation(t.automation,hit.c.start)
   for(const c of t.clips){c.start+=hit.c.start;ids.push(c.id)}
 }
 hit.track.clips=hit.track.clips.filter(x=>x.id!==id)
 s.tracks.splice(index,hit.track.clips.length?0:1,...copy.tracks)
 return ids
}
