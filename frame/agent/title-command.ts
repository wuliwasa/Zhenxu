import {matchFont} from '../core/fonts'
import {anchors,titleCards,type Anchor} from '../core/title-templates'
import {lengthOf,assert,type Sequence,type JobSpec} from '../core/model'
import {instructions} from './intents'
import {identify} from './scopes'

// Only parse explicit requests. Quoted labels are literal user text, never instructions.
const label=/名字卡|姓名卡|人名卡|人物名牌|人物条|人物卡|人物介绍卡|场景卡|地点卡|标题卡|章节卡/
const quote=/[“「『"‘']([^”」』"’'\n]*)[”」』"’']/g
export function titleCommand(s:Sequence,job:JobSpec){
 if(job.mode!=='auto'&&job.mode!=='edit')return
 const raw=job.prompt.trim(),body=instructions(raw).replace(/\s/g,'')
 if(!label.test(body)||/剪一条|剪成|混剪|根据剧本|按剧本|按分镜|剧情剪辑|重新剪辑|自动组片|只检查|只审片/.test(body))return
 if(/删除|删掉|移除|去掉|撤下|替换|改成|改为|修改|调整|关闭|隐藏|移动/.test(body))throw Error('修改已有字卡，请先在时间线选中它，在属性中编辑。插入新字卡请写“加名字卡”并提供名字。')
 const match=body.match(label)!
 assert(!(body.slice(match.index!+match[0].length).match(label)),'多张字卡请用 → 分隔，每一步写明名字和时点。')
 const family=/标题|章节/.test(match[0])?'标题':/场景|地点/.test(match[0])?'场景':'名字卡'
 const template=titleCards.find(t=>body.includes(t.name))||titleCards.find(t=>t.family===family)!
 const clean=body.split(template.name).join('')
 const list=[...raw.matchAll(quote)].map(m=>m[1].trim())
 const tag=raw.match(label)
 const before=raw.slice(0,tag?.index).split(template.name).join('').replace(/\s+/g,'').replace(/(?:一张|一个|一条)$/,'')
 const after=raw.slice((tag?.index||0)+(tag?.[0].length||0)).replace(/^(?:\s|[：:,，]|主标题|姓名|名字|内容|写上|写|是|为)+/,'')
 const bare=/^(?:[\p{L}\d·. ]{1,60})(?=$|[，,。；;])/u.exec(after)?.[0]?.trim()
 const prefixed=/(?:给|为|添加|加上|加|插入|放上|放|做)(?:一个|一张|一条)?([\p{L}\d·]{1,24})的(?:一张|一个|一条)?$/u.exec(before)
 const title=prefixed?.[1]||(/(?:身份|职务|头衔|副标题)[：:为\s]*[“「『"‘']/.test(raw)&&bare?bare:list[0])||bare
 const text=title?.trim()
 assert(text&&!/^(?:持续|时长|模板|放在|出现在|左下|右下|左上|右上|居中|身份|职务|头衔|副标题)/.test(list.includes(text)?'':text),'请写明字卡内容，如在第 2 秒加战术识别名字卡“林薇”，身份“前线指挥官”。')
 const detail=/(?:身份|职务|头衔|副标题)[：:为\s]*[“「『"‘']?([^”」』"’'\n，,。；;]+)/.exec(raw)?.[1]?.trim()||(text===list[0]?list[1]:list[0])||''
 const target=identify(clean.replace(/^(?=\d+(?:\.\d+)?(?:秒|帧))/,'在第'),s.fps,true)?.target
 const duration=/(?:持续|时长|显示|停留|保留|长度)(?:为|约)?(\d+(?:\.\d+)?)(秒|帧)/.exec(clean)
 const anchor=(Object.keys(anchors) as Anchor[]).find(k=>clean.includes(anchors[k]))
 let seconds=duration?+duration[1]/(duration[2]==='帧'?s.fps:1):template.seconds
 let start=job.frame||0
 if(target?.type==='point')start=target.f
 else if(target?.type==='range'){start=target.bounds.start;seconds=(target.bounds.end-start)/s.fps}
 else if(target?.type==='clips'){
   const shots=s.tracks.slice().reverse().find(t=>t.type==='video'&&!t.hidden&&t.clips.some(c=>!c.hidden&&!c.adjustment&&!c.repair))?.clips.filter(c=>!c.hidden&&!c.adjustment&&!c.repair)||[]
   const [k]=target.indices,c=shots.at(k>0?k-1:k)
   assert(c&&target.indices.length===1,'每张字卡请指定一个存在的镜头。')
   start=c.start
 }else if(/开头|片头|开始处/.test(clean))start=0
 else if(/结尾|片尾|最后/.test(clean))start=Math.max(0,lengthOf(s)-Math.round(seconds*s.fps))
 else if(/选中|所选/.test(clean)){
   const clips=s.tracks.flatMap(t=>t.clips).filter(c=>job.selected?.includes(c.id))
   assert(clips.length,'请先选择片段，再插入字卡。')
   start=Math.min(...clips.map(c=>c.start))
 }
 assert(seconds>=.25&&seconds<=60,'字卡时长应在 0.25 至 60 秒之间。')
 const font=matchFont(body)?.family
 return {label:template.name,op:{...(font?{font}:{}),op:'card',kind:template.id,text,detail,start,seconds,anchor:anchor||template.anchor}}
}
