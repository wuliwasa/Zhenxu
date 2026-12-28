import {active,end,type Asset,type Project,type Sequence,type Clip} from './model'
import {mixOf,speaking} from './sound'

export type Direction={cut:'refine'|'assemble'|'targeted';music:'auto'|'off'|'required'}
/** Only the user's task is interpreted. Never infer consent or instructions from a script, transcript or filename. */
export function direction(prompt:string,music=true):Direction{
 const text=prompt.normalize('NFKC').toLowerCase().replace(/\s+/g,'')
 const reject=/不(?:要|用|能|许|需|可以)?(?:再|光|只|仅|简单|直接|按顺序|机械|纯)*(?:拼|串|顺拼|顺接|连接)|(?:别|禁止|避免|拒绝)(?:只|再|简单|直接|按顺序|机械)*(?:拼|串|顺拼|顺接|连接)/.test(text)
 const assembly=!reject&&/(?:原样|原封不动|完整|直接|只要|只需|只用|仅需|只|仅|按顺序)(?:把)?(?:将)?(?:所有|全部|各段|这些|这几段)?(?:视频|片段|素材|原片)?(?:按顺序|依次|原样|完整|首尾|直接)*(?:顺接|顺拼|拼接|拼起来|串起来|连接|合并)|顺拼|首尾相接|不(?:要|需|用)?(?:再|做)?(?:裁剪|删减|剪掉任何|精剪)|(?:保留|保持)(?:每段|所有|全部)原片(?:完整|不变)|(?:just|only)(?:join|concatenate|concat)/.test(text)
 const target=/(?:只|只需|只要|仅|仅需|单独)(?:做|改|修|调|加|添加|校|校对|修改|修复|调整|生成|识别|处理|更换|替换|补|补上|换|加上|重新)?(?:字幕|台词|颜色|调色|标题|文案|配乐|音乐|bgm|音频|音量|声音|降噪|导出|转码|审片|画幅|画质|水印|片尾|片头)|局部重剪|不(?:改动?|动)(?:原)?(?:画面|剪点|时间线)|(?:画面|剪点)不动/.test(text)
 // “音乐不要太响” and “别让配乐盖过人声” are mixing instructions, not requests for silence.
 const musicText=text.replace(/(?:别让|不要让?|不能让?|避免)(?:背景)?(?:音乐|配乐|bgm)(?=(?:音量|太|过于|盖|压|挡|抢|影响|干扰|喧宾夺主))/g,'调整配乐')
    .replace(/((?:音乐|配乐|bgm))(?:不要|不用|不能|别)(?=太|过于|盖|压|挡|抢|影响|干扰|那么|这么|超过|一直|从头到尾)/g,'$1控制')
    .replace(/(?:不要|别|不能|禁止)(?:不加|不配|漏掉?|忘(?:了|记)?(?:加)?)(?:背景)?(?:音乐|配乐|bgm)/g,'需要配乐')
 const want=/(?:配乐|音乐|bgm|soundtrack|addmusic)/.test(text)
 const off=(!want&&/原声不动|声音不变/.test(text))||/(?:音轨不动|(?:仅|只)(?:要|留|保留|用|使用)?(?:现场|人物|视频)?原声|纯原声|无声版|全片静音|全程静音|静音版)|(?:不再|无需|去掉|删除|取消|关闭|不用|不加|不配|不放|不带|不需要|不要|不要再|别|禁止|无|移除|去除|不想要|拒绝)(?:任何|另外|再|额外|自动|新|另|额外的)*(?:加|配|放|选|用|上|使用|添加|加入|安排|插入|添加任何|铺设)?(?:上|任何|背景|新的|额外的)*(?:音乐|配乐|乐曲|bgm)|(?:配乐|音乐|bgm)(?:关掉|去掉|不要|关闭|不用|不加|不动|不变)|(?:without|no)(?:background)?(?:music|bgm)/.test(musicText)
 return {cut:target?'targeted':assembly?'assemble':'refine',music:!music||off||(!want&&(target||assembly))?'off':want?'required':'auto'}
}

export const usableSong=(a:Asset)=>a.kind==='audio'&&a.audio&&a.duration>0&&!a.offline&&!a.changed&&!a.reference
export function isSong(a:Asset){
 if(!usableSong(a))return false
 if(/^配乐(?:$| · )/.test(a.tag||''))return true
 const key=[a.name,a.tag].join(' ')
 return /配乐|音乐|伴奏|bgm|soundtrack|(?:^|[\W_])(?:music|score)(?:[\W_]|$)/i.test(key)&&
   !/解说|音效|拟音|台词|录音|对白|人声|旁白|配音|环境音|同期声|原声|sfx|voice|narration|foley/i.test(key)
}
const picture=(c:Clip)=>!c.hidden&&!c.adjustment&&!c.repair&&!!c.asset&&(c.opacity>0||c.keys.some(k=>k.opacity>0))
export function pictureEnd(s:Sequence){
 let stop=0
 for(const t of s.tracks)if(!t.hidden&&t.type==='video')for(const c of t.clips)if(picture(c))stop=Math.max(stop,end(c))
 return stop
}

