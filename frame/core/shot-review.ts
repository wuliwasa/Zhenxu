import {end,sorted,frameAt,tc,dimensions,atKey,fades,type Asset,type Sequence,type Clip,type QC} from './model'

export type SceneCheck={
 id:string;start:number;until:number;sample:number[];key:number;labels:string[];layerAt?:number
 lines:{start:number;until:number;text:string;caption:boolean}[]
}
// Sweep through the independent tracks without ever sorting the project itself.
export function intersectClips(ordered:Clip[],other:Clip[],fn:(c:Clip,b:Clip)=>void){
 let i=0,open:Clip[]=[]
 for(const c of ordered){
  while(i<other.length&&other[i].start<end(c))open.push(other[i++])
  open=open.filter(a=>end(a)>c.start)
  for(const a of open)if(a.start<end(c))fn(c,a)
 }
}
// Inspect the actual posture at the overlap, including keyframed masks and
// movement. A short transition crossing the frame edge alone is not a split.
export function sidePanel(c:Clip,a:Asset,s:Sequence,frame:number){
 if(!c.asset||c.hidden||c.adjustment||c.repair||c.bindings?.length||c.keyer?.enabled||c.rig||c.seam||c.roto?.length||c.pins?.length||c.blend&&c.blend!=='normal'||c.mask.inverse)return false
 if(a.alpha||a.layer||a.figure||a.art||a.world||a.portrait||a.compound)return false
 const local=frame-c.start,k=atKey(c,local),f=fades(c,local)
 if(local<0||local>=c.len||k.rotation||k.opacity*f.alpha<.85||f.wipe<1||f.circle<1||f.diagonal<1||f.open<1||f.slide)return false
 const d=dimensions(c,a,s.w,s.h),w=d.w*k.scale/s.w,h=d.h*k.scale/s.h
 if(!Number.isFinite(w+h)||!w||!h)return false
 let x0=k.x-w/2,x1=k.x+w/2,y0=k.y-h/2,y1=k.y+h/2
 if(c.mask.shape==='rect'){
   x0=Math.max(x0,k.x+w*(c.mask.x-.5-c.mask.w/2))
   x1=Math.min(x1,k.x+w*(c.mask.x-.5+c.mask.w/2))
   y0=Math.max(y0,k.y+h*(c.mask.y-.5-c.mask.h/2))
   y1=Math.min(y1,k.y+h*(c.mask.y-.5+c.mask.h/2))
 }else if(c.mask.shape!=='none')return false
 const ratio=Math.min(x1,1)-Math.max(0,x0)
 return y0<=.13&&y1>=.87&&y1-y0>=.78&&(x0<=.025||x1>=.975)&&ratio>=.25&&ratio<=.77
}
// Geometry alone never authorizes a revision.
export function panelIssues(s:Sequence,media:Map<string,Asset>,lo:number,hi:number){
 const tracks=s.tracks.filter(t=>t.type==='video'&&!t.hidden&&!t.matte&&!s.tracks.some(k=>k.matte?.source===t.id)&&t.clips.some(c=>!c.hidden&&!c.adjustment&&c.asset))
 if(tracks.length<2)return []
 const inside=(v:Clip)=>!!v.asset&&!v.hidden&&!v.adjustment&&!v.repair&&v.start<hi&&end(v)>lo
 const main=sorted(tracks.at(-1)!.clips.filter(inside))
 const candidates=sorted(tracks.slice(0,-1).flatMap(t=>t.clips.filter(inside)))
 const out:QC[]=[],reported=new Set<string>()
 intersectClips(main,candidates,(c,b)=>{
   if(c.asset===b.asset||reported.has(b.id))return
   const f=Math.max(c.start,b.start,lo),until=Math.min(end(c),end(b),hi)
   if(until-f<s.fps*.55)return
   const asset=media.get(b.asset!),mid=Math.floor((f+until-1)/2)
   if(!asset||atKey(c,mid-c.start).opacity<.85||!sidePanel(b,asset,s,mid))return
   if(b.keys.length||b.fadeIn||b.fadeOut){
     const margin=Math.floor((until-f)*.28)
     if(!sidePanel(b,asset,s,f+margin)||!sidePanel(b,asset,s,until-1-margin))return
   }
   reported.add(b.id)
   out.push({kind:'warn',name:'并排画面待确认',f:Math.floor((f+until-1)/2),end:until,clip:b.id,detail:'两个不同来源的画面同时出现约 '+((until-f)/s.fps).toFixed(1)+' 秒。核对是否需要观众同时比较两边，留意裁掉侧脸或遮住题字。'})
 })
 return out
}
export function tempoIssues(s:Sequence,lo:number,hi:number){
 const out:QC[]=[]
 const clips=sorted(s.tracks.filter(t=>t.type==='video'&&!t.hidden).flatMap(t=>t.clips.filter(c=>c.start<hi&&end(c)>lo&&c.asset&&!c.hidden&&!c.adjustment&&!c.repair&&!c.freeze)))
 for(const c of clips)if(c.speed<.65&&c.len>=s.fps*1.2){
  out.push({kind:'warn',name:'大幅慢放待看',clip:c.id,f:Math.max(lo,c.start),end:Math.min(hi,end(c)),detail:(c.len*c.speed/s.fps).toFixed(2)+' 秒原画延长到 '+(c.len/s.fps).toFixed(2)+' 秒。确认动作或情绪需要慢放，留意口型和步伐。'})
 }
 const spoken=sorted(s.tracks.filter(t=>t.type==='audio'&&!t.muted&&t.db> -60).flatMap(t=>t.clips.filter(a=>a.asset&&!a.muted&&a.db> -60&&a.start<hi&&end(a)>lo)))
 const reported=new Set<string>()
 intersectClips(clips,spoken,(c,a)=>{
   if(reported.has(c.id)||c.asset!==a.asset||Math.abs(c.speed-a.speed)<.01)return
   const first=Math.max(c.start,a.start,lo),last=Math.min(end(c),end(a),hi)
   if(first>=last)return
   const near=Math.abs(frameAt(c,first,s.fps)-frameAt(a,first,s.fps))
   const delta=Math.abs(c.speed-a.speed)*(last-first-1)/s.fps
   // J and L cuts often deliberately use different parts of the source.
   if(near>.08||delta<.12)return
   reported.add(c.id)
   out.push({kind:'warn',name:'同源声画变速不同',clip:c.id,f:first,end:last,detail:'从相同原片位置开始，尾部相对变化约 '+delta.toFixed(2)+' 秒。有说话口型请对照原速，旁白配画可保留。'})
 })
 return out
}
export function reviewShots(s:Sequence,issues:QC[]=[]):SceneCheck[]{
 const tracks=s.tracks.filter(t=>!t.hidden&&t.type==='video'&&t.clips.some(c=>!c.hidden&&!c.adjustment&&!c.repair))
 const main=tracks.at(-1)
 if(!main)return []
 const shots=sorted(main.clips.filter(c=>!c.hidden&&!c.adjustment&&!c.repair))
 const texts=sorted(s.tracks.filter(t=>t.type==='text'&&!t.hidden&&!s.tracks.some(k=>k.matte?.source===t.id)).flatMap(t=>t.clips.filter(c=>!c.hidden&&c.opacity>0&&c.text)))
 const layers=sorted(tracks.filter(t=>t!==main).flatMap(t=>t.clips.filter(c=>!c.hidden&&!c.adjustment&&!c.repair&&c.opacity>0)))
 const map=new Map<string,SceneCheck>()
 for(const c of shots){
   const edge=Math.max(0,Math.min(Math.round(s.fps*.12),Math.floor((c.len-1)/5)))
   const start=c.start,until=end(c)
   const sample=[start+edge,start+Math.floor((c.len-1)/2),until-1-edge]
   const item:SceneCheck={id:c.id,start,until,sample,lines:[],labels:[],key:0}
   if(c.speed<.8||c.speed>1.25){item.key+=3;item.labels.push('变速')}
   if(c.len>=s.fps*5){item.key+=2;item.labels.push('长镜头')}
   if(c.len<s.fps*.36){item.key+=2;item.labels.push('短镜头')}
   if(c.seam||c.fadeIn||c.fadeOut){item.key++;item.labels.push('转场')}
   map.set(c.id,item)
 }
 intersectClips(shots,texts,(c,b)=>{
   const item=map.get(c.id)!
   if(item.lines.length<12)item.lines.push({start:Math.max(c.start,b.start),until:Math.min(end(c),end(b)),text:b.text!.slice(0,125),caption:!!b.caption})
   if(!b.caption&&!item.labels.includes('字卡')){item.key++;item.labels.push('字卡')}
 })
 intersectClips(shots,layers,(c,b)=>{
   const item=map.get(c.id)!
   if(!item.labels.includes('多层画面')){
     item.labels.push('多层画面');item.key+=4
     item.layerAt=Math.floor((Math.max(c.start,b.start)+Math.min(end(c),end(b))-1)/2)
     item.sample.push(item.layerAt)
   }
 })
 const sortedIssues=issues.filter(q=>q.kind!=='info').sort((a,b)=>a.f-b.f)
 let i=0
 for(const c of shots){
   const row=map.get(c.id)!
   while(i<sortedIssues.length&&sortedIssues[i].f<row.start)i++
   for(let j=i;j<sortedIssues.length&&sortedIssues[j].f<row.until&&row.labels.length<8;j++){
     const q=sortedIssues[j]
     if(!row.labels.includes(q.name)){
       if(q.name.includes('面部短时'))row.key+=9
       if(q.name==='并排画面待确认'){row.key+=6;row.layerAt=q.f}
       row.labels.push(q.name);row.key+=q.kind==='block'?6:2
       if(row.sample.length<5)row.sample.push(q.f)
     }
   }
   if(row.until-row.start>=s.fps*4){
     for(const k of [.25,.75])row.sample.push(row.start+Math.floor((row.until-row.start-1)*k))
   }
   row.sample=[...new Set(row.sample)].sort((a,b)=>a-b)
 }
 return [...map.values()]
}
// Cover the beginning, middle and end even if all reported issues cluster in
// one scene. A score is a sampling priority, never a verdict on the picture.
export function chooseShots(rows:SceneCheck[],count:number){
 if(count<=0||!rows.length)return []
 if(rows.length<=count)return rows
 const chosen=new Set<SceneCheck>()
 const rank=(a:SceneCheck,b:SceneCheck)=>b.key-a.key||b.until-b.start-(a.until-a.start)||a.start-b.start
 const zones=Math.min(count,Math.max(1,Math.round(count*.65)))
 for(let n=0;n<zones;n++){
   const group=rows.slice(Math.floor(n*rows.length/zones),Math.floor((n+1)*rows.length/zones))
   chosen.add(group.sort(rank)[0])
 }
 for(const x of rows.slice().sort(rank)){if(chosen.size>=count)break;chosen.add(x)}
 return [...chosen].sort((a,b)=>a.start-b.start)
}
export function boardLine(x:SceneCheck,fps:number){
 const context=x.lines.map(l=>tc(l.start,fps)+(l.caption?' ':' 题字 ')+l.text.replace(/[\r\n]+/g,' ')).join(' / ')
 return tc(x.start,fps)+' – '+tc(x.until-1,fps)+'　'+(x.labels.join('、')||'主画面')+'　'+(context||'此镜无可见字幕')
}
