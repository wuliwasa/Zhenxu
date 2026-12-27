import {type Clip,type JobSpec,type Sequence,type QC,assert,clamp,end,makeClip,track,lengthOf,tc} from '../core/model'
import {evenCues} from '../core/typography'
import {type LookName,letterLooks,letterNames,presetInk} from '../core/letter-presets'
import {type Kinetic,type KineticLayer,validKinetic,usesKinetic} from '../core/kinetic'
import {matchFont} from '../core/fonts'
import {type Goal,instructions,cleanPrompt} from './intents'
import {fixedText,reviewRounds} from './review-guard'
import {processTask} from '../desktop/tracking'
import type {Job} from '../desktop/jobs'
import type {LetterInspection} from '../desktop/ink-worker'

import {explicit,titleMatch} from './letter-hint'
const byName=letterNames.slice().sort((a,b)=>letterLooks[b].name.length-letterLooks[a].name.length)
const assembly=/剪成|剪一|整理成|混剪|剪出|剪辑成|新剪|集锦|长片切片|分成\d+条|根据剧本|按剧本|套用模板|旁白配画|配音配图|配画面|口播精剪|剪掉停顿|去停顿|按节奏剪|按顺序剪/
const negative=/仅(?:需|做)?检查|只(?:需|做)?(?:审片|检查)|只标记|仅审片|不修改|不改动|仅做审片/
const colors:Record<string,string>={金:'#ffcf63',绿:'#67ef9e',青:'#63ece6',红:'#ff5365',橙:'#ffa13b',蓝:'#61c4ff',紫:'#bf8eff',白:'#ffffff',黄:'#ffeb61',黑:'#101017',粉:'#ffafd6'}
function color(raw:string,key:string){
 const token=new RegExp('(?:'+key+')(?:改为|设为|改成|调到|换成|用|变成|为|是|:|\\\\s)*(#[a-fA-F0-9]{6}|[金绿青红橙蓝紫白黄黑粉])').exec(raw)?.[1]
 return token&&(colors[token]||token)
}
export function letterRequest(raw:string){
 const text=instructions(raw)
 if(negative.test(cleanPrompt(raw))||/三维(?:场景|标题|文字|片名)|立体字|三维合成|沿路径|路径文字/.test(text))return
 const has=explicit.test(text)
 const styles=byName.filter(k=>text.includes(letterLooks[k].name))
 const id=styles[0]
 if(!has){
   if(!id||!/文字|片名|标题|字幕|逐字|逐词|动画层|动效|片头字|加一行字/.test(text))return
   if((id==='breath'||id==='taxi'||id==='fall'||id==='card'||id==='expand')&&!new RegExp('(?:片名|字幕|标题|文字|动效|逐字)[^,;。]{0,10}'+letterLooks[id].name+'(?!转场|推近|镜头|光效|灯|效果器)|'+letterLooks[id].name+'(?:字效|动效|标题|字幕|文字)').test(text))return
   if(id==='yellow'||id==='type'&&!/标题|文字|字效/.test(text))return
 }
 const phrase=titleMatch.exec(raw)?.[1]?.trim()
 const replace=!!phrase&&/(?:把|让|将|给)(?:现有|当前|选中|所选)?(?:的)?(?:标题|片名|文字)\s*「」|(?:修改|调整)(?:片名|标题)\s*「」/.test(text)&&!/(?:添加|新增|加上?|加个|做一个|写上|新建)(?:一个|一条)?(?:动效|动态)?(?:标题|片名|文字)/.test(text)
 const caption=!phrase&&(/字幕/.test(text)&&!/标题|片名/.test(text)||!!id&&letterLooks[id].group==='字幕'&&!/标题|片名|文字/.test(text))
 const op=/(清除|移除|去掉|删掉|删除|取消|清空|撤下)[^,。;]{0,16}(动效|动画|特效)/.test(text)?'remove':
    /(?:暂停|停用|关闭|旁路|禁用)[^,。;]{0,16}(动效|动画|特效)/.test(text)?'off':
    /(?:恢复|启用|打开)[^,。;]{0,16}(动效|动画|特效)/.test(text)&&!id?'on':'set'
 const fresh=caption&&/(?:重新|从原声|从头)(?:识别|转写|生成)|重新做字幕|识别(?:对白|语音)?字幕/.test(text)
 const name=op==='remove'?'移除逐字动效':op==='off'?'停用逐字动效':op==='on'?'恢复逐字动效':id?letterLooks[id].name:'逐字动效'
 return {text,id:id as LookName|undefined,phrase,caption,replace,op,name,fresh}
}
export type LetterTask=NonNullable<ReturnType<typeof letterRequest>>
export function directLetters(raw:string,mode:JobSpec['mode']){
 const action=letterRequest(raw)
 if(!action||mode!=='auto'&&mode!=='edit'||mode==='auto'&&assembly.test(action.text))return
 if(action.caption&&mode==='auto'&&action.op==='set'&&(action.fresh||/(?:添加|生成|加上|做|转写)(?:一轨|一条|中文|双语|自动|对白|语音|动态|跟读)?字幕|翻译|双语/.test(action.text)))return 'subtitles'
 return 'edit'
}
function frames(text:string,key:RegExp,fps:number){
 const where=key.exec(text)
 const hit=where&&/^(?:帧数|持续|为|用|约|到|调整为|改为|设为|改成|时长|时间|从|:|\s)*(-?[\d.]+)\s*(帧|秒|s\b)?/i.exec(text.slice(where.index+where[0].length))
 return hit&&Number.isFinite(+hit[1])?Math.round(+hit[1]*(hit[2]&&hit[2]!=='帧'?fps:1)):undefined
}
function animate(k:Kinetic,text:string,fps:number){
 const idx=Number(text.match(/(?:第\s*(\d+)\s*层(?:动画)?|动画层\s*(\d+))/)?.slice(1).find(Boolean)||1)-1
 const a=k.stack[idx]
 if(!a){assert(!idx,'文字中没有第 '+(idx+1)+' 层动画。');return}
 if(/逐行/.test(text))a.unit='line'
 else if(/逐词/.test(text))a.unit='word'
 else if(/逐字(?!动效|动画|特效)|按字/.test(text))a.unit='letter'
 else if(/整体(?:动画|移动|进入|入场|显示)/.test(text))a.unit='all'
 if(/从中间|从中心|由中间|由中心|中心向外/.test(text))a.order='middle'
 else if(/从两边|从两侧|两侧向内/.test(text))a.order='edges'
 else if(/逆序|倒序|从右(?:向|到)左/.test(text))a.order='reverse'
 else if(/乱序|随机顺序/.test(text))a.order='shuffle'
 else if(/正序|顺序出现/.test(text))a.order='forward'
 const ramp:[RegExp,KineticLayer['ramp']][]=[[/弹簧/,'spring'],[/回弹/,'back'],[/缓入缓出/,'soft'],[/匀速|线性/,'linear'],[/减速/,'easeOut'],[/逐字跳切/,'hold']]
 const ease=ramp.find(([re])=>re.test(text))
 if(ease)a.ramp=ease[1]
 const delay=frames(text,/首尾错开|首尾间隔|错开时间|依次错开|总错开|错开/,fps)
 const length=frames(text,/单字|每字|单词时长|每词时长|每行时长|动画周期|循环周期|单层时长/,fps)
 const start=frames(text,/动画延迟|入场延迟|动效延迟|层延迟/,fps)
 if(delay!=null)a.delay=delay
 if(length!=null)a.length=length
 if(start!=null)a.start=start
 const keys=Array.from(text.matchAll(/(?:第|在|从)?\s*(\d+)\s*帧(?:动画)?\s*权重\s*(?:为|到|设为|:)?\s*(-?\d+(?:\.\d+)?)%?/g))
 if(keys.length){
    a.driver='manual'
    a.times=Array.from(new Map([...(a.times||[]),...keys.map(x=>({at:+x[1],value:+x[2],ease:a.ramp}))].map(k=>[k.at,k])).values()).sort((a,b)=>a.at-b.at)
 }
 const active=color(text,'强调色|高亮色|跟读色')
 if(active){a.color=active;a.mix=100}
 const top=color(text,'起点色|渐变上色|渐变起点'),bottom=color(text,'终点色|渐变下色|渐变终点')
 if(top||bottom){k.top=top||k.top;k.bottom=bottom||k.bottom;if(k.paint==='flat'||k.paint==='outline')k.paint='gradient'}
 const rim=color(text,'光晕色|发光色')
 if(rim)k.rim=rim
 const number=(re:RegExp)=>{const m=re.exec(text);return m?Number(m[1]):undefined}
 const glow=number(/(?:光晕|发光)(?:强度|设为|改为|为|\s)*(\d+)\s*%/),depth=number(/(?:厚度|挤出)(?:设为|改为|为|\s)*(\d+)\s*%/)
 if(glow!=null)k.glow=glow/100
 if(depth!=null)k.depth=depth/100
 const turn=number(/(?:单字|每字|单层|字形|各字|动画层\d*)?(?:旋转|转动)(?:设为|改为|为|\s)*(-?[\d.]+)\s*度/)
 const amp=number(/(?:动效强度|动画强度|影响量)(?:设为|改为|为|\s)*(\d+)\s*%/)
 const factor=number(/(?:单字|各字|字形|动效|逐字)(?:缩放|放大)(?:到|至|设为|改为|为|\s)*(\d+)\s*%/)
 if(turn!=null)a.turn=turn
 if(amp!=null)a.amount=amp
 if(factor!=null)a.sx=a.sy=factor
 const range=/作用范围\s*(\d+)%?\s*(?:到|至|~|-)\s*(\d+)\s*%/.exec(text)
 if(range)a.range=[+range[1],+range[2]]
}

