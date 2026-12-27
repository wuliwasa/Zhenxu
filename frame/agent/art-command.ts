import {impactPresets} from '../core/impact'
const impactNames=new RegExp(impactPresets.map(x=>x.name).join('|'),'g')
import {stagePresets,presetNames,type Preset} from '../core/stage-presets'
const names:Record<Preset,RegExp>={
 snow:/飘雪|落雪|雪花|下雪|大雪|小雪|飞雪/,rain:/斜雨|雨丝|雨滴|雨线|下雨|大雨|暴雨|骤雨|小雨/,fire:/余烬|火星上升/,blow:/迸发火星|火花|焊花/,dust:/浮尘|尘埃|漂浮微尘|微光粒子/,paper:/彩纸|礼花纸|彩屑|纸屑|撒花/,leaf:/枫叶|落叶|飘叶/,starfall:/流星(?:雨)?/,glow:/光斑|焦外圆斑|散景/,firefly:/萤火(?:虫)?/,trail:/流光轨迹|光尾|光轨/,water:/水泡|上升气泡|气泡/,
 path:/曲线描边|绘制曲线/,ring:/倒计时圆?环|计时圆圈/,reticle:/跟焦标记|对焦框/,rays:/放射(?:线|光)/,echo:/扩散涟漪|水波纹|涟漪/,panel:/字幕衬条|字幕底条/,orbit:/轨道星环|轨道环/,star:/星芒/,line:/强调下划线|动态下划线/,iris:/六边光圈/,guide:/引导虚线|虚线引导/,stack:/叠影卡片/,
 bend:/弧[形线](?:标题|文[字案]|字[幕体])|路径(?:标题|文字|字幕)|沿(?:着)?[曲弧]线(?:排字|写上|写字|放字)/,
 roundText:/环绕(?:式)?(?:标题|文字|字幕)|[圆环]形(?:排字|标题|文字|字幕)|绕圈(?:的)?(?:标题|文字|字幕)/,
 ribbon:/波浪(?:文字|标题|字幕|字带)/,polyMorph:/方圆变形|方形变圆|方变圆/,fluid:/律动曲线|动态波纹线/
}
export const askPattern=/(?:叠加|添加|加上|加点|加个|加一|加|叠|做一个?|用|铺|落下|生成|创建|渲染|插入|放入|撒|飘起|模拟|打上|来点|飘着|铺满|来一个|制作)/
// Distinguish an effect request from the subject of a search, narration or caption.
export function artNames(positive:string){
 if(/转场|镜头过渡/.test(positive))return []
 // Keep exact lens names out of the particle generator (余烬 and 光斑 are also particle aliases).
 positive=positive.replace(impactNames,'镜头动效')
 const matches=presetNames.flatMap(key=>{
   const long=positive.indexOf(stagePresets[key]),item=names[key].exec(positive)
   const i=long<0?item?.index:long
   if(i==null)return []
   const left=positive.slice(0,i),right=positive.slice(i+(long<0?item![0].length:stagePresets[key].length))
   if(/(?:不要|禁止|不想|不能|取消|不加|别|不允许|避免|无|切勿|不做|不需|删掉|删除|撤销|撤下|去除|去掉|移除|拿掉|寻找|检索|找到|查找|搜索|选出|挑选|保留|讲到|说到|切到|换成|找出|寻找).{0,9}$/.test(left)||/^\s*(?:特效|效果|动效)?(?:不要|不加|不动|保持|移除|去掉|取消|别动)/.test(right))return []
   if(/^(?:的)?(?:画面|片段|素材|视频|照片|实拍|场景|镜头|特写|空镜|下的|主题)/.test(right))return []
   if(long<0&&!askPattern.test(left)&&!/(?:特效|效果|粒子|动效|动画|氛围层|动态图形)/.test(positive)&&!/(?:头|尾|全片|开始|结尾|开场|末尾|结局|片段|秒|画面|背景|选中|结尾处|开头处)(?:的|处|时|里)?$/.test(left))return []
   return [{i,key}]
 })
 return matches.sort((a,b)=>a.i-b.i).map(x=>x.key)
}
export function artHint(text:string){
 return text.split(/[，,。！；;\n]/).some(v=>artNames(v).length>0)
}
