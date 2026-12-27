import {type Sequence,type Clip,type Track,type Asset,end,clamp,lengthOf,frameAt} from '../core/model'
import {defaultPolicy,scenePoints,type SceneIndex,type SceneFeature} from '../core/scenes'
import {usableForAccent} from '../core/accent'
import {instructions,cleanPrompt} from './intents'
export const layerIntent=(prompt:string)=>/(?:分层精剪|叠层精剪|分层剪辑|叠层剪辑|多轨精剪|多轨叠层|分层组片|分层剪一|按动作叠层|动作分层|叠层处理|多层剪辑)/.test(instructions(prompt))
export const onExisting=(prompt:string,has:boolean,mode:string)=>has&&(mode==='auto'||mode==='edit')&&(/在当前时间线上分层精剪|只处理选中画面/.test(instructions(prompt))||!/(?:用|从|把|按)(?:全部|原始|所选|已选|新)?素材(?:库|剪|重新|开始|组片)|剪成|新剪|重新组片|重新剪|按剧本|根据剧本|分层组片/.test(instructions(prompt)))
export const bedSound=(a:Asset)=>a.kind==='audio'&&/(?:BGM|配乐|音乐|音乐床|music|score|soundtrack)/i.test(a.name)
export const foleyFor=(a:Asset)=>a.kind!=='audio'||a.duration>12||bedSound(a)||/人声|台词|旁白|配音|解说|对白|语音/.test(a.name)?undefined:
 /气流|呼啸|穿过|风声|飕|转场|挥|过渡|掠|划过|whoosh|swish|sweep/i.test(a.name)?'air' as const:
 /音效|拟音|冲击|刻度|卡扣|扣动|撞击|咔哒|重击|闷响|碰撞|打击|落地|爆炸|砰|开合|金属|脚步|impact|hit|foley|sfx|click/i.test(a.name)?'hit' as const:undefined

