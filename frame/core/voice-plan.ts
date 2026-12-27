import {clamp,assert} from './model'
import {type VoiceSet,type VoiceGeometry,type CueReason,type Shot,stepVoice} from './voice-cut'
export type AngleSample={angle:number;trim:number;sound:Uint8Array;lip?:Uint8Array}
export type VoiceInput={geo:VoiceGeometry;cfg:VoiceSet;list:AngleSample[];context?:AngleSample[]}
const dt=stepVoice*2
const unit=(x:number)=>clamp(x,0,1)
const minDB=-100
const power=Float64Array.from({length:256},(_,i)=>10**((i/2.55+minDB)*.1))
type Row={angle:number;level:Float32Array;voice:Float32Array;movement?:Float32Array;peak:number;found:number;trim:number}
function measure(x:AngleSample,n:number):Row{
 const bytes=x.sound,level=new Float32Array(n),voice=new Float32Array(n)
 const size=bytes.length>>1
 const histogram=new Int32Array(256)
 const visual=x.lip,movement=visual&&new Float32Array(n)
 let left=0,right=0,p=0,q=0,found=0,total=0
 for(let i=0;i<n;i++){
   while(right<size&&right<i*2+5){
      p+=power[bytes[right*2]]
      q+=bytes[right*2+1]
      right++
   }
   while(left<right&&left<i*2-3){
      p-=power[bytes[left*2]];q-=bytes[left*2+1];left++
   }
   const count=Math.max(1,right-left)
   const db=clamp(10*Math.log10(Math.max(1e-10,p/count)),minDB,0)
   if(db>-90){histogram[clamp(Math.round((db+100)*2.55),0,255)]++;total++}
   level[i]=db+x.trim
   voice[i]=q/(255*count)
   if(movement&&visual){
      const center=Math.floor((2*i+1)/5)
      let k=0,r=0
      for(let j=Math.max(0,center-1);j<=center+1&&j*2+1<visual.length;j++){
        const factor=j===center?2:1
        r+=factor*visual[j*2]*visual[j*2+1]/65025;k+=factor
      }
      movement[i]=k?r/k:0
      if(visual[2*center+1]>92)found++
   }
 }
 const percentile=(fraction:number)=>{
    let t=0
    for(let i=0;i<256;i++){t+=histogram[i];if(t>=total*fraction)return i/2.55-100}
    return -100
 }
 const peak=percentile(.94),floor=Math.max(-75,Math.min(peak-22,percentile(.12)+4))
 for(let i=0;i<n;i++){
   const strength=unit((level[i]-x.trim-floor)/12)
   voice[i]=strength*unit((voice[i]-.11)/.6)
 }
 return {angle:x.angle,trim:x.trim,level,voice,movement,found:found/n,peak}
}
function sameInput(rows:Row[],n:number){
 if(rows.length<2)return false
 const a=rows[0]
 for(let j=1;j<rows.length;j++){
   const b=rows[j]
   let sum=0,sum2=0,valid=0
   for(let i=0;i<n;i++)if(a.voice[i]>.3||b.voice[i]>.3){
      const d=a.level[i]-b.level[i]
      sum+=d;sum2+=d*d;valid++
   }
   if(valid>=3&&sum2/valid-(sum/valid)**2>1.96)return false
 }
 return true
}
type Votes={strength:Float32Array;angle:Uint8Array;kind:CueReason[];active:number;clear:number;overlap:number;quiet:number;visual:number;same:boolean}
function vote(rows:Row[],n:number,cfg:VoiceSet,independent=false){
 const strength=new Float32Array(n),angle=new Uint8Array(n),kind:CueReason[]=new Array(n).fill('remain')
 const same=!independent&&sameInput(rows,n)
 const speech=new Uint8Array(n),loudest=Math.max(...rows.map(x=>x.peak))
 const adjust=rows.map(r=>Math.min(3,(loudest-r.peak)*.45))
 let active=0,clear=0,overlap=0,quiet=0,visual=0
 for(let i=0;i<n;i++){
    let first=-1,top=-Infinity,second=-Infinity,strong=0,prev=-1,lip=0,alt=0,movement=-1
    for(const [k,v] of rows.entries()){
       const prob=v.voice[i],m=v.movement?.[i]||0
       strong=Math.max(strong,prob)
       const value=v.level[i]+adjust[k]+(prob-.5)*6
       if(prob>.15&&value>top){second=top;prev=first;top=value;first=k}
       else if(prob>.15&&value>second){second=value;prev=k}
       if(m>lip){alt=lip;movement=k;lip=m}else alt=Math.max(alt,m)
    }
    if(strong<.31||first<0)continue
    speech[i]=1;active++
    const diff=top-second
    if(!same&&cfg.mode!=='face'&&diff>=cfg.gate&&rows[first].voice[i]>.27){
       angle[i]=rows[first].angle;kind[i]='mic'
       strength[i]=unit(.46+Math.min(16,diff-cfg.gate)/32)*(.5+.5*rows[first].voice[i])
       clear++
    }else if(movement>=0&&lip>.16&&lip-alt>.095&&cfg.mode!=='mics'&&cfg.mode!=='split'){
       angle[i]=rows[movement].angle;kind[i]='mouth'
       strength[i]=unit(.28+(lip-alt)*1.15);clear++;visual++
    }else if(cfg.wide&&cfg.overlap&&!same&&cfg.mode!=='face'&&prev>=0&&diff<cfg.gate&&rows[first].voice[i]>.57&&rows[prev].voice[i]>.57){
       angle[i]=cfg.wide;kind[i]='both'
       strength[i]=unit(.46+(.5-diff/cfg.gate)*.4);overlap++
    }
 }
 if(cfg.pause&&cfg.wide&&active){
   for(let i=0;i<n;){
     if(speech[i]){i++;continue}
     const start=i
     while(i<n&&!speech[i])i++
     if((i-start)*dt<cfg.pause)continue
     for(let j=start+(start===0?0:Math.round(.24/dt));j<i;j++){
       angle[j]=cfg.wide;kind[j]='rest';strength[j]=.68;quiet++
     }
   }
 }
 if(cfg.wide&&cfg.open)for(let j=0;j<Math.min(n,Math.ceil(cfg.open/dt));j++){
   angle[j]=cfg.wide;kind[j]='opening';strength[j]=3
 }
 return {strength,angle,kind,active,clear,overlap,quiet,visual,same}
}
/** Dynamic programming with a hard minimum shot duration. Extending an
 * existing shot costs nothing. Opening a new one pays a transition penalty
 * and must earn enough evidence across its whole minimum interval. */
