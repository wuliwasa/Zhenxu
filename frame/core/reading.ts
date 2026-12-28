/** Caption boundaries are cut on source words. Never invent a word boundary
 * inside an ASR segment, even if one word alone exceeds the reading budget. */
import {end,sorted,type Clip,type Sequence,type QC,type Track} from './model'
import {mixOf} from './sound'
import {cells,layoutText} from './caption'
import {type CaptionScope} from './caption-review'
import {validType} from './typography'
import {closing,tail,open,digit,units,speaker} from './phrasing'
const breakAfter=/(?:把|被|将|从|对着|向|这个|这样一|因为|这座|虽然|怎么|第|叫作|来自|如果|或者|当时的|有个|这是|那是)$/u
const independent=/^(?:.{1,6}呢[？?]?|为什么[？?]?|真的[？?]?|怎么了[？?]?|谁[？?]|哪儿[？?]|什么[？?]|等一下[！!]?|别动[！!]?|好[！!。]?|对[。！!]?)$/u
// A brief question or answer can carry the entire beat. Merge only strong
// continuations, never a response, a change of speaker, or a separate title.
export function continuation(left:string,right:string){
 if(!left||!right||/[\r\n]/.test(left+right)||speaker.test(left)||speaker.test(right))return false
 if(closing.test(left)||independent.test(left)||independent.test(right))return false
 if(!/[\u3400-\u9fff]/.test(left)||!/[\u3400-\u9fff]/.test(right))return false
 if(/^[“「《【（]/.test(right)&&!breakAfter.test(left))return false
 return open.test(left)||tail.test(right)||digit.test(left)&&units.test(right)||
  (breakAfter.test(left)&&cells(left)<=10)||/^(?:怎么(?:说|记|写|做|叫|走|读|办|算|解释|称呼)|在哪[里儿]?|叫什么|是多少|是什么)[？?]?$/.test(right)||
  /^(?:的|地|得|们|了[。！]?|吗[？?]?|吧[。！]?|呀[。！]?|啊[。！]?|这件事)[。！？?]?$/.test(right)
}
const gapLimit=(s:Sequence)=>Math.floor(s.fps*.09)
const plain=(c:Clip)=>!!c.caption&&!!c.text&&!c.hidden&&c.opacity>0&&!c.keys.length&&!c.rotation&&!c.bindings?.length&&!c.rig&&!c.pins?.length&&!c.kinetic&&!c.reveal&&!c.typeTime&&!c.marks?.length&&!c.fadeIn&&!c.fadeOut&&!c.wipeIn&&!c.wipeOut&&!c.seam&&!c.effects?.length&&!c.optics?.length&&!c.roto?.length&&c.mask.shape==='none'
function canJoin(s:Sequence,a:Clip,b:Clip){
 const gap=b.start-end(a),l=a.text!.trim(),r=b.text!.trim(),length=end(b)-a.start
 if(gap<0||gap>gapLimit(s)||length>4.55*s.fps||Math.min(a.len,b.len)>1.6*s.fps||!continuation(l,r))return false
 if(a.x!==b.x||a.y!==b.y||a.scale!==b.scale||a.opacity!==b.opacity||JSON.stringify(a.style)!==JSON.stringify(b.style))return false
 if(!!a.cues?.length!==!!b.cues?.length||b.note||b.color||a.group||b.group)return false
 const text=a.text!+b.text!,shape=layoutText({...a,text},s.w,s.h)
 return cells(text)<=(s.w>=s.h?18:13)&&shape.lines.length===1&&shape.w*a.scale<=s.w*.89
}
type Run={track:Track;lines:Clip[];to:number}
function runs(t:Track,lines:Clip[],s:Sequence){
 const out:Run[]=[]
 for(let i=0;i<lines.length;){
   const first=lines[i++]
   if(!plain(first))continue
   let min=first.x,max=first.x
   const group=[first]
   while(i<lines.length){
     const c=lines[i],last=group.at(-1)!
     if(!plain(c)||c.start<end(last)||c.start-end(last)>s.fps||c.y!==first.y||c.scale!==first.scale||
        Math.max(max,c.x)-Math.min(min,c.x)>.03||JSON.stringify(c.style)!==JSON.stringify(first.style))break
     group.push(c);min=Math.min(min,c.x);max=Math.max(max,c.x);i++
   }
   if(group.length<3||max-min<.005)continue
   const to=min>.55?max:max<.45?min:group.map(c=>c.x).sort((a,b)=>a-b)[Math.floor(group.length/2)]
   out.push({track:t,lines:group,to})
 }
 return out
}
const captions=(s:Sequence)=>s.tracks.filter(t=>t.type==='text'&&!t.hidden&&!t.matte&&!s.tracks.some(x=>x.matte?.source===t.id))
const live=(c:Clip)=>!!c.caption&&!!c.text?.trim()&&!c.hidden&&c.opacity>0
export function readingIssues(s:Sequence,lo:number,hi:number):QC[]{
 const issues:QC[]=[]
 for(const t of captions(s)){
  const rows=sorted(t.clips.filter(live))
  for(let i=0;i<rows.length;i++){
    const c=rows[i],b=rows[i+1]
    if(c.start>=hi||end(c)<=lo)continue
    const seconds=c.len/s.fps
    const width=cells(c.text!.replace(/[\p{P}\s]/gu,''))
    if(width>=7&&width/seconds>8.5)issues.push({kind:'warn',name:'字幕阅读偏快',clip:c.id,f:Math.max(lo,c.start),end:Math.min(hi,end(c)),detail:'这一条约 '+Math.round(width/seconds)+' 个全角字/秒。核对气口，优先重分句，保留原话。'})
    if(!b||!plain(c)||!plain(b)||b.start>=hi)continue
    const gap=b.start-end(c)
    if(gap>0&&gap<=gapLimit(s))issues.push({kind:'warn',name:'字幕瞬间消失',clip:c.id,f:end(c),end:b.start,fix:'bridgeCue',detail:'两条间空 '+gap+' 帧。连续对白可延续到下一条，转场或换人时保留停顿。'})
    if(canJoin(s,c,b))issues.push({kind:'warn',name:'半句单独出现',clip:c.id,f:Math.max(c.start,lo),end:Math.min(end(b),hi),fix:'joinCue',detail:'「'+c.text+'」「'+b.text+'」语义相连，核对说话人和原声后可合为一句。'})
  }
  for(const run of runs(t,rows,s)){
    const a=run.lines[0],b=run.lines.at(-1)!
    if(a.start>=hi||end(b)<=lo)continue
    issues.push({kind:'warn',name:'连续字幕左右微移',clip:a.id,f:Math.max(a.start,lo),end:Math.min(end(b),hi),fix:'steadyCue',
      detail:run.lines.length+' 条字幕横向位置有小幅变化。试用固定位置，复核原片题字与手势。'})
  }
 }
 return issues
}
export type ReadingScope=CaptionScope&{keepBreaks?:boolean;keepPosition?:boolean}
function hasPoint(sorted:number[],a:number,b:number){
 let lo=0,hi=sorted.length
 while(lo<hi){const at=(lo+hi)>>>1;if(sorted[at]<a)lo=at+1;else hi=at}
 return lo<sorted.length&&sorted[lo]<b
}
/** Mutates only unlocked captions in a candidate copy. Word highlight offsets
 * are shifted by real frame and UTF-16 offsets, never evenly redistributed. */
