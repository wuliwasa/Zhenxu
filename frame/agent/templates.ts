import {type TemplateOrder} from '../core/template-command'
import {autoPick,userSlots,wordSlots,newChoices,allowedSlot,statusRecipe,inks} from '../core/templates'
import {type Project,type Asset,type Transcript,assert,lengthOf,stepSec} from '../core/model'
import {type Goal,instructions,numeric} from './intents'
import {type Projects} from '../desktop/projects'
import {type Media} from '../desktop/media'
import {type Job} from '../desktop/jobs'
import {type TimeStaging} from './retime'
import {listRecipes,getRecipe,generateRecipe,focusRecipe} from '../desktop/templates'
import {transcript,createCaptions} from '../desktop/speech'
import {mixOf} from '../core/sound'
const normalized=(s:string)=>s.normalize('NFKC').replace(/[\s\-·_]/g,'').toLowerCase()
const quote=/([^，。,！；;\n「“『"‘']{0,100})[「“『"‘']([^」”』"’'\n]+)[」”』"’']/g
export async function resolveTemplate(req:TemplateOrder,external=false){
 if(req.id)return getRecipe(req.id)
 assert(!external,'外部指令只能使用内置模板。自存模板请在桌面上套用。')
 const exact=(await listRecipes()).items.filter(v=>!v.builtin&&v.title===req.title)
 assert(exact.length===1,exact.length?'本地有多份同名模板，请在模板库直接选择。':'找不到模板「'+req.title+'」，请核对名称。')
 return getRecipe(exact[0].id)
}
export async function makeFromRecipe(req:TemplateOrder,p:Project,repo:Projects,media:Media,assets:Asset[],goal:Goal,lang:string,notes:string[],work:TimeStaging,job:Job){
 const d=await resolveTemplate(req,goal.externalRequest),s=d.seq
 const main=wordSlots(d).filter(v=>!v.caption).sort((a,b)=>b.style!.size-a.style!.size||a.start-b.start)
 const all=wordSlots(d),slots=userSlots(d),epoch=repo.epoch
 const text=instructions(goal.prompt)
 const check=()=>assert(repo.epoch===epoch&&repo.p?.id===p.id,'工程已切换')
 const draft=newChoices(d),commands=goal.prompt.matchAll(quote)
 let closed=0
 for(const [,before,v] of commands){
    const lead=normalized(numeric(before)).replace(/(?:内容)?(?:改为|改成|写成|写上|填成|填入|替换成|替换为|设置为|换为|换成|改|用|选|改到|设为|为|是|写|填|叫|:|=|放|显示|取)*$/,'').replace(/(?<!段|行|条|个)文字$/,'')
    if(!lead||lead.endsWith('模板')||lead.endsWith('套版')||/不要|不改|不替换|别改|禁止/.test(lead))continue
    const i=lead.match(/第?(\d+)(?:条|段|行|个)(?:文字|标题|文案|字幕)/)?.[1]
    const j=lead.match(/第?(\d+)(?:个|处|段|条)(?:素材|画面|镜头|位置)/)?.[1]
    const title=i?all[+i-1]:all.filter(c=>lead.endsWith(normalized(c.name))).sort((a,b)=>b.name.length-a.name.length)[0]||(/主标题|片名|标题|标题行|主题|大字/.test(lead)&&!/副标题/.test(lead)?main[0]:/副题|副标题|小标题/.test(lead)?main[1]:undefined)
    const slot=j?slots[+j-1]:slots.find(x=>lead.endsWith(normalized(x.name)))
    if(slot){
       const match=assets.filter(a=>[a.name,a.name.replace(/\.[^.]{1,6}$/,'')].some(q=>normalized(q)===normalized(v)))
       assert(match.length===1&&allowedSlot(slot,match[0]),'「'+slot.name+'」没有找到唯一可用的原片「'+v+'」。')
       draft.picks[slot.id]={asset:match[0].id,align:'head'}
       closed++;continue
    }
    if(title){draft.text[title.id]=v.trim().slice(0,6000);continue}
    if(lead.endsWith('时间线名')||lead.endsWith('版本名'))draft.name=v.slice(0,80)
 }
 const x=autoPick(d,assets,draft,{ordered:req.ordered,lock:true,repeat:req.repeat})
 const colors=inks(d)
 for(const pair of text.matchAll(/(#[a-f0-9]{6})\s*(?:改为|换成|变成|改成|换为|→|->)\s*(#[a-f0-9]{6})/ig)){
    const from=pair[1].toLowerCase()
    assert(colors.includes(from),'模板中没有 '+from+'，请在配色面板核对')
    x.colors[from]=pair[2].toLowerCase()
 }
 const accent=text.match(/(?:强调色|点缀色|主题色)\s*(?:换成|换为|改为|改成|为|用|=|:)?\s*(#[a-f0-9]{6})/i)?.[1]
 if(accent){
   const tone=colors.find(q=>{const rgb=q.slice(1).match(/../g)!.map(x=>parseInt(x,16));return Math.max(...rgb)-Math.min(...rgb)>40})
   if(tone)x.colors[tone]=accent
   else notes.push('模板没有明显的强调色，保留原配色。')
 }
 const status=statusRecipe(d,x,p.media)
 if(status.errors.length)throw Error(d.title+' · '+status.errors.slice(0,2).join('。')+(req.repeat?'':'。素材不足时可指定「允许复用」。'))
 if(goal.protect){
   assert(!status.notes.some(t=>/减速|加速/.test(t)),'部分素材长度不足，无法在保持原速的同时填满模板。请选择更长的素材。')
 }
 if(goal.paired)throw Error('套用模板时使用模板的固定画幅。请分开指定横版和竖版模板。')
 const length=lengthOf(s)/s.fps
 notes.push('模板「'+d.title+'」 · '+s.w+' × '+s.h+' · '+stepSec(length)+' 秒。指定 '+closed+' 处，自动换片 '+(slots.length-closed)+' 处，改写 '+Object.keys(x.text).length+' 处文字。')
 if(goal.target&&Math.abs(goal.target-length)>.05)notes.push('按模板节奏生成，时长与指定目标不同，请核对。')
 for(const v of slots.slice(0,14)){
    const a=assets.find(a=>a.id===x.picks[v.id]?.asset)
    if(a)notes.push(v.name+' ← '+a.name)
 }
 if(goal.faceCheck!==false&&goal.autoFrame!==false&&!/不(?:要|用|需)?(?:重新取景|检测人脸|智能构图|人脸检测|人脸检查)|保持构图|居中裁切|关闭人脸/.test(goal.prompt)){
    try{
       const positions=await focusRecipe(p,d,x,job,v=>job.update(.09+.2*v,'按模板画框检查取景'))
       for(const [key,pan] of Object.entries(positions))x.picks[key].pan=pan
       if(Object.keys(positions).length)notes.push('已按 '+Object.keys(positions).length+' 处人脸位置调整取景。')
    }catch(e){job.check();notes.push('模板主体检查未完成，保留原取景 · '+(e as Error).message)}
 }
 check()
 const {s:seq,added,luts,notes:warn}=await generateRecipe(p,repo.file,d,x,job,check,(v,msg)=>job.update(.3+.16*v,msg))
 work.added.push(...added);p.media.push(...added)
 if(Object.keys(luts).length)p.luts={...p.luts,...luts}
 notes.push(...warn)
 if(/不(?:要|用)?(?:原声|声音)|静音|关闭原声/.test(text)&&!goal.protect)for(const t of seq.tracks)if(t.type==='video')for(const c of t.clips)c.muted=true
 if(/不(?:要|用|需要)?(?:添加|保留)?字幕|去掉字幕|无字幕/.test(goal.prompt)){
    for(const t of seq.tracks)t.clips=t.clips.filter(c=>!c.caption)
 }else if(goal.captions&&!seq.tracks.some(t=>t.clips.some(c=>c.caption))){
    const used=new Set(seq.tracks.filter(t=>!t.muted&&!['music','foley'].includes(mixOf(t).role)).flatMap(t=>t.clips.filter(c=>!c.muted&&!c.freeze).map(c=>c.asset)))
    const spoken=assets.filter(a=>used.has(a.id)&&a.audio)
    const tr=new Map<string,Transcript>()
    for(const [i,a] of spoken.entries()){
       const result=await transcript(a,goal.language||lang,job.signal,(v,msg)=>job.update(.47+.16*(i+v)/spoken.length,msg))
       media.update(a,{words:true});tr.set(a.id,result)
    }
    const t=createCaptions(seq,tr)
    if(t.clips.length){seq.tracks.unshift(t);notes.push('为模板添加 '+t.clips.length+' 条原声字幕。')}
    else notes.push('模板没有可识别的对白，未添加字幕。')
 }
 return {seq,luts}
}
