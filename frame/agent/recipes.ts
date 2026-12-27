
import {type JobSpec,assert} from '../core/model'
import {readOptions,options} from './delegate'
import {validDelivery} from '../core/delivery'
import {flowRequest,flowJoin} from './flow'
/** Transfer only declarative local preferences. There is deliberately no
 * source selection, file path, endpoint, authorization, or action callback. */
export interface Recipe{name:string;spec:JobSpec}
const id='zhenxu-cut-order'
export const maxOrders=64
function sanitize(name:string,spec:JobSpec,reading=false):Recipe{
 assert(typeof name==='string'&&name.trim().length>=1&&name.length<=48&&!/[\u0000-\u001f]/.test(name),'方案名称需要 1 到 48 个字符。')
 assert(spec&&typeof spec==='object'&&typeof spec.prompt==='string'&&spec.prompt.trim()&&spec.prompt.length<=5000&&!spec.prompt.includes('\0'),'请填写剪辑要求，总字数最多 5000 字。')
 if(reading)for(const key of Object.keys(spec))assert(key==='prompt'||Object.hasOwn(options,key),'方案字段无法识别，请使用帧序导出的 .zxorder 文件。')
 const data=Object.fromEntries(Object.entries(spec).filter(([key,v])=>Object.hasOwn(options,key)&&v!=null&&v!==''))
 const clean=readOptions(data,0)
 const result:JobSpec={mode:'auto',captions:false,export:false,ids:[],...clean,prompt:spec.prompt.trim()}
 const steps=flowRequest(result)
 assert(!steps?.after.length||!['audit','repair','subtitles'].includes(result.mode),'先从组片或局部修改开始。')
 validDelivery(result)
 return {name:name.trim(),spec:result}
}
export function writeOrder(order:Recipe){
 const {name,spec}=sanitize(order.name,order.spec)
 const {ids,...recipe}=spec
 return JSON.stringify({kind:id,version:1,name,recipe},null,2)
}
export function readOrder(text:string):Recipe{
 assert(typeof text==='string'&&text.length<65536,'请使用 64 KB 以内的剪辑方案。')
 let data
 try{data=JSON.parse(text.replace(/^\uFEFF/,''))}catch{throw Error('剪辑方案不是有效的 JSON 文件。')}
 assert(data?.kind===id&&data.version===1&&Object.keys(data).length===4,'无法识别该方案，支持第 1 版 .zxorder 文件。')
 return sanitize(data.name,data.recipe,true)
}
export const packParts=(parts:string[])=>parts.map(v=>v.trim()).join(flowJoin)
const example=(name:string,mode:JobSpec['mode'],parts:string[],note:string,extra:Partial<JobSpec>={})=>({
 name,note,spec:{prompt:packParts(parts),mode,ids:[],captions:false,export:true,repairs:2,...extra} as JobSpec
})
export const recipes=[
 example('三镜短片','mix',[
   '按素材顺序拼接，剪成 9 秒',
   '第 1 镜推近到 112%，第 2 镜黑白，最后一个镜头淡出 0.4 秒',
   '自动审片并导出 MP4'
 ],'建议指定 3 份画面素材，每份至少 3 秒。第一镜推近，第二镜去色，末镜淡出。'),
 example('口播精剪','talk',[
   '整理成一条口播，收紧停顿，保留完整语句，人声增强，生成字幕',
   '字幕逐词高亮，使用黄色',
   '检查成片并复修，统一响度到 -16 LUFS，导出'
 ],'需要能听清说话声的素材。按词整理口播，检查字幕与人物位置。',{captions:true,tighter:true}),
 example('剧情分镜','story',[
   '按工程分镜表剪成剧情片，保留对白和字幕',
   '第 1 镜淡入 0.5 秒，最后一个镜头淡出 0.6 秒',
   '复检并交付 ProRes 422 HQ 母版，另附审片版'
 ],'建议先在剧本页完成分镜对位。没有分镜表时按剧情选材。',{captions:true}),
 example('旁白配画','talk',[
   '按旁白配画面，完整保留配音，关闭画面原声，生成字幕',
   '字幕逐字点亮，使用青色',
   '自动审片后导出，另交净版'
 ],'选择一条有说话声的旁白录音和画面素材。字幕、旁白和画面各自可编辑。',{captions:true}),
 example('长片切条','shorts',[
   '找出 3 段可独立观看的精彩片段，每条 30 秒，生成字幕',
   '第 1 镜淡入 0.2 秒，最后一个镜头淡出 0.3 秒',
   '自动审片并导出'
 ],'需要足够长的素材。对每条切片单独应用相同修改和交付检查。',{ratio:'9:16',captions:true,count:3}),
 example('双画幅短片','mix',[
   '智能混剪成 15 秒，横竖各一版，保留人物原声',
   '在第 0 秒添加标题“旅程”持续 2 秒',
   '复检并导出 MP4'
 ],'先选镜和重构图，分别添加可编辑的标题。可在第二步替换标题和持续时间。',{ratio:'pair'}),
 example('时间线修订','edit',[
   '第一镜放大到 110%，第二镜暖一点',
   '最后一个镜头淡出 0.4 秒',
   '审片后导出 720p'
 ],'针对已有时间线。选用两个以上镜头，按每一步完成后的新编号继续。'),
]