function optimize(geo:VoiceGeometry,cfg:VoiceSet,votes:Votes,list:AngleSample[]){
 const {from,to,slots,fps}=geo
 const n=votes.angle.length
 if(!votes.clear&&!votes.overlap&&!cfg.open)return geo.previous.map(k=>({...k,reason:'remain' as const}))
 const cams=slots.map(d=>d.angle)
 const m=Math.min(n,Math.ceil(cfg.min/dt))
 const penalty=clamp(cfg.min*.21,.145,.75)/dt
 const best=new Float64Array(n+1),winner=new Int16Array(n+1)
 const sums=cams.map(()=>new Float64Array(n+1))
 const route=cams.map(()=>new Uint8Array(n+1))
 const score=new Float64Array(cams.length)
 const cursors=new Uint32Array(cams.length)
 score.fill(-Infinity);best.fill(-Infinity);best[0]=0
 let prev=0
 for(let i=1;i<=n;i++){
    const at=from+Math.min(to-from-1,Math.round((i-.5)*dt*fps))
    while(prev<geo.previous.length&&geo.previous[prev].to<=at)prev++
    const old=geo.previous[prev],prior=old&&old.from<=at?old.angle:0
    for(let k=0;k<slots.length;k++){
       const cam=slots[k]
       const spans=cam.spans
       while(cursors[k]<spans.length&&spans[cursors[k]][1]<=at)cursors[k]++
       const playable=spans[cursors[k]]?.[0]<=at
       const active=votes.angle[i-1]===cam.angle
       const gain=playable?(active?votes.strength[i-1]:0)+(prior===cam.angle?.00032:0):-2
       const sum=sums[k]
       sum[i]=sum[i-1]+gain
       if(i<m)continue
       score[k]+=gain
       const reset=best[i-m]+(sum[i]-sum[i-m])-(i>m?penalty:0)
       if(reset>score[k]+1e-8){
          score[k]=reset;route[k][i]=i===m?255:winner[i-m]+1
       }
       if(score[k]>best[i]){best[i]=score[k];winner[i]=k}
    }
 }
 const result:Shot[]=[]
 let i=n,k=winner[i]
 while(i>0){
    const stop=i
    while(i>0&&!route[k][i])i--
    assert(i>=m,'导播路径计算中断。')
    const next=route[k][i]
    i-=m
    let sum=0,chosen=0
    const counts=new Map<CueReason,number>()
    for(let j=i;j<stop;j++){
       if(votes.angle[j]===cams[k]){
          sum+=Math.min(1,votes.strength[j]);chosen++
          counts.set(votes.kind[j],(counts.get(votes.kind[j])||0)+1)
       }
    }
    const reason=counts.has('opening')?'opening':[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]||'remain'
    const begin=i===0?from:from+Math.round(dt*i*fps)
    const end=stop===n?to:from+Math.round(dt*stop*fps)
    if(end>begin)result.push({angle:cams[k],reason,from:begin,to:end,score:chosen?unit(sum/chosen):0})
    if(next===255)break
    k=next-1
 }
 result.reverse()
 for(let i=1;i<result.length;i++){
    const prev=result[i-1],shot=result[i]
    const min=Math.max(1,Math.floor(cfg.min*fps))
    const left=prev.from+min,right=shot.to-min
    if(left<=right){
       let cut=shot.from
       // If several silent frames tie for the optimum, keep the current
       // camera until the next reliable cue. Clamp any lead to valid time.
       if(shot.reason==='mic'||shot.reason==='mouth'){
          const start=Math.max(0,Math.round((shot.from-from)/fps/dt))
          let j=start
          while(j<n&&!votes.angle[j]&&j<start+Math.ceil(1.8/dt))j++
          if(votes.angle[j]===shot.angle)cut=from+Math.round(dt*j*fps)
       }
       if(prev.reason==='mic'&&shot.reason==='mic'){
          const a=list.find(v=>v.angle===prev.angle),b=list.find(v=>v.angle===shot.angle)
          if(a&&b)cut=micBoundary(a,b,cut,geo,cfg)
       }
       prev.to=shot.from=clamp(cut-(prev.reason==='opening'?0:cfg.lead),left,right)
    }
 }
 return result
}

