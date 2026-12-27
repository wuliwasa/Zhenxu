import {type Clip,type Ease,assert,clamp} from '../core/model'
import {bank,type LensKind,type Optic,optical,controls,freshEffect,opticalLimit,validOptics} from '../core/optics'
import {opticSets} from '../core/optic-presets'
import {impactPresets,impactEffects,type ImpactPreset} from '../core/impact'

type Preset={name:string;effects:Optic[];impact?:ImpactPreset}
const options=new Map<string,Preset>()
const aliases:Partial<Record<LensKind,string[]>>={
 shockwave:['气流冲击','能量冲击','shockwave'],speedlines:['速度线','speedlines'],
 bloom:['高光泛光','泛光特效','bloom'],halo:['胶片晕光','halation'],beam:['横向光斑','宽银幕光斑','横向眩光','变形镜头光斑'],
 star:['星芒滤镜','十字星光'],shafts:['耶稣光','丁达尔光','光束散射','god rays'],flare:['光学耀斑','镜头眩光','光学眩光','耀斑','lens flare'],
 leak:['胶片漏光','漏光效果'],haze:['流动雾气','薄雾特效'],focus:['移轴模糊','移轴镜头','移轴效果'],
 iris:['镜头散景','景深虚化','背景散景','光圈模糊','散景虚化','bokeh'],dive:['径向模糊','缩放模糊','变焦模糊'],
 streak:['定向模糊','线性模糊'],spin:['旋转虚化'],chroma:['色差分离','棱镜色散','色散分离','色彩分离'],
 handheld:['手持镜头抖动','模拟手持'],swirl:['旋涡','涡旋扭曲'],ripple:['水纹特效','水波效果'],wind:['湍流扭曲','湍流扰动'],
 wave:['波浪扭曲'],crystal:['万花镜'],bulge:['鱼眼放大','球面放大'],broken:['故障风','故障抖动','故障特效','故障效果','数字故障','glitch'],
 tape:['录像带效果','录像带特效','vhs特效'],dual:['双色调映射','双色调特效'],ink:['轮廓描线','线稿特效'],toon:['卡通渲染','卡通特效'],
 print:['半调网点','网点印刷'],hatch:['铅笔素描','排线素描'],bleach:['漂白效果','跳漂','bleach bypass'],vintage:['老电影效果','老电影特效','放映机效果']
}
for(const kind of bank){
 const name=optical[kind].label
 for(const label of [name,...aliases[kind]||[]])options.set(label,{name,effects:[freshEffect(kind)]})
}
for(const set of opticSets)options.set(set.name,set)
for(const spec of impactPresets)if(!options.has(spec.name))options.set(spec.name,{name:spec.name,effects:[],impact:spec})
const optNames=new RegExp([...options.keys()].sort((a,b)=>b.length-a.length).join('|'),'gi')
const all=/清除|清空|去掉|移除|删除|取消|删掉/
const clear=/((?:清除|清空|去掉|移除|删除|取消|删掉)(?:了|这些|选中(?:的)?|所有|全部|当前的?|上面的?|本段)?(?:镜头(?:特效|效果)|光学特效|光效|特效|效果))(?!动画|关键帧)/
export function opticHint(text:string){
 return !!text.match(optNames)||/镜头特效|光学特效/.test(text)
}
const places='左上角?|右上角?|左下角?|右下角?|左侧|右侧|上方|下方|左边|右边|顶部|底部|正中间?|中心|中间|左|右|上|下'
const travel=new RegExp('(?:由|从)?('+places+')(?:匀速|慢慢|缓慢|快速|平滑)?(?:移动|扫|移|划|滑|飘|推|拉|漂移|滑动|运动)?(?:到|向|至|→)('+places+')')
const trip=/(?:从左往右|自左向右|左往右|左到右|从右往左|自右向左|右往左|右到左|自上而下|从上往下|从下往上|自下而上)/
const numeric='(-?\\d+(?:\\.\\d+)?)'
const pathPair=new RegExp('(?:光源|镜心|起点|中心|焦点)?(?:从|由)?\\s*\\(?'+numeric+'%?\\s*[,， ]\\s*'+numeric+'%?\\)?\\s*(?:移动|移|滑|扫)?(?:到|至|→)\\s*\\(?'+numeric+'%?\\s*[,， ]\\s*'+numeric+'%?\\)?')
const place=new RegExp('(?:光源|镜心|焦点|中心)(?:设在|放在|定在|移动到|移到|置于|设到|位置|在|到|为|设为)*('+places+')')
const point=new RegExp('(?:光源|镜心|焦点|中心)(?:位置|移动到|移到|放在|设在|在|到|为|设为|\\s)*\\(?'+numeric+'%?\\s*[,， ]\\s*'+numeric+'%?\\)?')
const coordinates=(s:string)=>[s.includes('左')?14:s.includes('右')?86:50,/上|顶/.test(s)?18:/下|底/.test(s)?82:50]
export function withoutOptics(text:string){
 if(!opticHint(text))return text
 return text.replace(optNames,'镜头效果指令')
   .replace(pathPair,'').replace(travel,'').replace(trip,'')
   .replace(/区域旋转|旋转角度|旋转量|模糊半径|色散(?=\s*\d)|放大(?=\s*\d+%)/g,'光效数值')
   .replace(/(?:特效|光源|光效|光线|光斑|效果)(?:逐渐|慢慢|渐渐)?淡[入出]/g,'光效动画')
}
const byMode=(text:string):Ease|undefined=>/匀速|线性/.test(text)?undefined:/保持型|阶跃/.test(text)?'hold':/缓入(?!缓出)/.test(text)?[0,.33]:/缓出/.test(text)&&!/缓入缓出/.test(text)?[.67,1]:[0,1]
function tune(x:Optic,chunk:string,len:number,preset:boolean,pre:string){
 const knobs=controls(x.kind),size=knobs.length,keys=x.keys??={},last=len-1
 const set=(i:number,n:number)=>{
    if(!Number.isFinite(n))return
    x.v[i]=clamp(n,knobs[i][2],knobs[i][3])
    delete keys[i]
 }
 const curve=(i:number,v:number[])=>{
    if(len<2){set(i,v.at(-1)!);return}
    if(v.length>len)v=v.slice(0,len)
    const ease=byMode(chunk)
    keys[i]=v.map((n,j)=>({f:Math.round(j*last/(v.length-1)),v:clamp(n,knobs[i][2],knobs[i][3]),ease}))
 }
 const match=chunk.match(/^\s*(\d+(?:\.\d+)?)\s*%/)||pre.match(/(\d+(?:\.\d+)?)\s*%的?\s*$/)
 if(match)set(0,+match[1])
 else if(/轻微|适量|一点点|少许|轻度/.test(pre+chunk))set(0,Math.round(x.v[0]*.4))
 const get=(label:string)=>new RegExp('(?:'+label+')(?:值|调整|调|设置|改|设|为|到|至|成|[:：=]|\\s)*(?:从|由)?\\s*'+numeric+'(?:\\s*(?:%|px|度|°|倍|hz))?(?:\\s*(?:变化|增强|减弱|增加|移动|缩小|增大|降低|渐变|缓动|升|降|移|变|调|→)*(?:至|到|→)\\s*'+numeric+')?','i').exec(chunk)
 for(const [i,k] of knobs.entries()){
    if(preset&&i>0)continue
    const label=x.kind==='shockwave'&&k[0]==='持续时间'?'持续时间|持续|时长':k[0].replace(' ','\\s*')
    const re=i===0?'混合(?:量|比例|度)?|特效浓度'+(preset||!knobs.some(k=>k[0]==='强度')?'|强度':''):i===3&&k[0]==='强度'?'强度|亮度':label
    const m=get(re)
    if(m){if(m[2]!=null)curve(i,[+m[1],+m[2]]);else set(i,+m[1])}
 }
 const mask=/椭圆|圆形区域/.test(chunk)?1:/矩形|方形区域/.test(chunk)?2:0
 if(/整幅画面|清除区域|取消局部/.test(chunk))x.local=0
 else if(mask)x.local=(/区域外|外部|外侧|反向|圆外|形外/.test(chunk)?-mask:mask) as Optic['local']
 const raw=pathPair.exec(chunk)
 const named=travel.exec(chunk)
 const short=trip.exec(chunk)?.[0]
 if(!preset&&optical[x.kind].pos){
   const points=raw?[[+raw[1],+raw[2]],[+raw[3],+raw[4]]]:named?[coordinates(named[1]),coordinates(named[2])]:short?[coordinates(short.replace(/^(?:从|自)/,'')[0]),coordinates(short.at(-1)!)]:undefined
   if(points){
      curve(1,points.map(p=>p[0]));curve(2,points.map(p=>p[1]))
   }else{
      const a=point.exec(chunk),b=place.exec(chunk)
      const at=a?[+a[1],+a[2]]:b?coordinates(b[1]):undefined
      if(at){set(1,at[0]);set(2,at[1])}
   }
 }
 const rise=/渐强|逐渐增强|逐渐变强|由弱到强|由淡到浓|渐显|光效淡入|特效淡入/.test(chunk)
 const fall=/渐弱|逐渐减弱|逐渐变弱|由强到弱|由浓到淡|渐隐|光效淡出|特效淡出/.test(chunk)
 if(/闪现|闪一下|脉冲|先强后弱|先增强后减弱/.test(chunk)||rise&&fall)curve(0,[0,x.v[0],0])
 else if(rise)curve(0,[0,x.v[0]])
 else if(fall)curve(0,[x.v[0],0])
 if(/(?:取消|删除|清空|清除|移除)(?:特效|全部|所有)?(?:动画|关键帧)/.test(chunk))x.keys=undefined
 if(x.keys&&!Object.keys(x.keys).length)delete x.keys
 if(x.colors.length&&!preset){
   const names=chunk.match(/#[A-Fa-f0-9]{6}\b/g)
   if(names)for(let i=0;i<Math.min(x.colors.length,names.length);i++)x.colors[i]=names[i]
   else for(const [pattern,col] of [['暖金|金色','#ffd276'],['冷蓝|冰蓝|蓝色','#6fc6ff'],['红色','#ff584a'],['紫色','#c398ff'],['青色','#5decd6'],['白色','#ffffff']])if(new RegExp(pattern).test(chunk+pre)){x.colors[0]=col;break}
 }
}
export function opticsPatch(c:Clip,text:string,fps:number){
 if(c.type!=='video')return
 const hits=[...text.matchAll(optNames)]
 const removeAll=clear.test(text)
 if(!hits.length&&!removeAll)return
 let list:Optic[]=removeAll?[]:structuredClone(c.optics||[])
 for(const [idx,hit] of hits.entries()){
   const preset=options.get(hit[0].toLowerCase())!
   const spec=preset.impact
   const len=spec?.group==='冲击'?Math.min(c.len,Math.round(spec.seconds*fps)):c.len
   const row=spec?{effects:impactEffects(spec.id,len,fps)}:preset
   const pre=text.slice(0,hit.index!).split(/[，,。；;、\n]|然后|以及|并且|再/).at(-1)||''
   const stop=hits[idx+1]?.index??text.length
   const chunk=text.slice(hit.index!+hit[0].length,stop).replace(/(?:并|再|同时|然后|还要|另)?(?:添加|加上|去掉|移除|删除|清除|关闭|叠加|旁路|禁用|启用|打开|取消|加)(?:一个|一点)?\s*$/,'')
   const remove=all.test(pre)&&!/(?:动画|关键帧)/.test(pre)||/^(?:效果)?(?:删除|去掉|移除)(?!动画|关键帧)/.test(chunk)
   const bypass=/旁路|暂时关闭|关闭|绕过|禁用/.test(pre)||/^(?:效果)?(?:旁路|关闭|绕过|禁用)/.test(chunk)
   const reset=/重置|恢复默认/.test(pre)
   for(const original of row.effects){
     const index=list.findIndex(x=>x.kind===original.kind)
     if(remove){list=list.filter(x=>x.kind!==original.kind);continue}
     if(bypass){if(index>=0)list[index].off=true;continue}
     const old=index>=0&&!reset&&row.effects.length===1&&!/再叠一层|多叠一层/.test(pre)
     const item=old?list[index]:structuredClone(original)
     delete item.off
     tune(item,chunk,c.len,row.effects.length>1,pre)
     if(index>=0)list.splice(index,1,item);else list.push(item)
     const position=list.indexOf(item)
     if(/移到最前|放到最前|放在前面|置顶|移到第一/.test(chunk))list.unshift(...list.splice(position,1))
     else if(/移到最后|放到最后|放在最后|置底/.test(chunk))list.push(...list.splice(position,1))
   }
 }
 assert(list.length<=opticalLimit,'镜头特效超过单段上限，请减少组合或先移除旧效果。')
 assert(validOptics(list,c.len),'部分特效参数超出可用范围')
 return list
}