export function layerOptions(raw:string){
 const prompt=instructions(raw),text=cleanPrompt(raw)
 const avoid=(part:string)=>new RegExp('(?:不要|取消|不必|不需(?:要)?|不加|不做|不用|不叠|避免|无需|别|禁止|不变|不动|去除|去掉|关闭|不再|保持|不)(?:再|带|加|改|动|添加|提取|拆分|使用|做|用|分离|任何|叠加|增加|做成|出现|生成|安排|改变|新|的|自动){0,5}(?:'+part+')').test(text)
 const comic=/漫画|漫剧|动画|燃|打斗|冲击|战斗|热血|动作强|节奏强|爆发|速度线/.test(prompt)
 const calm=/克制|轻柔|留白|简洁|安静|写实|对话|清淡|舒缓|轻度|极简/.test(prompt)
 const onlyZoom=/只(?:在.{0,14}标记(?:处)?)?(?:要|做|加)?(?:推近|特写|局部放大)|仅做特写/.test(text)
 const quiet=onlyZoom||avoid('声音|音轨|音频')||/原声不动|声音不变|音轨不动|只(?:要|保留)?原声|只改画面|无声版|纯画面|全片静音|全程静音|静音版/.test(text)
 return {
   comic:comic&&!calm,calm,
   insert:!onlyZoom&&!avoid('插镜|反应镜头|反打|空镜|补镜|补画面|切出|其他素材')&&/反应镜头|反打镜头|空镜|插镜|插入镜头|补镜|补画面|B[ -]?ROLL/i.test(prompt),
   panel:!onlyZoom&&!avoid('分屏|画中画|切屏')&&(/分屏|斜切|漫格/.test(prompt)||comic&&!calm),
   echo:!onlyZoom&&!avoid('留影|残影|拖影|叠影')&&(/留影|残影|拖影|叠影/.test(prompt)||comic&&!calm),
   fx:!onlyZoom&&!avoid('特效|光效|效果|冲击波|震屏')&&!/只做特写|仅做特写|无特效|纯剪辑/.test(text),
   speedLines:/漫画速度线|速度线/.test(prompt)&&!avoid('速度线'),
   shock:/冲击波|气浪/.test(prompt)&&!avoid('冲击波|气浪'),
   separate:!quiet&&!avoid('原声|音画|音轨|声音|音频|音画分离|声画分离')&&!/原声原样|保持原声|不处理原声|不改变原声/.test(text),
   foley:!quiet&&!avoid('拟音|音效|声音|声效')&&!/无音效/.test(text),
   stock:!quiet&&!avoid('合成|生成|自制|内置|拟音|音效|声效')&&!/只用(?:原有|已有|现有|所选|指定)|仅用(?:原有|已有|现有|所选|指定)/.test(text),
   bed:!quiet&&!avoid('配乐|音乐|BGM')&&/配乐|音乐|BGM/i.test(prompt),
   detail:!avoid('放大|推近|特写|缩放|裁切')&&!/原构图不变/.test(text),
   markersOnly:/只(?:在|按|跟)(?:已有|现有|我打的)?标记/.test(prompt),
   dense:/凌厉|密集|紧凑|强烈|卡点|快节奏|高密度/.test(prompt)&&!calm
 }
}
export type LayerOptions=ReturnType<typeof layerOptions>
export type Beat={track:Track;clip:Clip;a:Asset;at:number;lo:number;hi:number;x:number;y:number;weight:number;motion:number;kind:'mark'|'speech'|'attack'|'move'|'detail';why:string;line:string;vote?:'detail'|'action'|'reaction'|'pass'}
export const beatLabels={mark:'工程标记',speech:'对白重音',attack:'瞬态重音',move:'运动变化',detail:'清晰细节'}
export type Scan={index?:SceneIndex;peaks?:number[]}
const visible=(c:Clip)=>!c.hidden&&!c.adjustment&&!!c.asset
export function baseTrack(s:Sequence,selected?:Set<string>){
 const mattes=new Set(s.tracks.flatMap(t=>t.matte?[t.matte.source]:[]))
 const tracks=s.tracks.filter(t=>t.type==='video'&&!t.hidden&&!mattes.has(t.id)&&t.clips.some(c=>visible(c)&&!c.audioOnly&&!c.note?.startsWith('分层精剪 · ')&&(!selected?.size||selected.has(c.id))))
 const weight=(t:Track)=>t.clips.reduce((a,c)=>a+(visible(c)&&(!selected?.size||selected.has(c.id))?c.len:0),0)
 const t=tracks.reverse().map(t=>({t,w:weight(t)})).sort((a,b)=>b.w-a.w)[0]?.t
 return t&&!t.locked&&!t.matte&&t.cam==null?t:undefined
}
function focus(a:SceneFeature,b?:SceneFeature){
 let x=0,y=0,w=0
 const luma=(r:SceneFeature,i:number)=>parseInt(r[2][i],16)/15
 // The cached 6x4 brightness grid gives a coarse action centre even offline.
 for(let i=0;i<24;i++){
   const u=(i%6+.5)/6,v=(Math.floor(i/6)+.5)/4,q=luma(a,i)
   const gradient=(i%6?Math.abs(q-luma(a,i-1)):0)+(i>=6?Math.abs(q-luma(a,i-6)):0)
   const weight=(.01+gradient*.28+(b?Math.abs(q-luma(b,i)):0))*(1-.48*(Math.abs(u-.5)+Math.abs(v-.5)))
   x+=u*weight;y+=v*weight;w+=weight
 }
 return {x:clamp(Math.round(100*x/w)||50,22,78),y:clamp(Math.round(100*y/w)||48,20,73)}
}
export function beats(s:Sequence,t:Track,c:Clip,a:Asset,scan:Scan,opt:LayerOptions,range?:[number,number]):Beat[]{
 if(!usableForAccent(t,c))return []
 const fps=s.fps,lo=Math.max(c.start+c.fadeIn,range?.[0]??0),hi=Math.min(end(c)-c.fadeOut,range?.[1]??Infinity)
 const size=Math.max(6,Math.round(fps*(opt.comic?.38:.52)))
 if(hi-lo<size)return []
 // Treat visible inserts, locked overlays, and overlaps at joins as occupied.
 const blockers=s.tracks.slice(0,s.tracks.indexOf(t)+1).filter(v=>v.type==='video'&&!v.hidden).flatMap(v=>v.clips.filter(k=>k!==c&&!k.hidden&&k.start<hi&&end(k)>lo)).sort((a,b)=>a.start-b.start)
 const cuts=[lo,...(scan.index?scenePoints(scan.index,c,fps,{...defaultPolicy,minimum:.21}).map(x=>x.f).filter(f=>f>lo&&f<hi):[]),hi]
 const windows:{l:number;r:number}[]=[]
 for(let i=1;i<cuts.length;i++){
    let start=cuts[i-1]
    for(const b of blockers){
      if(end(b)<=start||b.start>=cuts[i])continue
      if(b.start-start>=size)windows.push({l:start,r:b.start})
      start=Math.max(start,end(b))
    }
    if(cuts[i]-start>=size)windows.push({l:start,r:cuts[i]})
 }
 const list:Beat[]=[],profile=scan.index?.profile||[],peaks=scan.peaks||[]
 const caps=s.tracks.filter(v=>v.type==='text'&&!v.hidden).flatMap(v=>v.clips.filter(k=>k.caption&&!k.hidden&&k.start<hi&&end(k)>lo))
 const map=(sec:number)=>c.start+Math.round((sec-c.offset)*fps/c.speed)
 const sample=(at:number)=>{
   let l=0,r=profile.length
   const pos=frameAt(c,at,fps)
   while(l<r){const i=(l+r)>>1;if(profile[i][0]<pos)l=i+1;else r=i}
   if(l&&(!profile[l]||pos-profile[l-1][0]<profile[l][0]-pos))l--
   return l
 }
 for(const {l,r} of windows){
   const margin=Math.max(1,Math.min(Math.round(fps*.13),Math.floor((r-l)*.18)))
   const add=(at:number,kind:Beat['kind'],bonus:number,why='')=>{
      if(at<l||at>=r||opt.markersOnly&&kind!=='mark')return
      if(kind!=='mark'&&(at<l+margin||at>=r-margin))return
      const i=sample(at),here=profile[i]
      if(here?.[4]&&kind!=='mark')return
      const prev=profile[i-1],motion=here?.[3]||0
      const accel=Math.abs(motion-(prev?.[3]||0))
      const line=caps.find(k=>k.start<=at&&end(k)>at)?.text||''
      const weight=bonus+(here?.[1]??.37)*.85+Math.min(1,motion*4.8)*.65+Math.min(.48,accel*4.7)
      list.push({at,lo:l,hi:r,track:t,clip:c,a,weight,motion,kind,why:why||beatLabels[kind],line,...(here?focus(here,prev):{x:50,y:46})})
   }
   for(const m of s.marks)if(!m.resolved&&m.kind!=='warn')add(m.frame,'mark',6,m.text.slice(0,46)||'工程标记')
   if(opt.markersOnly)continue
   for(const k of caps)if(k.text&&/[！!？?]|住手|快[跑走]|危险|立刻|小心|不许|救命|放开|开火|等等/.test(k.text))add(k.start+Math.min(Math.round(fps*.12),Math.floor(k.len*.2)),'speech',1.32)
   if(peaks.length&&!c.muted&&!t.muted){
     const step=Math.max(.0125,Math.ceil(a.duration*8000/36000)/8000)
     const b0=Math.max(2,Math.floor(frameAt(c,l,fps)/step)),b1=Math.min(peaks.length-1,Math.ceil(frameAt(c,r,fps)/step))
     for(let i=b0;i<b1;i++){
       const jump=peaks[i]-(peaks[i-1]+peaks[i-2])*.5
       if(peaks[i]>68&&jump>42&&peaks[i]>=peaks[i+1])add(map(i*step),'attack',.45+Math.min(.65,jump/220))
     }
   }
   for(let i=sample(l);i<profile.length;i++){
      const q=profile[i],at=map(q[0]);if(at>=r)break
      if(q[3]>.015&&q[3]>=(profile[i-1]?.[3]||0)&&q[3]>=(profile[i+1]?.[3]||0))add(at,'move',.52)
      else if(q[1]>.2&&q[1]>=(profile[i-1]?.[1]||0)&&q[1]>=(profile[i+1]?.[1]||0))add(at,'detail',.12)
   }
   add(Math.round(l+(r-l)*.52),'detail',.08)
 }
 return list
}
export function selectBeats(s:Sequence,pool:Beat[],opt:LayerOptions,range?:[number,number]){
 const length=((range?.[1]??lengthOf(s))-(range?.[0]??0))/s.fps
 const spacing=s.fps*(opt.calm?3.4:opt.dense?1.1:opt.comic?1.55:2.15)
 const limit=Math.min(56,Math.max(1,Math.round(length/(opt.calm?6:opt.dense?2.15:opt.comic?2.8:3.8)),pool.filter(p=>p.kind==='mark').length))
 const winners:Beat[]=[]
 const groups=new Map<Clip,number>()
 const items=pool.filter(b=>b.vote!=='pass'||b.kind==='mark')
 const distance=new Float64Array(items.length).fill(Infinity)
 while(items.length&&winners.length<limit){
   let top:Beat|undefined,score=-1
   for(let i=0;i<items.length;i++){
      const b=items[i],dist=distance[i]
      if(dist<(b.kind==='mark'?s.fps*.55:spacing))continue
      const bonus=winners.length?Math.min(1.15,dist/(spacing*3)):0
      const value=b.weight+bonus+(b.vote&&b.vote!=='pass'?.58:0)-Math.min(1.35,(groups.get(b.clip)||0)*.7)
      if(value>score){score=value;top=b}
   }
   if(!top)break
   for(let i=0;i<items.length;i++)distance[i]=Math.min(distance[i],Math.abs(items[i].at-top.at))
   winners.push(top);groups.set(top.clip,1+(groups.get(top.clip)||0))
 }
 return winners.sort((a,b)=>a.at-b.at)
}