function micBoundary(a:AngleSample,b:AngleSample,cut:number,geo:VoiceGeometry,cfg:VoiceSet){
 const anchor=(cut-geo.from)/geo.fps/stepVoice
 const lo=Math.max(5,Math.floor(anchor-.88/stepVoice))
 const hi=Math.min(Math.min(a.sound.length,b.sound.length)/2-5,Math.ceil(anchor+.24/stepVoice))
 const support=(i:number)=>{
    const x=a.sound[2*i]/2.55-100+a.trim,y=b.sound[2*i]/2.55-100+b.trim
    return Math.max(x,y)<-58?0:clamp((x-y)/Math.max(6,1.5*cfg.gate),-1,1)
 }
 let best=.56,at=cut
 for(let i=lo;i<=hi;i++){
    let before=0,after=0
    for(let j=0;j<5;j++){before+=support(i-1-j);after-=support(i+j)}
    // A sustained polarity change of the level difference can precede
    // the detector's speech threshold, especially across a breath.
    const score=Math.min(before,after)/5-.14*Math.abs(i-anchor)*stepVoice
    if(score>best){at=geo.from+Math.round(i*stepVoice*geo.fps);best=score}
 }
 return at
}
/** Intersect the plan with actual camera availability, preserving any
 * protected program clips exactly and refusing to invent missing footage. */
