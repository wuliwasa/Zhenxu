import {type Clip,type Sequence,type Style,type JobSpec,assert,end} from '../core/model'
import {type TranslationPlan,translationRequest} from '../core/languages'
import {evenCues} from '../core/typography'
import {matchFont} from '../core/fonts'
import {instructions} from './intents'
import {captionLooks,subtitlePatch} from '../core/title-templates'
import type {Client} from './brain'
import {captionCopies,translateClips} from './translation'
import type {Job} from '../desktop/jobs'
export function captionRequest(prompt:string){
 const text=instructions(prompt)
 const translate=translationRequest(text)
 const look=/字幕/.test(text)&&!/不要改字幕|字幕保持原样/.test(text)?captionLooks.find(l=>text.includes(l.name)&&(l.id!=='quiet'||/(?:字幕.{0,12}纪录片|纪录片(?:风格|样式)?字幕)/.test(text))):undefined
 const font=/字幕/.test(text)&&!/字幕(?:字体)?保持原样/.test(text)?matchFont(text):undefined
 const mode:Style['light']|undefined=/(?:逐字|逐词|跟读|随人声|随语音|同步|按词)(?:字幕)?(?:变色|点亮|高亮|亮起)|卡拉OK|跟读字幕/i.test(text)?'moving':/(?:累积|累计|渐进|依次)(?:点亮|高亮|变色)/.test(text)?'sweep':/(?:取消|关闭|清除)(?:字幕)?(?:跟读|点亮|高亮)/.test(text)?'none':undefined
 const accent=mode&&mode!=='none'?(/红色|标红|亮红/.test(text)?'#ff6269':/蓝色|标蓝/.test(text)?'#61caff':/绿色|青色|标绿/.test(text)?'#68f4b8':/紫色/.test(text)?'#c991ff':'#ffdc56'):undefined
 if(!translate&&!mode&&!look&&!font)return
 return {mode,accent,translate,look,font,byChar:/逐字/.test(text),fresh:/(?:重新|从原声|从头)(?:识别|转写|生成)|重新做字幕/.test(text)}
}
export function chosenCaptions(src:Sequence,copy:Sequence,goal:JobSpec){
 const selected=goal.selected||[]
 const items=src.tracks.flatMap(t=>t.clips).filter(c=>selected.includes(c.id))
 if(selected.length&&!items.length)return []
 const texts=items.filter(c=>c.type==='text').map(c=>c.id)
 return captionCopies(src,copy,texts).filter(c=>(texts.length||!items.length||items.some(v=>v.start<end(c)&&end(v)>c.start))&&(!goal.range||goal.range[0]<=c.start&&goal.range[1]>=end(c)))
}
export async function styleCaptions(s:Sequence,clips:Clip[],prompt:string,client:Client|undefined,j:Job,notes:string[]){
 const request=captionRequest(prompt)
 if(!request)return
 const items=clips.filter(c=>c.type==='text'&&c.caption&&!c.locked&&c.text?.trim())
 assert(items.length,'未找到可处理的字幕。请先检查选区与锁定状态，或识别字幕。')
 if(request.translate){
   assert(client&&!client.remote,'字幕翻译需要本机模型。请选择本机模型，或在字幕面板使用「本机翻译」。')
   const plan:TranslationPlan={...request.translate,to:request.translate.to||(/[\u3400-\u9fff]/.test(items.slice(0,12).map(x=>x.text).join(''))?'en':'zh')}
   const result=await translateClips(s,items,plan,j,client,(p,t)=>j.update(.55+.08*p,t))
   notes.push(result.description)
 }
 if(request.look){
   for(const c of items)Object.assign(c,subtitlePatch(request.look.id,c,s.fps))
   notes.push(items.length+' 条字幕已应用「'+request.look.name+'」，保留字幕位置和入出点。')
 }
 if(request.font){
   for(const c of items)c.style={...c.style!,font:request.font.family}
   notes.push(items.length+' 条字幕使用「'+request.font.label+'」，保留字幕位置和入出点。')
 }
 if(request.mode){
  let inferred=0
  for(const c of items){
    const st=c.style!
    st.light=request.mode
    if(request.accent)st.accent=request.accent
    if(request.mode==='none')continue
    if(request.byChar&&c.cues?.length){
       c.cues=c.cues.flatMap(x=>evenCues(c.text!.slice(x.from,x.to),x.end-x.at,true).map(k=>({...k,from:k.from+x.from,to:k.to+x.from,at:k.at+x.at,end:k.end+x.at})))
    }else if(!c.cues?.length){
       inferred++
       if(request.byChar)c.cues=evenCues(c.text!,c.typeTime?.duration||c.len,true)
    }
  }
  notes.push(request.mode==='none'?'已关闭字幕跟读。':'已为 '+items.length+' 条字幕设置'+(request.mode==='sweep'?'累积点亮':request.byChar?'逐字点亮':'逐词点亮')+'。'+(inferred?inferred+' 条无词级时间，已按文本估算，可在精修文字中校对。':'保留词级时间。'))
 }
}
