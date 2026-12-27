import {assert,mediaBy,type Sequence,type Project} from '../core/model'
import type {ObjectChoice} from '../core/registration-kit'
import {validPins} from '../core/pin'
import type {Goal} from './intents'
export type RegisterRequest={aspect:number;lens?:number;auto:boolean;soft:number;rank:number;quad?:number[];anchor?:number;shape:ObjectChoice}
export const cameraIntent=/(?:平面相机跟踪|平面相机反求|反求(?:三维)?相机|平面跟随|(?:跟踪|跟随)(?:实拍|画面中|所选|选中|这个|该)?(?:矩形|平面)(?:加|上|做|叠|贴)|(?:立体字|三维标题)(?:贴合|跟随|跟踪)(?:画面中|实拍|选中|所选)?(?:平面|矩形))/
const planeAspect=/(?:平面|矩形|实物|参考面)(?:实际)?(?:宽高比|比例|长宽比|尺寸)?(?:为|是|=|:|：)?(\d+(?:\.\d+)?)(?:[:：∶x×\/比](\d+(?:\.\d+)?))?/i
export function decodeRegistration(words:string,phrase?:string):RegisterRequest|undefined{
 if(!cameraIntent.test(words))return
 const ratio=words.match(planeAspect)
 const aspect=ratio?+ratio[1]/(ratio[2]===undefined?1:+ratio[2]):/正方形/.test(words)?1:/竖A4/i.test(words)?Math.SQRT1_2:/横A4/i.test(words)?Math.SQRT2:16/9
 assert(!!ratio||!/(?:矩形|平面|实物|参考面)(?:实际)?(?:宽高比|比例|长宽比|尺寸)(?!正方形)/.test(words),'请用数字给出矩形宽高比，例如 16:9。')
 const lens=words.match(/(?:镜头)?焦距(?:为|是|=|:|：)?(-?\d+(?:\.\d+)?)/)?.[1]
 const auto=lens==null&&/估算焦距|自动焦距|焦距自动/.test(words)
 const anchor=words.match(/(?:标记帧|定位帧|基准帧|参考帧)(?:为|是|=|:|：|第)?(-?\d+)/)?.[1]
 const soft=+(words.match(/平滑(?:半径)?(?:为|是|=|:|：)?(-?\d+)/)?.[1]??2)
 const rank=+(words.match(/第(\d+)(?:个|块)?(?:参考面|矩形)/)?.[1]??1)
 assert(rank>=1&&rank<=8,'可选择第 1 到 8 个候选矩形。')
 assert(anchor==null||+anchor>=1,'参考帧从所选片段的第 1 帧起算。')
 assert(lens==null||+lens>=8&&+lens<=320,'请使用 8 到 320 mm 的焦距。')
 assert(aspect>=.1&&aspect<=10&&soft>=0&&soft<=12,'矩形实际宽高比应在 0.1 到 10，平滑半径为 0 到 12 帧。')
 assert(!/俯仰|横滚|相机距离|固定镜头|相机静止|固定相机|环绕|环拍|绕拍|推近|推进|推入|拉远|后退|不透明背景|实色背景|黑底|白底|实体地面/.test(words),'跟随模式沿用实拍机位和透明底，不能同时重新运镜或添加底色。')
 const shape:ObjectChoice=phrase?'text':/圆环/.test(words)?'torus':/圆角方块|立方块|三维方块/.test(words)?'brick':/球体/.test(words)?'sphere':/对位板/.test(words)?'plane':'empty'
 assert(shape!=='empty','请给出跟随物体，例如平面相机跟踪，添加三维标题「现场」。')
 assert(!phrase||phrase.length<=80&&!/[\r\n]/.test(phrase),'跟随文字限一行 80 个字符。')
 const q=words.match(/四角(?:百分比|坐标)(?:为|是|=|:|：)?[（(\[]?([\d.，,、%％|／\/;；-]+)/)?.[1]
 let quad:number[]|undefined
 if(/四角(?:百分比|坐标)/.test(words)){
    quad=(q?.match(/-?\d+(?:\.\d+)?/g)||[]).map(v=>+v/100)
    assert(validPins([{f:0,q:quad}],1),'四角百分比依次填写左上、右上、右下、左下的 X、Y 共 8 个数，每个在 0 至 100 之间。')
 }
 assert(quad||!/(?:指定|使用|按|用|给定|从|依照)四角|四角(?:百分|坐標|位置|坐标)/.test(words),'指定位置时，请写“四角百分比”并跟随八个数。')
 return {aspect,lens:lens==null?undefined:+lens,auto,rank,quad,anchor:anchor==null?undefined:+anchor-1,soft,shape}
}
export function registerSource(p:Project,s:Sequence,goal:Goal,selected:Set<string>,reg:RegisterRequest){
 const rows=s.tracks.filter(t=>t.type==='video'&&!t.hidden).flatMap(t=>t.clips).filter(c=>!c.hidden&&!c.adjustment&&!c.repair)
 const choices=rows.filter(c=>selected.size?selected.has(c.id):goal.ids.length?!!c.asset&&goal.ids.includes(c.asset):true)
 assert(choices.length===1,'请在时间线上只选中一段用来跟踪的画面。')
 const c=choices[0],a=mediaBy(p,c.asset)
 assert(a&&!a.offline&&!a.changed&&a.kind!=='audio','请选择已连接的视频或图片。')
 assert(!goal.externalRequest&&!goal.ids.length||goal.ids.includes(a.id),'请先为本次跟踪授权所选片段的原始素材。')
 assert(!c.steady&&(!c.rig||c.rig.off)&&c.len<=18000,'请先关闭运镜或稳像，选择不超过 18000 帧的片段。')
 assert(reg.anchor==null||reg.anchor<c.len,'参考帧超出所选片段。')
 return {c,a}
}
