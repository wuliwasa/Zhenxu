import {active,uid,assert,lengthOf,seqClone,audition,end,tc,type Sequence,type Clip,type Project} from '../core/model'
import {apply,validate,spliceAll,sliceClip} from '../core/edit'
import {impactHint,timedImpact} from './impact-command'
import {type Range,mergeCuts} from '../core/paper'
import {numeric,instructions,parseGoal,type Goal} from './intents'
import {detectBus,assignBus} from './sound'
export type Result={s:Sequence;picked:Set<string>;notes:string[]}
export type Target=
 |{type:'clips';indices:number[];name:string}
 |{type:'range';bounds:Range;name:string}
 |{type:'point';f:number;name:string}
 |{type:'sound';label:string;name:string}
 |{type:'selected'|'all'|'implicit';name:string}
type Action={target:Target;prompt:string}

const ordinal=/(?:倒数第|最后|第)\s*(\d+)\s*(?:个)?(?:镜头|片段|镜|段)(?!时间|字幕|音轨|声|音频|配乐|对白|语音|话|原话)/g
const span=/(?:从|在)?(?:第)?(\d+)(?:个)?(?:镜头|片段|镜|段)?到(?:第)?(\d+)(?:个)?(?:镜头|片段|镜|段)/
const time=String.raw`(?:\d{1,3}:)?\d{1,2}:\d{2}(?:[:.]\d{1,3})?|\d+(?:\.\d+)?(?:秒钟?|帧|s\b)`
const duration=new RegExp(`(?:从|在)?(?:第)?(${time}|\\d+(?:\\.\\d+)?)(?:到|至|~|—|-)(?:第)?(${time})`,'i')
const moment=new RegExp(`(?:在|到|于|第)(?:第)?(${time})(?:处|时|上)?`,'i')
const marks=/^(?:[，。；,\s]|然后|最后再|接着|之后|再|并且|同时|请|帮我|替我|给|我要|麻烦|把|将|让|给我|请帮我|对|的|在|只|仅)+/
function asFrame(t:string,fps:number){
 if(!t.includes(':')){
    const amount=parseFloat(t)
    return Math.round(t.includes('帧')?amount:amount*fps)
 }
 const fields=t.split(':')
 const fraction=fields.length===4?Number(fields.pop()):0
 const seconds=fields.reduce((n,v)=>n*60+Number(v),0)
 assert(fraction<Math.ceil(fps)&&fields.slice(1).every(v=>Number(v)<60),'时间码秒、分或帧超出范围')
 return Math.round(fps*seconds)+fraction
}
function normalize(text:string){
 return numeric(text).replace(/(?:([零〇一二两三四五六七八九十百]+)(?=至|到|、|和|~|-|—))/g,v=>numeric(v+'秒').slice(0,-1))
}
function ordinals(value:string){
 const text=value.replace(/首(?:个)?镜(?:头)?/,'第1镜').replace(/(?:最后一个|末尾的?)(?:镜头|片段)/,'倒数第1镜')
 const range=text.replace(/至|~|-|—/g,'到').match(span)
 if(range&&/第/.test(range[0])){
   const l=+range[1],h=+range[2]
   assert(l>0&&h>=l&&h-l<500,'请核对镜头编号区间')
   return {indices:Array.from({length:h-l+1},(_,i)=>i+l),clean:text.slice(0,range.index)+text.slice(range.index!+range[0].length)}
 }
 const list=/第(\d+(?:(?:、|和|与|及)(?:第)?\d+)+)(?:个)?(?:镜头|片段|段|镜)/.exec(text)
 if(list)return {indices:list[1].match(/\d+/g)!.map(Number),clean:text.replace(list[0],'')}
 const ord=[...text.matchAll(ordinal)]
 if(!ord.length)return
 const indices=ord.map(m=>(/倒数|最后/.test(m[0])?-1:1)*Number(m[1]))
 return {indices,clean:text.replace(ordinal,'').replace(/^(和|与|及|、)+/,'')}
}
export function identify(value:string,fps:number,art=false):Action|undefined{
 const raw=value.trim()
 const text=raw.replace(/\s+(?![a-zA-Z])/g,'').replace(/(\d)\s+(?=[a-zA-Z])/g,'$1')
 const positive=instructions(text)
 if(!positive.trim())return
 const role=detectBus(text)
 if(role)return {target:{type:'sound',label:role,name:role},prompt:text}
 const word=ordinals(text)
 if(word){
   const indices=Array.from(new Set(word.indices))
   assert(indices.every(k=>k!==0),'镜头从第 1 个开始编号')
   const name=indices.map(k=>(k<0?'倒数':'')+'第'+Math.abs(k)+'镜').join('、')
   return {target:{type:'clips',indices,name},prompt:word.clean.replace(marks,'')}
 }
 const bounds=duration.exec(text)
 if(bounds){
   const lo=asFrame(bounds[2].includes('帧')&&/^\d+$/.test(bounds[1])?bounds[1]+'帧':bounds[1],fps)
   const hi=asFrame(bounds[2],fps)
   assert(lo<hi,'剪辑区间的出点要晚于入点')
   return {target:{type:'range',bounds:{start:lo,end:hi},name:tc(lo,fps)+' – '+tc(hi,fps)},prompt:text.replace(bounds[0],'').replace(marks,'')}
 }
 const burst=!art&&impactHint(positive)
 const mark=moment.exec(text)||(burst?new RegExp('^('+time+')(?:处|时)?(?=请|添加|加|叠|放|来|插入)','i').exec(text):null)
 if(mark&&(art||burst||/切一刀|分割|切开|停帧|定格|静帧|加标记|打标|文字|标题|片名|加一行字/.test(positive))&&!/持续|时长|开头|片尾|片头|结尾|最后/.test(text.slice(0,mark.index))){
   const f=asFrame(mark[1],fps)
   return {target:{type:'point',f,name:tc(f,fps)},prompt:text.replace(mark[0],'').replace(marks,'').replace(/切开/,'切一刀')}
 }
 if(/^(?:把|将|对|给|为|请)?(?:全片|全部镜头|所有镜头|整条时间线|所有画面|全部画面)/.test(positive))return {target:{type:'all',name:'所有主画面'},prompt:text}
 if(/^(?:把|将|对|给|为|请)?选中/.test(positive))return {target:{type:'selected',name:'所选片段'},prompt:text}
}
export function steps(prompt:string,fps:number,frame=0){
 const quotes:string[]=[]
 const body=normalize(prompt.replace(/[“「『"‘']([^”」』"’'\n]*)[”」』"’']/g,q=>'〔'+(quotes.push(q)-1)+'〕'))
 const unpack=(v:string)=>v.replace(/〔(\d+)〕/g,(_,i)=>quotes[Number(i)]??'')
 const parts=body.split(/[，；。！\n,;!]+|(?:然后|接着|再把|再将|同时)(?=.{0,5}(?:第|配乐|人声|音效|音乐|选中|全片|在))/)
 const list:Action[]=[]
 for(let i=0;i<parts.length;i++){
   let v=parts[i]
   if(!v.trim())continue
   if(moment.test(v.replace(/\s/g,''))&&parts[i+1]&&impactHint(instructions(parts[i+1]))&&!v.replace(/\s/g,'').replace(moment,'').replace(marks,''))v+=parts[++i]
   if(impactHint(instructions(v)))v=v
     .replace(/(?:在|从)?(?:当前)?(?:播放头|当前位置|当前帧)(?:位置|处)?/,'在第'+frame+'帧')
     .replace(/(\d+)\s*分(?:钟)?\s*(\d+(?:\.\d+)?)\s*秒/g,(_,m,sec)=>(+m*60+Number(sec))+'秒')
   const action=identify(v,fps)
   if(action)list.push(action)
   else if(list.length)list.at(-1)!.prompt+='，'+v
   else if(!/^(请|帮我|麻烦|请帮我|在当前时间线上|以下修改|修改如下|按以下要求修改|请修改|修改|在副本上修改|保持原声|原声不动|别动原声|原声不变|不要动音轨)[:：]?$/.test(v.trim()))list.push({target:{type:'implicit',name:'当前位置'},prompt:v})
 }
 if(!list.some(x=>['sound','point','range','clips'].includes(x.target.type))&&list.length<=1)return []
 if(!list.some(x=>x.target.type!=='implicit'))return []
 assert(list.length<=48,'单次剪辑要求最多包含 48 组不同目标')
 return list.map(x=>({...x,prompt:unpack(x.prompt)}))
}
export function divided(c:Clip,bounds:Range,fps:number){
 const parts:Clip[]=[]
 const cuts=[c.start,...[bounds.start,bounds.end].filter(n=>c.start<n&&n<end(c)),end(c)]
 if(cuts.length===2)return [c]
 for(let i=1;i<cuts.length;i++){
   const lo=cuts[i-1],hi=cuts[i]
   const piece=sliceClip(c,lo,hi,fps,i===1?c.id:uid())
   if(i>1){piece.fadeIn=0;delete piece.audioIn}
   if(i<cuts.length-1){piece.fadeOut=0;delete piece.audioOut}
   parts.push(piece)
 }
 return parts
}
import {opticHint} from './optic-command'
export type RunEdit=(goal:Goal,s:Sequence,chosen:Clip[])=>Promise<Result>
const protectedOnly=/^(?:不动|不要动|保持不变|保持原样|原样保留|别动|保留|不改|不要改|原样|不处理|无需调整|不要修改|锁定不动|留着|不需要动)(?:了)?[，\s]*$/
export function isRangeErase(text:string){
 const clean=instructions(text).replaceAll(/\s/g,'').replace(/^(?:把|将|请|对|从|片段|画面|时间线|区间|这段|这一段|视频|内容|这部分|的)+/,'')
 return /^(?:删除|删掉|去掉|移除|剪掉|剪去|删去|波纹删除)(?:这段|这一段|所有|全部|区间|整段|时间|的|内容|画面和声音|视频和声音|片段|空白)*(?:[，,](?:并|再|然后)?(?:导出成片|导出|出片|交片|整体前移|合拢|消除空隙|其余不动))*$/.test(clean)
}
export async function applySteps(p:Project,g:Goal,run:RunEdit):Promise<Result|undefined>{
 const orig=active(p)
 const actions=steps(g.prompt,orig.fps,g.frame)
 if(!actions.length)return
 let s=seqClone(orig,'修订 '+(p.revision+1))
 const main=s.tracks.slice().reverse().find(t=>t.type==='video'&&!t.hidden&&t.clips.some(c=>!c.adjustment&&!c.repair&&!c.hidden))
 const shots=main?.clips.filter(c=>!c.hidden&&!c.adjustment&&!c.repair)||[]
 const groups=shots.map(c=>new Set([c.id]))
 const initial=new Set(g.selected)
 const sel=new Set(s.tracks.flatMap((t,i)=>t.clips.filter((c,j)=>initial.has(orig.tracks[i].clips[j].id)).map(c=>c.id)))
 const before=lengthOf(orig),notes:string[]=[],picked=new Set<string>(),cuts:Range[]=[]
 const timed=actions.some(x=>x.target.type==='range'||x.target.type==='point')
 let changed=0
 for(const [i,item] of actions.entries()){
   const {prompt,target}=item
   try{
     const pos=instructions(prompt)
     if(protectedOnly.test(prompt)||!pos.trim().replace(/[，。,.]/g,'')){
        if(!prompt.trim())throw Error('请说明需要怎样修改')
        notes.push('保留 '+target.name+' 的原设置。');continue
     }
     if(target.type==='sound'){
        if(g.protect&&/原声/.test(target.name))throw Error('本次要求保留原声，与修改原声音轨冲突。')
        assignBus(p,s,target.label,prompt,notes);changed++;continue
     }
     // Handle timed effects before the normal range path can split the source video.
     if(target.type==='point'||target.type==='range'){
        const start=target.type==='point'?target.f:target.bounds.start
        const stop=target.type==='range'?target.bounds.end:undefined
        if(stop!==undefined)assert(stop<=before,'指定区间超出原时间线')
        const fx=timedImpact(s,pos,start,stop)
        if(fx){
           const result=apply(audition(p,s),[fx.op],'剪辑助手','定时特效',false,true)
           s=active(result.p)
           result.ids.forEach(id=>picked.add(id))
           changed++
           notes.push((i+1)+' · '+tc(start,s.fps)+' · '+fx.label+'，独立特效层 '+fx.op.len+' 帧，保留原画面及音轨。')
           continue
        }
     }
     const base=s.tracks.find(t=>t.id===main?.id),available=s.tracks.filter(t=>!t.locked).flatMap(t=>t.clips.filter(c=>!c.locked))
     const idSet=(list:number[])=>new Set(list.flatMap(n=>{
       const idx=n>0?n-1:groups.length+n
       if(!groups[idx]?.size)throw Error('主画面的第 '+n+' 个镜头不存在')
       const ids=[...groups[idx]]
       if(!ids.some(id=>available.some(c=>c.id===id)))throw Error('第 '+n+' 个镜头已经移除或受到锁定保护')
       return ids
     }))
     let chosen:Clip[]=[],frame=g.frame??0
     if(target.type==='clips'||target.type==='all'){
        if(target.type==='clips'){
          const set=idSet(target.indices)
          chosen=available.filter(c=>set.has(c.id))
          frame=chosen[0]?.start??frame
        }else chosen=available.filter(c=>base?.clips.includes(c)&&!c.hidden&&!c.repair&&!c.adjustment)
     }else if(target.type==='range'){
        const b=target.bounds
        assert(b.start>=0&&b.end<=before,'指定区间超出原时间线')
        if(isRangeErase(prompt)){
           assert(!g.protect,'删除区间会移动声音，与要求保留原声冲突')
           cuts.push(b);continue
        }
        if(/删除|去掉|删掉|移除|剪掉|剪去/.test(pos)&&!opticHint(pos)&&!/特效|效果|滤镜|蒙版|调色|原声|模糊|暗角|颗粒|抠像/.test(pos))throw Error('要删除整段请明确写「剪掉第 3 秒到第 5 秒」，画面和声音将同步合拢。')
        if(!base||base.locked)throw Error('主画面为空或已锁定')
        const original=base.clips
        base.clips=[]
        for(const clip of original){
           if(clip.hidden||clip.locked||clip.adjustment||clip.repair||end(clip)<=b.start||clip.start>=b.end){base.clips.push(clip);continue}
           const pieces=divided(clip,b,s.fps)
           const set=groups.find(row=>row.has(clip.id))
           for(const x of pieces){
             set?.add(x.id)
             if(sel.has(clip.id))sel.add(x.id)
             if(x.start>=b.start&&end(x)<=b.end)chosen.push(x)
           }
           base.clips.push(...pieces)
        }
        frame=b.start
     }else if(target.type==='point'){
       frame=target.f
       assert(frame>=0&&frame<before,'定位时间超出原时间线')
       chosen=available.filter(c=>base?.clips.includes(c)&&c.start<=frame&&end(c)>frame&&!c.hidden&&!c.repair)
     }else{
       if(sel.size)chosen=available.filter(c=>sel.has(c.id))
       else if(g.range)chosen=available.filter(c=>c.start<g.range![1]&&end(c)>g.range![0])
       else chosen=available.filter(c=>c.start<=frame&&end(c)>frame&&c.type!=='text').slice(0,1)
     }
     if(!chosen.length&&!/标题|文字|片名|加标记|打标|调整层/.test(pos))throw Error('没有可修改的片段，请核对所在轨道、锁定状态和时间码。')
     const scoped=parseGoal({...g,prompt,mode:'edit',frame,selected:chosen.map(c=>c.id),range:undefined,ratio:undefined},s)
     scoped.protect=scoped.protect||g.protect
     if(timed&&actions.length>1&&/变速|快放|慢放|倍速|加速|减速|倒放|定格/.test(pos))throw Error('时间码与变速同时修改容易错位。请先按原时间码剪辑，再调整速度或定格。')
     const result=await run(scoped,s,chosen)
     s=result.s;changed++
     result.picked.forEach(id=>picked.add(id))
     notes.push(`${i+1} · ${target.name} · ${prompt.slice(0,120)}`,...result.notes.filter(n=>!n.startsWith('已在副本中应用')))
   }catch(e){throw Error(`第 ${i+1} 组「${target.name}」${(e as Error).message}。未提交本次修改。`)}
 }
 if(cuts.length){
   const merged=mergeCuts(cuts)
   spliceAll(s,merged)
   for(const r of merged)notes.push('按原片时间码同步移除未锁定轨道 '+tc(r.start,s.fps)+' – '+tc(r.end,s.fps)+'。')
   changed+=cuts.length
 }
 assert(changed>0,'没有需要调整的片段。')
 validate(audition(p,s))
 notes.push(`按原时间线编号处理 ${changed} 组修改，保留修订前版本。`)
 return {s,picked,notes}
}
