import {end,clamp,lengthOf,type Clip,type Track,type Sequence,type QC,type Report} from './model'
import {layoutText} from './caption'
import {textRect,type Rect} from './sight'
type Row={c:Clip;t:Track;box:Rect;simple:boolean}
const intersects=(a:Rect,b:Rect)=>a.r>b.l&&a.l<b.r&&a.b>b.t&&a.t<b.b
const inside=(a:Rect)=>a.l>=.005&&a.r<=.995&&a.t>=.045&&a.b<=.955
const ordinary=(c:Clip)=>!c.keys.length&&!c.rotation&&!c.bindings?.length&&(!c.rig||c.rig.off)&&!c.pins?.length&&!(c.fadeIn&&c.inFx!=='none'&&c.inFx!=='fade')&&!(c.fadeOut&&c.outFx!=='none'&&c.outFx!=='fade')
function rows(s:Sequence,lo=0,hi=Infinity){
 const stencil=new Set(s.tracks.map(t=>t.matte?.source))
 return s.tracks.filter(t=>t.type==='text'&&!t.hidden&&!stencil.has(t.id)).flatMap(t=>t.clips.filter(c=>c.start<hi&&end(c)>lo&&!c.hidden&&c.opacity>0&&!!c.text?.trim()).map(c=>({t,c,box:textRect(c,s,0),simple:!!ordinary(c)&&!t.matte}))).sort((a,b)=>a.c.start-b.c.start)
}
// A sweep over intervals, not an N-by-N comparison of every line in a feature.
function pairs(list:Row[],visit:(a:Row,b:Row)=>void){
 let active:Row[]=[]
 for(const b of list){
   active=active.filter(a=>end(a.c)>b.c.start)
   for(const a of active)visit(a,b)
   active.push(b)
 }
}
export function textConflicts(s:Sequence,lo:number,hi:number){
 const issues:QC[]=[]
 if(!s.tracks.some(t=>t.type==='text'&&!t.hidden&&t.clips.some(c=>c.caption)))return issues
 const seen=new Set<string>()
 pairs(rows(s,lo,hi),(a,b)=>{
    if(!a.c.caption&&!b.c.caption||!a.simple||!b.simple||!intersects(a.box,b.box))return
    const f=Math.max(lo,a.c.start,b.c.start),until=Math.min(hi,end(a.c),end(b.c))
    if(f>=until)return
    const both=a.c.caption&&b.c.caption
    for(const [v,z] of [[a,b],[b,a]]){
      const c=v.c
      if(!c.caption||seen.has(c.id))continue
      seen.add(c.id)
      issues.push({clip:c.id,f,end:until,name:both?'字幕重叠':'字幕与标题重叠',fix:'clearText',kind:'warn',
        detail:'「'+c.text!.slice(0,28)+'」可能挡住 '+z.t.name+' 的「'+z.c.text!.slice(0,28)+'」。请核对字体和位置。'})
    }
 })
 return issues
}
export type CaptionScope={ids?:Set<string>;range?:[number,number];keepTime?:boolean}
function protectedAt(marks:number[],start:number,until:number){
 let a=0,b=marks.length
 while(a<b){const mid=(a+b)>>>1;if(marks[mid]<start)a=mid+1;else b=mid}
 return a<marks.length&&marks[a]<until
}
/** Write only to a candidate. Never trim dialogue, cue times or another clip to solve a collision. */
export function adjustText(s:Sequence,report:Report,scope:CaptionScope={}){
 const affected=new Map<string,Set<string>>()
 for(const x of report.issues)if(x.clip&&x.fix){
    let v=affected.get(x.clip);if(!v)affected.set(x.clip,v=new Set())
    v.add(x.fix)
 }
 if(!affected.size)return 0
 const marks=s.marks.map(m=>m.frame).sort((a,b)=>a-b)
 const [lo,hi]=scope.range||[0,lengthOf(s)]
 const list=rows(s),span=lengthOf(s)
 function movable({c,t,simple}:Row){
   return simple&&!t.locked&&c.caption&&c.style&&!c.locked&&!c.group&&(!scope.ids||scope.ids.has(c.id))&&c.start>=lo&&end(c)<=hi&&!protectedAt(marks,c.start,end(c))
 }
 const changed=new Set<string>()
 // Extend short captions into free space only. Never cross a mark, another text entry or the end of a range.
 if(!scope.keepTime){
   for(const [i,v] of list.entries()){
     const c=v.c
     if(!movable(v)||!affected.get(c.id)?.has('duration')||c.reveal||c.typeTime||c.cues?.length)continue
     const out=Math.min(hi,span,list[i+1]?.c.start??hi,c.start+Math.ceil(.65*s.fps))
     if(out>end(c)&&!protectedAt(marks,end(c),out)){
       c.len=out-c.start;changed.add(c.id)
     }
   }
 }
 const peers=new Map<Row,Row[]>()
 function link(a:Row,b:Row){
    const rivals=peers.get(a)
    if(rivals)rivals.push(b);else peers.set(a,[b])
 }
 pairs(list,(a,b)=>{if(affected.has(a.c.id))link(a,b);if(affected.has(b.c.id))link(b,a)})
 const last=new Map<Track,number>()
 for(const v of list){
   const {c,t}=v
   const fixes=affected.get(c.id)
   if(!fixes||!movable(v)||!c.style)continue
   const others=peers.get(v)||[]
   if(others.some(x=>!x.simple))continue
   const q={...c,style:{...c.style}}
   if(fixes.has('resize')){
     const lower=Math.max(.024,q.style.size*.68)
     while(q.style.size>lower&&layoutText(q,s.w,s.h).lines.length>2)q.style.size=Math.max(lower,q.style.size-.002)
   }
   let rect=textRect(q,s,0)
   if(fixes.has('safe')){
     const ratio=Math.min(1,.97/Math.max(.001,rect.r-rect.l),.89/Math.max(.001,rect.b-rect.t))
     if(ratio<.6)continue
     if(ratio<1){q.scale=clamp(q.scale*ratio,.02,12);rect=textRect(q,s,0)}
     q.x+=Math.max(0,.012-rect.l)-Math.max(0,rect.r-.988)
     rect=textRect(q,s,0)
   }
   if(!inside(rect)||others.some(o=>intersects(rect,o.box))){
     const h=(rect.b-rect.t)/2
     const prior=last.get(t)??c.y
     const positions=[prior,.95-h,.05+h,.875,.84,.805,.75,.68,.61,.55,.47,.39,.31,.23,.16,...others.flatMap(({box})=>[box.t-h-.009,box.b+h+.009])]
     const valid=[...new Set(positions)].filter(y=>{
       const r={...rect,t:y-h,b:y+h}
       return inside(r)&&!others.some(o=>intersects(r,o.box))
     })
     const price=(y:number)=>Math.abs(y-c.y)+.25*Math.abs(y-prior)
     if(!valid.length)continue
     q.y=valid.sort((a,b)=>price(a)-price(b))[0]
   }
   if(q.x===c.x&&q.y===c.y&&q.scale===c.scale&&q.style.size===c.style.size)continue
   const result=textRect(q,s,0)
   if(!inside(result)||others.some(o=>intersects(result,o.box)))continue
   c.x=q.x;c.y=q.y;c.scale=q.scale;c.style.size=q.style.size;v.box=result
   last.set(t,q.y);changed.add(c.id)
 }
 return changed.size
}