/** A quoted new title is independent of the selected picture or sound.
 * A named existing title, in contrast, must be an exact text match. */
function addTitle(s:Sequence,req:LetterTask,goal:Goal){
 const {text,phrase}=req,fps=s.fps
 const m=/(?:在|从|起点(?:为|是)?|开始于)\s*(?:第)?\s*(\d+(?:\.\d+)?)\s*(秒|帧)|第\s*(\d+(?:\.\d+)?)\s*(秒|帧)(?!\s*权重)/.exec(text)
 const d=frames(text,/(?:片名|标题|文字)时长|显示时长|持续|停留|保留时间|(?<!单字|单词|每字|每词|单层|每行|影片|成片|全片)时长/,fps)
 const len=clamp(d??Math.round(3*fps),1,Math.round(7200*fps))
 const start=m?Math.round(Number(m[1]||m[3])*((m[2]||m[4])==='帧'?1:fps)):/开头|片头|开场/.test(text)?0:/片尾|收尾|结尾/.test(text)?Math.max(0,lengthOf(s)-len):goal.range?.[0]??goal.frame??0
 assert(phrase&&phrase.length<=6000,'标题内容不能为空或超过 6,000 字符。')
 assert(!goal.range||start>=goal.range[0]&&start+len<=goal.range[1],'新标题超出允许的入出点范围，请调整起点或时长。')
 const lane=track('text','动态标题'),c=makeClip(undefined,start,fps,{len,text:phrase})
 if(/左上角|左下角/.test(text))c.x=.25
 if(/右上角|右下角/.test(text))c.x=.75
 if(/靠上|上方|置顶|上角/.test(text))c.y=.16
 if(/靠下|下方|底部|下角/.test(text))c.y=.84
 lane.clips.push(c);s.tracks.unshift(lane)
 return c
}
function candidates(s:Sequence,req:LetterTask,goal:Goal,picked:Set<string>|undefined){
 let src=s.tracks.filter(t=>t.type==='text'&&!t.hidden&&!t.locked).flatMap(t=>t.clips).filter(c=>!c.locked&&!c.hidden&&c.text?.trim())
 const {text,phrase}=req
 if(phrase&&req.op==='set'&&!req.replace){
    if(goal.mode!=='edit'){
       const same=src.find(c=>!c.caption&&c.text===phrase)
       if(same)return [same]
    }
    return [addTitle(s,req,goal)]
 }
 if(goal.mode==='edit'){
   if(picked?.size){
      const selected=s.tracks.flatMap(t=>t.clips).filter(c=>picked.has(c.id))
      const byId=selected.some(x=>x.type==='text')
      src=src.filter(c=>byId?picked.has(c.id):selected.some(x=>x.start<end(c)&&end(x)>c.start))
   }
   const range=goal.range
   if(range)src=src.filter(c=>c.start>=range[0]&&end(c)<=range[1])
 }
 if(req.caption)src=src.filter(c=>c.caption)
 else if(phrase||/标题|片名/.test(text))src=src.filter(c=>!c.caption&&(!phrase||c.text===phrase))
 if(req.op!=='set')src=src.filter(c=>c.kinetic)
 if(goal.mode==='edit'&&!picked?.size&&!goal.range&&!req.caption&&!/全部|所有|全片|整轨|每个|每条|每一|一律|都用|都加/.test(text)){
   if(/选中|所选/.test(text))throw Error('请先选中要处理的文字片段。')
   src.sort((a,b)=>a.start-b.start)
   const index=Number(text.match(/第\s*(\d+)\s*(?:条|个|段)(?:文字|标题|片名)/)?.[1]||0)
   if(index>0)return src.slice(index-1,index)
   if(/最后(?:一|1)?(?:条|个|段)?(?:片名|标题|文字)/.test(text))return src.slice(-1)
   const f=goal.frame||0
   if(src.length>1&&!phrase)return src.filter(c=>c.start<=f&&f<end(c)).slice(0,1)
 }
 return src
}
function snapTiming(k:Kinetic,n:number,adjust:boolean){
 const extent=(label:string)=>Math.max(0,...k.stack.filter(a=>!a.off&&a.driver===label).map(a=>a.length+a.start+(a.unit==='all'?0:a.delay)))
 const t=extent('enter')+extent('leave')
 if(t<n||!adjust)return false
 if(n<3)k.stack=k.stack.filter(a=>a.driver!=='enter'&&a.driver!=='leave')
 else{
   const r=(n-1)/t
   for(const a of k.stack)if(a.driver==='enter'||a.driver==='leave'){
     a.delay=Math.floor(a.delay*r)
     a.length=Math.max(1,Math.floor(a.length*r))
     a.start=Math.floor(a.start*r)
   }
 }
 return true
}
export function applyLetters(s:Sequence,req:LetterTask,goal:Goal,notes:string[],picked?:Set<string>,subtitles?:Clip[]){
 const rows=subtitles||candidates(s,req,goal,picked)
 assert(rows.length,'找不到相符的可编辑文字，请检查所选对象、范围、锁定状态或先生成字幕。')
 const {text,id,op}=req
 const size=Number(text.match(/(?:字号|字高|字体大小)(?:设置|设为|调到|改为|为|:|\s)*(\d+(?:\.\d+)?)/)?.[1])
 const fill=color(text,'文字颜色|字色|字体颜色'),font=matchFont(text)?.family
 let inferred=0,short=0
 const adjust=!!reviewRounds(goal)&&!/(?:严格|固定|保持|保留)(?:动画|动效|入场|单字|参数|时长|时序|原始)/.test(cleanPrompt(goal.prompt))
 for(const c of rows){
   assert(!c.locked&&c.type==='text'&&c.style&&c.text,'不能处理锁定或空白文字。')
   if(op==='remove'){delete c.kinetic;continue}
   if(op!=='set'){
     assert(c.kinetic,'请先添加逐字动效。')
     c.kinetic={...c.kinetic,off:op==='off'}
     continue
   }
   const n=c.typeTime?.duration||c.len
   const k=id?presetInk(id,n,s.fps):c.kinetic?structuredClone(c.kinetic):presetInk(c.caption?'bounce':'glide',n,s.fps)
   k.off=false
   animate(k,text,s.fps)
   assert(validKinetic(k),'动效参数超出范围。请检查时长、厚度、关键帧权重和旋转角度。')
   if(snapTiming(k,n,adjust))short++
   if(id||!c.kinetic)c.reveal=undefined
   c.kinetic=k
   c.style={...c.style}
   if(font)c.style.font=font
   if(size)c.style.size=clamp(size/Math.min(s.w,s.h),.009,.6)
   if(fill)c.style.fill=fill
   const spoken=k.stack.find(a=>a.driver==='spoken'&&!a.off)
   if(spoken){
      if(!c.cues?.length)inferred++
      if(spoken.unit==='letter'&&/逐字(?!动效|动画)|按字/.test(text)){
         if(c.cues?.length)c.cues=c.cues.flatMap(x=>evenCues(c.text!.slice(x.from,x.to),x.end-x.at,true).map(k=>({...k,from:k.from+x.from,to:k.to+x.from,at:k.at+x.at,end:k.end+x.at})))
         else c.cues=evenCues(c.text,n,true)
      }
   }
 }
 notes.push(req.name+' · '+rows.length+' 段可编辑文字'+(short?'，其中 '+short+' 段按片长缩短了出入场时间':'')+'。'+(inferred?inferred+' 条缺少词级时间，跟读按文字估算，可在精修文字中校正。':''))
 if(goal.mode==='edit'&&picked){picked.clear();for(const c of rows)picked.add(c.id)}
 return new Set(rows.map(c=>c.id))
}

