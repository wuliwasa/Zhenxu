
import {Asset,Word,Transcript,clamp,stepSec} from '../core/model'
import {readJson,ff,atomic,progressArgs,exists} from '../desktop/system'
import {detectScenes,savedScenes} from '../desktop/scenes'
import type {SceneIndex} from '../core/scenes'
import {mediaFile,inputArgs} from '../desktop/media'
export type Shot={a:string;start:number;end:number;point:number;score:number;sig:string;motion:number;line:string}
export type Analysis={shots:Shot[];black:{s:number;e:number}[];frames:number;step:number;precise?:number}
type Feature={score:number;motion:number;sig:string;dark:boolean;scene:boolean}
function features(frame:Buffer,last?:Buffer):Feature{
  const tiles=new Float32Array(24)
  let sum=0,edge=0,change=0,solid=0,total=0
  const diff=new Int32Array(16)
  for(let y=1;y<54;y+=2)for(let x=1;x<96;x+=2){
    const i=y*96+x,v=frame[i],v0=last?.[i]??v
    sum+=v;total++
    if(v<14||v>244)solid++
    change+=Math.abs(v-v0);edge+=Math.abs(v-frame[i-1])+Math.abs(v-frame[i-96])
    tiles[Math.floor(y*4/54)*6+Math.floor(x/16)]+=v
    diff[v>>4]++;diff[v0>>4]--
  }
  const luma=sum/total,motion=change/total/255,hdiff=diff.reduce((m,x)=>m+Math.abs(x),0)/(2*total)
  const scene=(motion>.15&&hdiff>.18)||motion>.315
  const signature=[...tiles].map(x=>clamp(Math.round(x/(total/24)/17),0,15).toString(16)).join('')
  const score=clamp(1-Math.abs(luma-122)/135,0,1)*.3+clamp(edge/(total*27),0,1)*.4+clamp(1-solid/total,0,1)*.19+clamp(motion/.1,0,1)*.11
  return {dark:luma<10||luma>249,score,motion,scene,sig:signature}
}
/** Reuse the scene pass. Never let a candidate extend across a detected
 * hard cut, or select the blended interior of a dissolve as a hero frame. */