type Run={id:string;asset:string;from:number;to:number;start:number;stop:number;duration:number;locked:boolean}
export function pictureReview(p:Project,s:Sequence){
 const sources=new Map(p.media.map(a=>[a.id,a]))
 const layers=s.tracks.filter(t=>t.type==='video'&&!t.hidden&&t.clips.some(picture))
 const main=layers.at(-1),runs:Run[]=[],replays:{frame:number;asset:string;seconds:number}[]=[]
 let overlay=0,total=0,used=0
 const ids=new Set<string>()
 for(const t of layers)if(t!==main)for(const c of t.clips)if(picture(c)&&!c.freeze)overlay+=c.len
 for(const c of main?.clips.filter(picture).sort((a,b)=>a.start-b.start)||[]){
   total+=c.len
   const a=sources.get(c.asset!)
   if(!a||a.kind!=='video'||c.freeze||a.reference||a.compound)continue
   ids.add(a.id)
   used+=c.len
   const last=runs.at(-1),stop=end(c),to=Math.min(a.duration,c.offset+c.len*c.speed/s.fps)
   // A split, a digital zoom or a speed change leaves the original source span intact.
   if(last&&last.id===(a.hash||a.id)){
     const overlap=Math.min(last.to,to)-Math.max(last.from,c.offset)
     if(overlap>.32&&replays.length<12)replays.push({frame:c.start,asset:a.id,seconds:Math.round(overlap*100)/100})
     if(c.offset>=last.from-.05&&c.offset<=last.to+.12&&c.start-last.stop<=2){
       last.to=Math.max(last.to,to);last.stop=stop;last.locked=last.locked&&!!c.locked;continue
     }
   }
   runs.push({id:a.hash||a.id,asset:a.id,from:c.offset,to,start:c.start,stop,duration:a.duration,locked:!!c.locked})
 }
 const substantial=runs.filter(r=>r.duration>=1)
 const full=substantial.filter(r=>r.to-r.from>=r.duration*.965||r.duration-(r.to-r.from)<=1.5/s.fps)
 const distinct=new Set(substantial.map(r=>r.id)).size
 const fullLength=full.reduce((v,r)=>v+r.stop-r.start,0)
 const assembly=distinct>=2&&distinct===substantial.length&&full.length>=Math.max(2,substantial.length*.8)&&
   used>=s.fps*3&&fullLength>=total*.88&&overlay<total*.12&&!main?.locked&&full.some(r=>!r.locked)
 return {assembly,assets:[...ids],runs:runs.length,whole:full.length,examples:full.slice(0,5).map(r=>({frame:r.start,asset:r.asset})),replays}
}
export function musicReview(p:Project,s:Sequence,stop=pictureEnd(s)){
 const assets=new Map(p.media.map(a=>[a.id,a]))
 const clips:{asset:string;frame:number;stop:number}[]=[]
 for(const t of s.tracks){
   if(t.type!=='audio'||t.muted||t.hidden||s.masterDb+t.db<=-60||mixOf(t).role==='voice'||mixOf(t).role==='foley')continue
   for(const c of t.clips){
     const a=assets.get(c.asset!)
     if(!a||!usableSong(a)||mixOf(t).role!=='music'&&!isSong(a)||c.hidden||!speaking(c)||c.start>=stop)continue
     const gain=c.keys.length?c.keys.reduce((v,k)=>Math.max(v,k.db),-Infinity):c.db
     if(s.masterDb+t.db+gain<=-60)continue
     clips.push({asset:a.id,frame:c.start,stop:Math.min(stop,end(c))})
   }
 }
 let covered=0,cursor=0
 for(const c of clips.sort((a,b)=>a.frame-b.frame)){
   covered+=Math.max(0,c.stop-Math.max(cursor,c.frame))
   cursor=Math.max(cursor,c.stop)
 }
 return {placed:covered>0&&covered>=Math.min(Math.round(s.fps*.5),stop),frames:covered,clips:clips.slice(0,10)}
}
export function directReview(p:Project,task:Direction,ids:Set<string>,library=0){
 const s=active(p),stop=pictureEnd(s)
 const picture=pictureReview(p,s)
 const songs=p.media.filter(a=>ids.has(a.id)&&isSong(a)).map(a=>a.id)
 const music=musicReview(p,s,stop)
 const needed=task.music!=='off'&&!!stop&&(task.music==='required'||!!songs.length||library>0)
 const assembly=task.cut==='refine'&&picture.assembly
 const missing=needed&&!music.placed
 const advice:string[]=[]
 if(assembly)advice.push('主画面几乎整段首尾相接。逐段用 zx_contact 选动作和反应，依据原话重新确定原片入出点。拆段、变速、放大不算取舍。')
 if(picture.replays.length)advice.push('相邻片段重复使用同一段原片，请核查 replays 的动作是否重播。')
 if(missing)advice.push(songs.length||library?'配乐未有效上轨。查 zx_music，在画面完成后单独提交 ops=[{"op":"score"}]，再查 zx_audit。':'缺少可用配乐。请用户将音乐文件夹拖进帧序，再调用 zx_music。勿用对白充当音乐。')
 else if(task.music!=='off'&&!music.placed&&!songs.length&&!library)advice.push('没有可用配乐，交付时请明确说明保留原声。')
 return {cut:task.cut,assembly,whole:picture.whole,runs:picture.runs,examples:picture.examples,replays:picture.replays,
    music:{mode:task.music,project:songs.slice(0,20),count:songs.length,library,needed,missing,...music},advice}
}
