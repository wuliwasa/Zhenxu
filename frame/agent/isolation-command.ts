import {assert} from '../core/model'
import {type SeparateMode,baseLevels,denoising,splitModes} from '../core/isolation'
import {cleanPrompt,instructions} from './intents'

export const stemMark='声部分轨'
const bands=/4\s*(?:个)?(?:音?轨|声部|分轨)(?:分离|拆分|拆轨|分轨)|(?:分离|拆分|拆成|分出|分成|分为)(?:成|为)?\s*4\s*(?:个)?(?:音?轨|声部|分轨)|人声[、和与,]?鼓[、和与,]?贝斯/
const repair=/对白(?:精细|快速|智能|模型|深度)?降噪|(?:精细|模型|智能|深度|快速)(?:人声|对白|语音)?降噪|净化(?:对白|人声|语音)|清理对白噪声|语音降噪|人声降噪/
const detach=/人声分离|分离出?(?:背景|原片|片段|混音|音频|视频)?(?:中|里)?的?(?:人声|伴奏|对白|歌声)|(?:人声|对白|歌声)(?:和|与|跟)(?:背景声?|伴奏|环境声|配乐)(?:拆开|分离|分开|分轨)|(?:人声|声部|对白)分轨|(?:提取|抽取|单独导出)(?:出|干净的)?(?:人声|对白音轨|伴奏|歌声)|(?:去掉|去除|消除|拿掉|消去|去)(?:背景音乐|人声|伴奏|歌声)|只(?:要|留|保留)(?:干净的)?(?:人声|歌声|伴奏)/
const compare=/(?:切回|切到|切换到|还原|恢复|使用|启用)(?:分轨前的?原声|分离前的?原声|分轨版|分轨声音|分离后的?声部)/
const has=(x:string)=>bands.test(x)||repair.test(x)||detach.test(x)||compare.test(x)
const keep=/只(?:要|留|保留)(?:干净的)?(?:人声|歌声|对白|对话)|(?:单独)?提取(?:出|干净的)?(?:人声|对白音轨|歌声)|(?:去掉|去除|消除|拿掉|消去|去)(?:背景音乐|伴奏|环境声|背景声)/
const minus=/只(?:要|留|保留)(?:伴奏|背景声|背景|环境声)|(?:提取|抽取)伴奏|(?:去掉|去除|消除|拿掉|消去|去)(?:人声|歌声|对白)/
const part=/人声|对白|语音|歌声|鼓组?|贝斯|低音提琴|其[他余](?:声部|声音|音轨|乐器)?|伴奏|背景(?:声音?|音乐)?|环境声?|残留|噪声|杂音/
const adjust=/调低|调高|抬高|减少|提高|增大|增加|增益|下调|上调|提升|衰减|降低|降到|压低|削弱|减掉|减小|减弱|静音|关掉|关闭|去掉|削减|减少|[+-]?\d+(?:\.\d+)?\s*(?:dB|分贝)/i
const deliver=/导出|交付|出片|复检|返工|片长|字幕|调色|标题|画面|变速|剪成|剪出|混剪|剪一|顺序拼接|按顺序|依次拼接|剪辑成|插入|生成一|口播精剪|剧情剪辑|转场|帧率|分辨率|横版|竖版|响度/
export type StemTask={method:SeparateMode;levels:number[];all:boolean;clean:string;original?:boolean;strict:boolean}
export function stemTask(raw:string):StemTask|undefined{
 const good=instructions(raw)
 if(!has(good)||/仅(?:需|做)?检查|只(?:需|做)?(?:审片|检查)|仅审片|不做改动|不改动|先不修改|只标记|不修改/.test(cleanPrompt(raw)))return
 const quotes:string[]=[]
 const fields=raw.replace(/[“「『"‘']([^”」』"’'\n]*)[”」』"’']/g,q=>'\ue000'+(quotes.push(q)-1)+'\ue001').split(/[，；。！\n,;!]+/)
 const text=fields.map(x=>instructions(x).trim())
 const marked=text.map(q=>has(q)||keep.test(q)||minus.test(q)||!deliver.test(q)&&part.test(q)&&adjust.test(q))
 const job=text.filter((_,i)=>marked[i]).join('，')
 const all=/全片|全部|所有|整条|每(?:一)?(?:段|个镜头)/.test(job)
 const original=compare.test(job)?/分轨前的?原声|分离前的?原声/.test(job):undefined
 assert(original==null||!repair.test(job)&&!bands.test(job)&&!detach.test(job)&&!adjust.test(job),'切换原声和重新分轨请分成两步')
 assert(!repair.test(job)||!bands.test(job),'请把对白降噪和四轨分离分成两步')
 const method=bands.test(job)?'bands':repair.test(job)?/精细|深度/.test(job)?'high':'clean':'voice'
 const only=keep.test(job),background=minus.test(job)
 assert(!only||!background,'只留人声和去掉人声不能同时执行')
 const levels=baseLevels(method)
 if(only)levels.fill(-60,1)
 if(background){levels.fill(0);levels[0]=-60}
 const edited=new Set<number>()
 for(const [index,line] of text.entries()){
   if(!marked[index]||!adjust.test(line))continue
   const body=line.replace(/(?:把|将|的|再|并|请|声部|分轨)/g,'')
   const vals=body.match(/[+\-−]?\d+(?:\.\d+)?\s*(?:dB|分贝)/ig)
   const off=/静音|关掉|关闭|去掉/.test(body)
   if(!vals&&!off)continue
   if(vals)assert(vals.length===1,'请用逗号分隔不同声部的增益')
   if(!vals&&(only||background))continue
   const label=body.replace(detach,'').replace(repair,'').match(part)?.[0]||body.match(part)?.[0]
   assert(label,'请在分贝数前标明要调整的声部')
   const voice=/人声|对白|语音|歌声/.test(label),drums=/鼓/.test(label),bass=/贝斯|低音提琴/.test(label)
   assert(!(drums||bass)||method==='bands','调节鼓或贝斯时请指明四轨分离')
   const i=voice?0:method!=='bands'?1:drums?1:bass?2:3
   const affected=method==='bands'&&/背景|伴奏/.test(label)?[1,2,3]:[i]
   const n=off?-60:parseFloat(vals![0].replace('−','-'))
   const gain=/降低|降到|调低|下调|压低|削弱|减小|削减|减少|衰减|减掉|减弱/.test(body)?-Math.abs(n):n
   assert(Number.isFinite(gain)&&gain>=-60&&gain<=12,'声部增益范围为 −60 到 +12 dB')
   for(const ix of affected){
     assert(!edited.has(ix),'同一声部有多组增益，请只写最终的调整量')
     assert(gain<=-60||!(only&&ix>0||background&&ix===0),'静音与增加该声部的指令冲突')
     levels[ix]=gain;edited.add(ix)
   }
 }
 assert(levels.some(v=>v>-60),'请至少保留一个可以听到的声部')
 const scope=/(?:倒数)?第\s*\d+(?:(?:和|与|、|到|至|~|-|—)(?:第)?\s*\d+)*\s*(?:个)?(?:镜头|镜|片段|段)|选中(?:片段|镜头)?|所选(?:片段|镜头)?|全片|所有片段|全部片段|整条时间线|每段/g
 let placed=false
 const clean=fields.map((v,i)=>{
    if(!marked[i])return v
    const x=text[i]
    const head=(x.match(scope)||[]).join('')
    let rest=''
    if(deliver.test(x)||v.includes('\ue000')){
       rest=v.replace(/(?:精细|深度|快速|模型|智能)?(?:人声|对白|语音)?降噪|[四4]轨分离|人声分离|分离人声|去掉人声|去人声|人声分轨|声部分轨/g,'')
       if(has(instructions(rest))||part.test(rest)&&adjust.test(rest))throw Error('请用逗号把人声分离和其他剪辑要求分开')
    }
    if(placed)return rest
    placed=true
    return (rest||head)+stemMark
 }).filter(Boolean).join('，').replace(/\ue000(\d+)\ue001/g,(q,i)=>quotes[+i]??q)
 return {method,levels,clean:clean||stemMark,all,original,strict:edited.size>0||only||background||!denoising(method)}
}
export function describeSplit(x:StemTask){
 if(x.original!=null)return x.original?'切回分轨前原声':'重新启用分轨'
 const info=splitModes[x.method]
 return info.label+' · '+info.names.map((v,i)=>v+' '+(x.levels[i]<=-60?'静音':x.levels[i]+' dB')).join('，')
}