export function sceneCandidates(a:Asset,data:SceneIndex):Analysis{
 const rows=data.profile!,step=data.step!,black:{s:number;e:number}[]=[],shots:Shot[]=[]
 const search=(time:number)=>{
    let lo=0,hi=rows.length
    while(lo<hi){const i=(lo+hi)>>>1;if(rows[i][0]<time-.000003)lo=i+1;else hi=i}
    return lo
 }
 for(let i=0;i<rows.length;i++){
   if(!rows[i][4])continue
   const from=rows[i][0]
   while(i+1<rows.length&&rows[i+1][4])i++
   const to=rows[i+1]?.[0]??a.duration
   if(to-from>=Math.min(.3,1.5*step))black.push({s:from,e:to})
 }
 function take(begin:number,finish:number){
    if(finish-begin<.15)return
    const n=Math.ceil((finish-begin)/Math.max(7.25,step*4))
    for(let k=0;k<n;k++){
       const start=begin+(finish-begin)*k/n,end=begin+(finish-begin)*(k+1)/n
       let lo=search(start),hi=search(end)
       if(lo>=hi){lo=Math.max(0,lo-1);hi=lo+1}
       while(lo<hi&&rows[lo][4])lo++
       while(lo<hi&&rows[hi-1][4])hi--
       if(lo===hi)continue
       let best=lo,score=0,motion=0,quality=-1
       const centre=(end+start)*.5
       for(let i=lo;i<hi;i++){
         const [t,w,,speed,dark]=rows[i]
         score+=dark?0:w
         if(i>lo)motion+=speed
         const rank=(dark?-2:w)-Math.abs(t-centre)/(end-start)*.15
         if(rank>quality){quality=rank;best=i}
       }
       const point=clamp(rows[best][0],start,end-.005)
       shots.push({a:a.id,start,end,score:score/(hi-lo),point,sig:rows[best][2],motion:motion/Math.max(1,hi-lo-1),line:''})
    }
 }
 let cursor=0
 const edges=data.rows.filter(x=>x.score>=.53).map(x=>({start:x.from,stop:x.to}))
 for(const x of black){
   // Reconcile sampled black frames with the exact boundary that led into
   // or out of the black interval. Do not eat the first frame after a cut.
   if(!edges.some(y=>Math.abs(y.start-x.s)<step+.0001))edges.push({start:x.s,stop:x.s})
   if(!edges.some(y=>Math.abs(y.stop-x.e)<step+.0001))edges.push({start:x.e,stop:x.e})
 }
 for(const e of edges.sort((x,y)=>x.start-y.start)){
   if(e.start>cursor)take(cursor,e.start)
   cursor=Math.max(cursor,e.stop)
 }
 take(cursor,a.duration)
 if(!shots.length)shots.push({a:a.id,start:0,end:a.duration,point:a.duration*.4,score:0,sig:'empty',motion:0,line:''})
 const selected=shots.length>7500?distinctCandidates(shots,7500):shots
 return {shots:selected,black,frames:data.frames,step,precise:8}
}
export async function analyze(a:Asset,signal:AbortSignal,progress:(v:number)=>void,exact?:boolean):Promise<Analysis>{
  const target=mediaFile(a,'analysis')
  const ready=await readJson<Analysis|null>(target,null)
  if(ready?.shots&&ready.frames&&ready.precise===8)return ready
  if(a.kind==='video'){
    const precise=exact??(a.duration<=240)
    let idx=await savedScenes(a)
    if(!idx&&precise){
      try{
        idx=await detectScenes(a,{signal,check:()=>signal.throwIfAborted(),update:v=>progress(v)})
      }catch(e){if(signal.aborted||exact===true)throw e}
    }
    if(idx?.profile?.length){
      const refined=sceneCandidates(a,idx)
      await atomic(target,JSON.stringify(refined))
      return refined
    }
  }
  if(ready?.shots&&ready.frames)return ready
  if(a.kind!=='video')return {shots:[{a:a.id,start:0,end:a.kind==='image'?5:a.duration,point:0,score:.75,sig:a.hash,motion:0,line:''}],black:[],frames:1,step:1}
  const src=await exists(mediaFile(a,'proxy'))?mediaFile(a,'proxy'):a.path
  const step=Math.max(a.duration>180?.8:.25,a.duration/2200)
  const rows:Feature[]=[],frameSize=96*54
  let hold:Buffer=Buffer.alloc(0),last:Buffer|undefined
  await ff([...(a.duration>900?['-skip_frame','nokey']:[]),...inputArgs(src),'-an','-map','0:V:0','-vf','fps=1/'+step.toFixed(6)+':start_time=0:round=up,scale=96:54:flags=fast_bilinear,format=gray','-progress','pipe:2','-f','rawvideo','-threads','1','pipe:1'],{
    signal,nice:true,errLine:progressArgs(progress,a.duration),chunk:data=>{
      const bytes=hold.length?Buffer.concat([hold,data]):data;let i=0
      while(i+frameSize<=bytes.length){const frame=bytes.subarray(i,i+frameSize);rows.push(features(frame,last));last=frame;i+=frameSize}
      hold=Buffer.from(bytes.subarray(i))
    }
  })
  const cuts=[0],black:{s:number;e:number}[]=[]
  let blackStart=-1
  rows.forEach((row,i)=>{
    if(row.dark&&blackStart<0)blackStart=i
    if(!row.dark&&blackStart>=0){black.push({s:blackStart*step,e:i*step});blackStart=-1}
    if(i&&(row.scene||row.dark!==rows[i-1].dark||step*(i-cuts.at(-1)!)>Math.max(6,4*step))&&step*(i-cuts.at(-1)!)>=.64)cuts.push(i)
  })
  if(blackStart>=0)black.push({s:blackStart*step,e:a.duration})
  cuts.push(rows.length)
  const shots:Shot[]=[]
  for(let i=1;i<cuts.length;i++){
    let start=cuts[i-1],end=cuts[i]
    while(start<end&&rows[start].dark)start++
    while(end>start&&rows[end-1].dark)end--
    if(start>=end)continue
    let best=start,score=0,motion=0
    for(let j=start;j<end;j++){
      motion+=rows[j].motion;score+=rows[j].score
      if(rows[j].score-Math.abs(j-(start+end-1)/2)*.018>rows[best].score-Math.abs(best-(start+end-1)/2)*.018)best=j
    }
    const to=Math.min(a.duration,end*step),from=start*step
    if(to-from>.15)shots.push({a:a.id,start:from,end:to,point:Math.min(to-.01,best*step),score:score/(end-start),motion:motion/(end-start),sig:rows[best].sig,line:''})
  }
  if(!shots.length)shots.push({a:a.id,start:0,end:a.duration,point:a.duration*.4,score:0,sig:'empty',motion:0,line:''})
  const result={shots:shots.slice(0,2400),black,frames:rows.length,step}
  await atomic(target,JSON.stringify(result))
  return result
}
export function withLines(analysis:Analysis,a:Asset,tr?:Transcript){
  return analysis.shots.map(x=>({...x,a:a.id,line:tr?.lines.filter(t=>t.e>x.start&&t.s<x.end).map(t=>t.t).join('').slice(0,130)||''}))
}
export function speechSpans(a:Asset,tr:Transcript,tight=true):Shot[]{
  const spans:Shot[]=[]
  let start=0,stop=0,text=''
  const flush=()=>{
    if(!text.trim())return
    const begin=Math.max(0,start-(tight?.11:.23)),last=Math.min(a.duration,stop+(tight?.14:.3))
    const clean=(x:string)=>x.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
    const sig=clean(text)
    const shot={a:a.id,start:begin,end:last,point:(begin+last)/2,score:.7,sig,motion:0,line:text.trim()}
    const prev=spans.at(-1)
    // Only remove literal repeats in adjacent takes. Similar but different figures or negations are protected.
    if(tight&&prev&&sig.length>=6&&prev.sig===sig&&begin-prev.end<3)spans.pop()
    if(spans.length){const l=spans.at(-1)!;if(begin<l.end&&l.a===a.id)l.end=begin}
    if(last-begin>.08)spans.push(shot)
    text=''
  }
  for(const w of tr.words){
    if(text&&(w.s-stop>(tight?.52:1.25)||w.s-start>9&&/[.!?。？！,，；]\s*$/.test(text)))flush()
    if(!text)start=w.s
    stop=w.e;text+=w.t
  }
  flush();return spans
}
export function distinctCandidates(shots:Shot[],limit:number){
  if(shots.length<=limit)return shots
  const result:Shot[]=[],used=new Set<string>()
  // Balance information across the length of a long recording.
  for(let i=0;i<limit;i++){
    const segment=shots.slice(Math.floor(i*shots.length/limit),Math.floor((i+1)*shots.length/limit))
    const score=(x:Shot)=>x.score+Math.min(.15,x.motion)+Math.min(.16,(x.end-x.start)*.035)-(used.has(x.sig)?.5:0)
    const best=segment.sort((a,b)=>score(b)-score(a))[0];result.push(best);used.add(best.sig)
  }
  return result
}
export function speechWindows(a:Asset,tr:Transcript,target:number){
  const all:Shot[]=[]
  if(!tr.lines.length)return all
  for(let i=0;i<tr.lines.length;i++){
    const first=tr.lines[i];let j=i
    while(j+1<tr.lines.length&&tr.lines[j+1].e-first.s<=target-.25)j++
    const last=tr.lines[j],start=Math.max(0,first.s-.12),end=Math.min(a.duration,last.e+.12)
    const line=tr.lines.slice(i,j+1).map(x=>x.t).join(' ')
    all.push({a:a.id,start,end,line,sig:line.slice(0,36),point:(start+end)/2,score:.5+Math.min(.3,line.length/400)+(/[.?。？！!]$/.test(line)?.15:0),motion:0})
    i=j
  }
  return all
}