export async function reviewLetters(s:Sequence,goal:Goal,job:Job,notes:string[],target:Set<string>|undefined){
 const all=s.tracks.filter(t=>t.type==='text'&&!t.hidden).flatMap(t=>t.clips.filter(c=>usesKinetic(c)&&!c.hidden).map(c=>({c,locked:t.locked||c.locked})))
 if(!all.length)return []
 const text=cleanPrompt(goal.prompt)
 const move=!fixedText(text)&&!/(?:保持|不动|不改|固定|锁定|保留)(?:文字|字幕|原|标题)?位置|不要移动/.test(text)
 const shrink=!fixedText(text)&&!/(?:保持|不动|不改|固定|锁定|保留)(?:文字|字幕|原|标题)?(?:大小|字号)|(?:不要|别|禁止)(?:缩小|改动字号|改字号)/.test(text)
 const issues:QC[]=[]
 for(const mayRepair of [true,false]){
    const allowed=(q:typeof all[number])=>!!(target?.has(q.c.id)&&!q.locked&&reviewRounds(goal))
    const clips=all.filter(v=>allowed(v)===mayRepair).map(v=>v.c)
    if(!clips.length)continue
    const rounds=mayRepair?reviewRounds(goal):0
    await job.checkpoint()
    job.say('逐字动效 · 检查 '+clips.length+' 段文字的笔画边界和显隐')
    const data=await processTask<LetterInspection[]>({mode:'letter-check',input:{clips,w:s.w,h:s.h,rounds,move,shrink}},job.signal)
    const list=new Map(clips.map(c=>[c.id,c]))
    let fixed=0,tested=0
    for(const v of data){
      const c=list.get(v.id)!
      tested+=v.frames
      if(v.rounds&&mayRepair){
         c.x=v.x;c.y=v.y;c.style={...c.style!,size:v.size}
         fixed++
      }
      if(v.loss>0){
         const f=v.first??c.start
         issues.push({clip:c.id,kind:'warn',name:v.dark?'逐字动效 · 未见笔画':'逐字动效 · 笔画触边',f,detail:tc(f,s.fps)+' · '+(v.dark?'取样帧内未测到清晰字形，请复核透明度、动效时间和位置。':'扩展画布上约 '+Math.max(.01,Math.round(v.loss*10000)/100)+'% 的字形采样在画面外，请确认是否有意出画。')})
      }
    }
    const count=data.filter(v=>v.loss>0).length
    notes.push('字形抽查 · '+s.name+' · '+clips.length+' 段共抽查 '+tested+' 个时刻，按输出尺寸排版，单独检查字形。'+(fixed?'已调整并复查 '+fixed+' 段的字号或位置。':'')+(count?count+' 段请复核。':'未见笔画越界。'))
 }
 return issues
}
