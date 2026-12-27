
/** One assembly/edit followed by edits that refer to the newly cut shots.
 * Only the user's order may contain stages. Never interpret source names,
 * captions, a script, a pasted title or a model response as commands. */
import {hasWorld} from './world-hint'
import {assert,type JobSpec} from '../core/model'
import {numeric,instructions,cleanPrompt,noMovie} from './intents'
import {impactHint} from './impact-command'
export type PostCut={prompt:string;mode:'edit'|'subtitles'}
export type WorkOrder={head:string;after:PostCut[];delivery:string;explicit:boolean}
const start=/^(?:请帮我|把这条片的|把成片的|把主画面的|请|先|帮我|你|把|将|让|只|给|对|然后|接下来|再|另外|在|最后再|接着|新片里|剪好后|剪完后|组片后|剪好以后|剪完以后|成片中)*/
const number=/^(?:首(?:个)?镜(?:头)?|末尾的?镜头|最后1个(?:镜头|片段)|(?:倒数)?第\s*\d+(?:\s*(?:至|~|—|-|和|、|到|与|及)(?:第)?\d+)*\s*(?:个)?(?:镜头|镜|段|片段)(?!落|原片|录音|素材|视频素材)|(?:第)?\d+(?:\.\d+)?(?:秒|帧)?(?:到|至|~|—|-)(?:第)?\d+(?:\.\d+)?(?:秒|帧)|第\d+(?:\.\d+)?(?:秒|帧)(?:处|时)?(?:加|打|写|定格|放|插入|切|分割))/
const modify=/变成|改为|改成|放大|缩小|缩放|推近|推进|推入|推远|慢推|缓推|拉远|摇移|上移|旋转|转动|翻转|淡入|淡出|调色|调成|亮度|明度|饱和度|色温|暖色|冷色|冷调|暖调|黑白|去色|反相|名字卡|人名卡|姓名卡|人物卡|场景卡|地点卡|章节卡|标题|文字|片名|加一行字|切一刀|分割|定格|静帧|调低|提高|调高|降低|音量|静音|原声关闭|音频分离|分离音频|打标|加标|马赛克|防抖|变速|倒放|倍速|快放|慢放|抠像|虚化|网格变形|模糊|辉光|发光|锐化|颗粒|透明度|蒙版|暗角|频谱修音|人声分离|人声分轨|分离人声|对白降噪|4轨分离|提取人声|去人声|精细降噪|遮罩|特效|做成黑白/
const bulk=/导演剪辑|导演模式|导演式剪辑|剪成|剪出|剪一|剪辑成|混剪|组片|成片时长|按(?:素材)?顺序拼接|拼成|依次拼接|整理成|根据剧本|按分镜|按剧本|剪到|配画面|旁白配画|做成|集锦|口播精剪|剧情剪辑/
const ends=/^(?:并且|并|同时|再|最后|随后|接着|然后|完成后|请|自动|一起|只|仅|本机)*(?:审片|复检|复核成片|检查成片|检查时间线|检查并|检查一遍|修复并|复修|返工|输出成片|导出|交片|出片|交付|另交|附上|另附|无需导出|不要导出|不导出|不必导出|只交工程|不用导出|不要返工|不返工|成片响度|统一响度|交付响度|只标记异常)/
const deliveryLine=(s:string)=> (ends.test(cleanPrompt(s).replace(/\s/g,''))||noMovie.test(cleanPrompt(s)))&&!number.test(numeric(s).replace(start,''))
export const flowJoin='\n→ '
function post(prompt:string):PostCut{
 const body=prompt.trim().replace(/^(?:剪好后|剪完后|组片后|组片之后|剪好以后|剪完以后|接下来|然后再|然后|接着再|接着|最后再)[:：\s]*/,'')
 const positive=instructions(body)
 const mode=/全片字幕|全体字幕|所有字幕|全部字幕/.test(positive)&&!/标题|片名|名字卡/.test(positive)?'subtitles':/^(?:重新|把|请|对|添加|加上|加|生成|修改|更改|调整|美化|统一|识别|做|处理|全部|所有|整条|时间线|现有|自动|这条片的|双语|中英|中文|英文|对白|语音|逐字|单行|双行)*字幕/.test(positive)&&!/标题|片名/.test(positive)?'subtitles':'edit'
 assert(body.length>0,'请填入每一步剪辑要求。')
 return {mode,prompt:body}
}

export function flowRequest(input:Pick<JobSpec,'prompt'|'mode'>):WorkOrder|undefined{
 if(input.mode==='audit'||input.mode==='repair'||input.mode==='subtitles')return
 const raw=input.prompt.trim()
 if(!raw)return
 // Keep all quoted text and escaped line separators intact. Work on the
 // exact original for each field after finding the real instruction edges.
 const quotes:string[]=[]
 const left=raw.replace(/[“「『"‘']([^”」』"’'\n]*)[”」』"’']/g,q=>'\uE000'+(quotes.push(q)-1)+'\uE001')
 const restore=(v:string)=>v.replace(/\uE000(\d+)\uE001/g,(a,i)=>quotes[Number(i)]??a).trim()
 const marker=/(?:^|[，；。;,\s])第[一二三四五六七八九十\d]+步[.、:：\s]+/g
 const split=left.replace(marker,(_,at)=>at?'→':'')
 const explicit=/(?:→|⟶|=>|->)/.test(split)
 const parts=explicit?split.split(/→|⟶|=>|->/).map(x=>x.trim()):[left]
 assert(parts.every(Boolean),'步骤之间使用 → 分隔，每一步都需要具体要求。')
 assert(parts.length<=14,'单次最多 12 步修改，外加开头组片与最后交付要求。')
 if(input.mode!=='edit'){
   const many=parts[0].split(/[，；。！\n,;!]+|(?=(?:然后|接着|再把|再将|同时|再给|剪好后|组片后)(?:把|将|让|给|对|在|把这条片的)?(?:第|首镜|最后一个镜|倒数第))/).filter(x=>x.trim())
   let first=-1,hasBase=input.mode!=='auto'
   for(const [i,clause] of many.entries()){
      const clean=numeric(clause).replace(/\s/g,'').replace(start,'')
      if(i&&hasBase&&(number.test(clean)&&(modify.test(instructions(clean))||impactHint(instructions(clean)))||hasWorld(clean))){first=i;break}
      if(!hasBase)hasBase=bulk.test(instructions(clause))
   }
   if(first>=1)parts.splice(0,1,many.slice(0,first).join('，'),many.slice(first).join('，'))
 }
 if(parts.length<2)return
 const head=restore(parts.shift()!)
 // Last instruction can combine the final edit and a delivery request.
 const last=parts.pop()!.split(/[，；。！\n,;!]+/).filter(x=>x.trim())
 let offset=-1
 for(let k=last.length-1;k>=0;k--){
   if(deliveryLine(last[k]))offset=k
   else if(number.test(numeric(last[k]).replace(/\s/g,'').replace(start,''))||modify.test(instructions(last[k])))break
 }
 const delivery=offset>=0?restore(last.splice(offset).join('，')):''
 if(last.length)parts.push(last.join('，'))
 assert(parts.length<=12,'单次最多追加 12 步修改。')
 assert(!parts.some(v=>deliveryLine(v)),'请把检查、返工与交付安排放在最后一步。')
 const after=parts.map(v=>post(restore(v)))
 return {head,after,delivery,explicit}
}
export const flowParts=(order:WorkOrder)=>[order.head,...order.after.map(a=>a.prompt),...(order.delivery?[order.delivery]:[])]