function conform(geo:VoiceGeometry,cfg:VoiceSet,draft:Shot[]){
 const cuts:Shot[]=[],{from,to,previous,slots}=geo
 let t=from,di=0,pi=0,bi=0,repaired=0
 const cursors=new Uint32Array(slots.length)
 while(t<to){
    assert(cuts.length<50000,'镜头太多，请增加最短停留或缩小入出点范围。')
    while(draft[di]?.to<=t)di++
    while(previous[pi]?.to<=t)pi++
    while(geo.blocked[bi]?.[1]<=t)bi++
    const guard=geo.blocked[bi]
    if(guard?.[0]===t){
      cuts.push({...previous[pi],reason:'fixed',from:t,to:guard[1]})
      t=guard[1];continue
    }
    const old=previous[pi],next=draft[di],want=next?.from<=t?next:undefined
    const baseline=old?.from<=t?old:undefined
    let end=Math.min(to,guard?.[0]??to,want?.to??next?.from??to)
    const wanted=want?.angle||baseline?.angle||cfg.wide
    const before=cuts.at(-1)
    let best=0,longest=0,pick=0,returnAt=to
    for(const [i,cam] of slots.entries()){
       while(cursors[i]<cam.spans.length&&cam.spans[cursors[i]][1]<=t)cursors[i]++
       const span=cam.spans[cursors[i]]
       if(!span)continue
       if(span[0]>t){if(cam.angle===wanted)returnAt=span[0];continue}
       const score=cam.angle===wanted?9:cam.angle===baseline?.angle?6:cam.angle===cfg.wide?4:before?.angle===cam.angle?3:1
       if(score>best||score===best&&span[1]>longest){
          best=score;longest=span[1];pick=cam.angle
       }
    }
    assert(pick>0,'所有机位在第 '+t+' 帧均无可用画面，请缩小入出点或补齐机位轨道。')
    const backup=pick!==wanted||!want
    if(backup)repaired++
    end=Math.min(end,longest,returnAt)
    assert(end>t,'机位的时间范围不正确。')
    const q:Shot={angle:pick,reason:backup?'backup':want.reason,score:backup?0:want.score,from:t,to:end}
    if(before&&before.angle===pick&&before.reason!=='fixed'&&before.to===t&&before.reason===q.reason&&q.reason!=='remain'&&slots.some((x,i)=>x.angle===pick&&x.spans[cursors[i]]?.[0]<=before.from)){
       before.to=end
    }else cuts.push(q)
    t=end
 }
 return {cuts,repaired}
}
function trace(row:Row,n:number){
 const stride=Math.max(1,Math.ceil(n/28000))
 const out=new Uint8Array(Math.ceil(n/stride)*2)
 for(let i=0;i<n;i++){
    const j=Math.floor(i/stride)*2
    out[j]=Math.max(out[j],Math.round(255*row.voice[i]*unit((row.level[i]+76)/58)))
    out[j+1]=Math.max(out[j+1],Math.round(255*(row.movement?.[i]||0)))
 }
 return {angle:row.angle,peak:Math.round(row.peak*10)*.1,found:Math.round(row.found*100)*.01,trace:out}
}
export function voicePlan({geo,cfg,list,context}:VoiceInput){
 const n=clamp(Math.ceil((geo.to-geo.from)/geo.fps/dt),1,240000)
 assert(list.length>0&&geo.to>geo.from,'缺少有效画面或话筒。')
 const rows=list.map(x=>measure(x,n))
 const original=vote(rows,n,cfg)
 const count=context?.length?Math.floor(context[0].sound.length/4):0
 const more=context&&count&&original.same&&original.active&&cfg.mode!=='face'?vote(context.map(x=>measure(x,count)),count,cfg):undefined
 const independent=!!more&&!more.same&&new Set(more.angle.filter(v=>v>0&&v!==cfg.wide)).size>=2
 const votes=independent?vote(rows,n,cfg,true):original
 const audioReliable=!votes.same&&votes.active>5&&votes.clear>votes.active*.61
 const propose=optimize(geo,cfg,votes,list)
 const {cuts,repaired}=conform(geo,cfg,propose)
 const lanes=rows.map(row=>trace(row,n))
 const notes:string[]=[]
 if(independent)notes.push('本段只有一路明显主导，依据相邻录音中的交替发言确认分录。剪辑仅在选区内。')
 if(votes.same)notes.push('多路录音的电平走势几乎相同，未按固定音量差切机位。')
 if(!votes.active)notes.push('未检测到明确发言，请检查录音、声道分配和片段范围。')
 else if(!votes.clear)notes.push('录音和画面不足以可靠区分发言机位，建议指定分录话筒。')
 else if(votes.clear/votes.active<.45)notes.push('多处发言难以区分，已尽量延续当前镜头，请复核串音和画面。')
 if(votes.visual)notes.push('部分镜头参考了局部口型变化，请复核遮挡、侧脸、画外音与画面错位。')
 if(votes.overlap)notes.push('检测到电平接近的多路发言，已将全景作为候选。请注意串音。')
 if(repaired)notes.push('已对 '+repaired+' 处覆盖不足的画面重排机位。')
 if(geo.blocked.length)notes.push('原节目中有 '+geo.blocked.length+' 段带锁定、声音、转场或其他需要保留的内容。')
 const short=cuts.filter(r=>r.reason!=='fixed'&&r.to-r.from<Math.floor(cfg.min*geo.fps)).length
 if(short)notes.push(short+' 处受机位长度、区间或原剪点限制，短于最短镜头。')
 return {cuts,lanes,notes,repair:repaired,active:Math.round(votes.active*dt*100)/100,evidence:votes.active?Math.round(votes.clear*100/votes.active):0,complete:!!votes.clear,audioReliable,duplicate:votes.same}
}