export function refineReading(s:Sequence,issues:QC[],scope:ReadingScope={}){
 const changed=new Set<string>(),marks=s.marks.map(m=>m.frame).sort((a,b)=>a-b)
 const joins=new Set<string>(),fill=new Set<string>(),stable=new Set<string>()
 for(const q of issues)if(q.clip){
  if(q.fix==='joinCue')joins.add(q.clip)
  if(q.fix==='bridgeCue')fill.add(q.clip)
  if(q.fix==='steadyCue')stable.add(q.clip)
 }
 if(!joins.size&&!fill.size&&!stable.size)return 0
 const [lo,hi]=scope.range||[0,Infinity]
 const can=(c:Clip)=>plain(c)&&!c.locked&&!c.group&&!!c.style&&(!scope.ids||scope.ids.has(c.id))&&c.start>=lo&&end(c)<=hi&&!hasPoint(marks,c.start,end(c))
 const edges=s.tracks.flatMap(t=>{
   if(t.type==='video'&&!t.hidden)return t.clips.filter(c=>!c.hidden&&!c.adjustment).flatMap(c=>[c.start,end(c)])
   if(t.type==='audio'&&!t.muted&&t.db> -60&&['voice','source'].includes(mixOf(t).role))return t.clips.filter(c=>!c.muted&&c.db> -60).flatMap(c=>[c.start,end(c)])
   return []
 }).sort((a,b)=>a-b)
 const last=Math.max(1,Math.round(s.fps*.08))
 for(const t of captions(s)){
   if(t.locked)continue
   const rows=sorted(t.clips.filter(live)),removed=new Set<string>()
   if(!scope.keepPosition)for(const g of runs(t,rows,s)){
     if(!stable.has(g.lines[0].id)||g.lines.some(c=>!can(c))||hasPoint(marks,g.lines[0].start,end(g.lines.at(-1)!)))continue
     for(const c of g.lines)if(c.x!==g.to){c.x=g.to;changed.add(c.id)}
   }
   if(scope.keepTime)continue
   for(let i=0;i<rows.length-1;i++){
     const c=rows[i],b=rows[i+1]
     if(removed.has(c.id)||!can(c)||!can(b)||!joins.has(c.id)&&!fill.has(c.id))continue
     if(i>0&&end(rows[i-1])>c.start||rows[i+2]&&rows[i+2].start<end(b))continue
     if(hasPoint(marks,c.start,end(b))||hasPoint(edges,end(c)-last,b.start+last+1))continue
     if(!scope.keepBreaks&&joins.has(c.id)&&canJoin(s,c,b)){
       const shift=c.text!.length,at=b.start-c.start
       const next={...c,text:c.text!+b.text!,len:end(b)-c.start}
       if(b.cues?.length)next.cues=[...(c.cues||[]),...b.cues.map(q=>({from:q.from+shift,to:q.to+shift,at:q.at+at,end:q.end+at}))]
       if(!validType(next))continue
       Object.assign(c,next);removed.add(b.id);changed.add(c.id)
     }else if(fill.has(c.id)&&b.start>end(c)&&b.start-end(c)<=gapLimit(s)&&!speaker.test(b.text!)){
       c.len=b.start-c.start;changed.add(c.id)
     }
   }
   if(removed.size)t.clips=t.clips.filter(c=>!removed.has(c.id))
 }
 return changed.size
}
