import {assert,end} from '../core/model'
import {type RecutRequest,type Target,musicLane} from '../core/recut-scope'
import type {Change} from '../core/recut'
import {usableForAccent} from '../core/accent'

/** Disallow a free-form instruction from falling through to the whole-film
 * director. Only locally understood intents produce changes. */
export function recutIntent(q:RecutRequest,list:Target[]){
 const raw=q.prompt.trim(),variant=q.variant%3
 const quoted=raw.replace(/[“"「『]([^”"」』]*)[”"」』]/g,'□')
 // Keep explicitly protected channels out of positive intent matching.
 const exclude=(name:RegExp)=>quoted.split(/[,，。；;！!\n]/).some(s=>name.test(s))
 const keepFx=exclude(/(?:别|不要|不用|不必|禁止|不)(?:去掉|去除|关掉|关闭|调|动|改|减少|减弱|降低)(?:原有的?|任何)?(?:特效|光效)|(?:特效|光效)(?:保持不变|不动|不改|照旧)/)
 const keepType=exclude(/(?:别|不要|不用|不必|禁止|不)(?:动|改|改动|修改|调整|美化|优化)(?:原有的?)?(?:字幕|文字)|(?:字幕|文字)(?:不动|不改|保持不变|照旧)/)
 const text=quoted.replace(/(?:请|先)?(?:不要|不用|别|不必|不)(?:换|替换|调整|改动|移动)(?:镜头|画面|切点|剪点)/g,'保留画面')
 const replace=raw.match(/[“"「『]([^”"」』]+)[”"」』]\s*(?:改为|改成|换成|替换为|替换成|→|->)\s*[“"「『]([^”"」』]+)[”"」』]/)
 assert(!/删掉|删除|删去|缩短|延长|扩展|移到片|整个工程|整条时间线|全部重剪|全片重剪|导出|上传|联网|变速|倒放|重配音|删减|剪掉|去掉.*(?:对白|原声)|换(?:一首|个)?(?:音乐|配乐)/.test(text),'局部重剪会保留时长、原声和前后内容。请改用换镜头、调节奏、改字幕或压低配乐。')
 const pictures=list.filter(t=>usableForAccent(t.track,t.clip)&&t.a)
 const music=list.filter(t=>musicLane(t.track,t.clip))
 const fx=list.filter(t=>t.clip.adjustment&&!t.clip.bindings?.length&&!t.clip.rig)
 const words=list.filter(t=>t.clip.type==='text'&&t.clip.text?.trim())
 const empty=!raw&&!q.source
 const mutePicture=/(?:不动|不改|别动|不换|保留|不要改|不要动)(?:原有|原)?(?:画面|镜头|节奏)|(?:画面|镜头|节奏)(?:不变|别动|不动|不改)|只(?:降低|减弱|修改|改|调)?(?:字幕|配乐|音乐|特效)/.test(text)
 const calm=/舒缓|缓和|自然|放松|慢一|慢点|克制|平稳|柔和/.test(text)
 const tight=!calm&&/紧凑|紧点|紧一|紧些|有力|紧张|明快|快点|快些|快一|快节奏|节奏更快|更燃|热血|利落|利索|干脆|卡点|拖沓|拖拉|太慢/.test(text)
 const detail=/突出|特写|细节|强调|推近|聚焦|拉近|近景/.test(text)
 const roll=/调整切点|移动切点|改切点|换切点|剪点|切镜时机/.test(text)
 const take=/换(?:个|一个|一下)?(?:镜头|画面)|替换(?:画面|镜头)|补(?:镜头|画面)/.test(text)
 const duck=!/(?:不要|不用|禁止|别|不)(?:压低|降低|改|动|调低|调小|调|压)(?:背景)?(?:音[乐量]|配乐|BGM)|(?:配乐|音乐|BGM)(?:保持不变|不动|不改|照旧)/i.test(text)&&/(?:配乐|音乐|BGM).{0,8}(?:太大|太响|抢|压低|轻|弱|低|小|压下|降)|(?:压|降|调低|调小|减小|减弱|弱化|轻点).{0,6}(?:配乐|音乐|BGM)|对白更清楚|听不清台词/i.test(text)
 const soften=!keepFx&&/(?:少|减|太多|太花|弱|去掉|去除|关|不要|收敛|淡).{0,6}(?:特效|光效)|(?:特效|光效).{0,6}(?:少|弱|淡|去掉|太多|收敛|太重|太强|太花|关闭)/.test(text)
 const readable=!keepType&&/字幕.{0,5}(?:清楚|清晰|醒目|好读|看不清)|(?:优化|看不清|美化).{0,4}字幕/.test(text)
 assert(!keepType||!replace,'要求中同时包含保留字幕和改字，请确认要改的内容。')
 const fix=!!replace||readable
 const named=duck||soften||fix
 const picture=!!q.source||(!mutePicture&&(tight||calm||detail||roll||take||(!named&&(/重剪|再剪|重新剪|剪一版|节奏|不顺|优化画面|剪一下|换个剪法|剪得更好/.test(text)||empty&&pictures.length>0))))
 assert(!q.source||!mutePicture,'已选择替换素材，请去掉“保留画面”的要求，或取消换镜头。')
 assert(!take||q.source,'请点「换镜头」，选一份工程素材，帧序会在里面挑合适的画面。')
 assert(!picture||pictures.length,'所选范围没有可剪的普通画面。可以改选主画面，或选择这段时间内的所有轨道。')
 const defaults=empty&&!picture
 const actions:Change[]=[],labels:string[]=[],notes:string[]=[]
 if(duck||defaults&&music.length){
   assert(music.length,'这里没有可调的配乐。请包含配乐轨道，或选择这段时间内的所有轨道。')
   const db=Number(/(\d+(?:\.\d+)?)\s*dB/i.exec(text)?.[1]||[6,9,4][variant])
   assert(db>0&&db<=24,'压低配乐请使用 0 到 24 dB 之间的值。')
   for(const t of music)actions.push({id:t.clip.id,from:t.lo,to:t.hi,kind:'duck',amount:db})
   labels.push('配乐降低 '+db+' dB')
 }
 if(soften||defaults&&!music.length&&fx.length){
   assert(fx.length,'选区里没有可调的独立特效层。请把特效片段一起框进来。')
   const amount=/(?:去掉|去除|关掉|关闭|不要).{0,4}(?:特效|光效)|(?:特效|光效).{0,4}(?:去掉|关闭|关掉)/.test(text)?1:[.5,.7,.35][variant]
   for(const t of fx)actions.push({id:t.clip.id,from:t.lo,to:t.hi,kind:'soften',amount})
   labels.push('独立特效减弱 '+Math.round(amount*100)+'%')
 }
 if(fix||defaults&&!music.length&&!fx.length&&words.length){
   const complete=words.filter(t=>t.lo===t.clip.start&&t.hi===end(t.clip))
   assert(complete.length,'请包含整条字幕，跨出选区的字幕不会修改。')
   let n=0
   for(const {clip:c,lo:from,hi:to} of complete){
     if(replace){
       if(!c.text!.includes(replace[1])||c.cues?.length)continue
       actions.push({id:c.id,from,to,kind:'caption',before:c.text!,after:c.text!.split(replace[1]).join(replace[2]),...(readable?{readable:true}:{})})
     }else{
       const a=c.style
       if(a&&a.fill==='#ffffff'&&a.bg==='#090b10'&&a.outline==='#090b10'&&a.bold&&a.stroke>=.062&&a.box>=.36)continue
       actions.push({id:c.id,from,to,kind:'readable'})
     }
     n++
   }
   assert(n,replace?'完整字幕里没有匹配的文字，带逐字时间的字幕请在字幕面板修改。':'所选字幕已是高对比样式。')
   labels.push((replace?readable?'修正并增强 ':'修正 ':'提高可读性 · ')+n+' 条字幕')
   if(complete.length<words.length)notes.push('保留 '+(words.length-complete.length)+' 条跨出选区的文字。')
 }
 assert(actions.length||picture,'请试试“节奏更紧凑”“压低配乐”“减少特效”或“把「原字」改成「新字」”。')
 return {picture,pictures,calm,tight,detail,roll,actions,labels,notes}
}
