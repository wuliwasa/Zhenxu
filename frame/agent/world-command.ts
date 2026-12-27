
import {matchFont} from '../core/fonts'
import type {PlateReel} from '../core/plate-clips'
import {applyScreens,plateRequest} from './plate-command'
import {type Asset,assert,clamp} from '../core/model'
import {checkWorld,key3d,worldSize,worldLimits,type Thing,type World,type WorldResult,type CameraKey,type LightKey,type NodeKey,type Surface3D} from '../core/world'
import {newThing,finish,finishes,sequences3,startWorld} from '../core/world-kit'
import {cleanPrompt,instructions,numeric} from './intents'
import {particlesFor,sceneParticle} from './field-agent'
import {camera3d} from '../core/world-kit'
import {hasWorld} from './world-hint'
import {decodeRegistration,type RegisterRequest} from './registration-command'
export type SceneRequest={words:string;registration?:RegisterRequest;reel?:boolean;gallery?:number;particles?:number;alone?:boolean;phrase?:string;revise:boolean;preset:number;duration?:number;frames?:number;front?:string;material?:number;keepCrop:boolean;forceFit:boolean}
const tints:Record<string,string>={红:'#f74b33',蓝:'#4373ff',黄:'#f7c619',白:'#fffcf4',青:'#37eed3',粉:'#f496c7',紫:'#915adb',绿:'#73d989',橙:'#ff6722',黑:'#191d24'}
export function decodeScene(raw:string):SceneRequest|undefined{
 if(!hasWorld(raw))return
 const original=numeric(cleanPrompt(raw)).replace(/\s/g,'')
 if(/不改动|仅(?:做)?检查|只(?:做)?检查|只审片|只标记|不修改/.test(original))return
 const words=instructions(raw).replace(/\s/g,'')
 const reel=/(?:按|用|把|将|从)(?:时间线(?:上|中|里的)?)?(?:所选|选中|选定)(?:的)?(?:片段|视频|镜头|素材)(?:的)?(?:时间|时长|原时间|起点|创建|合成|做成|制作|生成|做|建|转|变|搭|制成)|沿用(?:所选|选中)?片段时间|依照片段时间/.test(words)
 const revise=!reel&&!/^(?:(?:先|请|再|在|片头|片尾|开头|结尾|第\d+秒))*?(?:叠加|添加|加|创建|做|生成|新建|制作)/.test(words)&&/(?:修改|重做|替换|调整|重调|重设|编辑|更新|重写|更换)(?:原有|这段|已有|当前|现有|原来的?|上一个?|刚才的?|选中|所选|选好|这条|图层|的|时间线上?的?)*(?:第\d+个?)?(?:立体|三维|3d)|(?:三维|3d|立体).{0,20}(?:文字改|片名改|标题改|改成|改为|改回|换成|换为|更换|修改|改字|重新打光|调成)|(?:已有|选中|所选|当前|上次|现有|刚才|原来的?|刚生成).{0,6}(?:立体字|立体标题|三维(?:影像|画屏|相册|粒子|标题|文字|字|片名|合成|图层|场景|模型|片头|动画)|3d(?:标题|文字|合成|模型|场景|片头|图层))/i.test(words)
 if(/(?:移除|清除|删除|删掉|取消|去掉|撤下).{0,6}(?:立体|三维|3d)/i.test(words))throw Error('要移除三维片段，请指定并选中该片段，使用“删除选中片段”。')
 if(/(?:剪成|剪一条|组片|顺序拼接|依次拼接|混剪|剪出|插入模板|新剪|剪去|抠像|调低原声|变速|频谱修音|人声分离|人声分轨|分离人声|对白降噪|四轨分离|网格变形|视频防抖|添加转场|翻译字幕)/.test(words))throw Error('三维合成和其他剪辑请用 → 分成两步，例如“按顺序拼接 → 片头添加三维标题「启程」持续 2 秒”。')
 const texts=[...raw.matchAll(/[“「『"‘']([^”」』"’'\n]*)[”」』"’']/g)].map(v=>v[1].trim())
 assert(texts.length<=1,'每步三维要求只填写一段引号内的标题，可用 → 分步处理多个标题。')
 const phrase=texts[0]?.replace(/\\n/g,'\n')
 if(texts.length)assert(phrase&&phrase.length<=180&&phrase.split('\n').length<=12,'请输入 1 至 180 字的三维标题，最多 12 行。')
 const registration=decodeRegistration(words,phrase)
 const gallery=plateRequest(words,revise)
 if(gallery!=null&&phrase&&!revise)throw Error('可先添加三维画屏，再用 → 添加立体字。')
 const particles=particlesFor(words)
 const alone=gallery==null&&particles!==undefined&&!revise&&!phrase&&!/展台|立体字|三维字|立体标题|三维标题|三维片名/.test(words)
 if(alone&&(particles===7||particles===8))throw Error('请用引号写出需要聚散的文字，或选择已有三维合成。')
 let preset=sequences3.findIndex(v=>words.includes(v))
 if((alone||gallery!=null)&&preset<0)preset=1
 if(!revise&&preset<0){
    if(/(?:三维|3d)(?:模型|场景|展台|展示|标识|物体|动画)/i.test(words)&&!phrase){
       assert(!/导入|加载|读取|文件|glb|obj/i.test(words),'请在三维合成视窗导入本机模型，再选择时间线上的三维片段交给助手调整。')
       preset=/展台/.test(words)?2:/标识/.test(words)?4:1
    }else preset=/片尾/.test(words)?6:0
 }
 if(registration){
    assert(gallery==null&&particles==null,'请先完成平面跟踪，再从三维合成添加画屏或粒子。')
    preset=phrase?0:1
 }
 if([0,5,6].includes(preset)&&!revise&&!registration)assert(phrase,'请用引号写出立体字的内容，例如“加三维片名「星海」持续 3 秒”。')
 if(!revise&&phrase&&![0,5,6].includes(preset))throw Error('该三维装置不含文字。需要同时叠字时，请再加一步“加三维标题「文字」”。')
 const material=finishes.findIndex(a=>words.includes(a[0]))
 const surface=material>=0?material:/金色|黄金|鎏金|金属金|金字/.test(words)?0:/银色|银字|银白/.test(words)?1:/金属/.test(words)?9:undefined
 const mainTint=words.replace(/(?:出生颜色|起始颜色|粒子颜色|中段颜色|中间颜色|尾段颜色|结束颜色)(?:为|设为|改成|改为|=|:|：)?#[\da-f]{6}/ig,'')
 const front=mainTint.match(/#[\da-f]{6}/i)?.[0]||tints[words.match(/([红蓝黄白绿紫粉橙黑])色(?!背景|底色|底板|地面|主光|灯)/)?.[1]||'']
 const short=words.replace(/(?:画屏起点|素材起点|取样起点|粒子时长|运动时长|寿命|粒子延时|发射延时)(?:调整为|改为|改成|调至|调到|设为|为|到|=|:|：)?[+-]?\d+(?:\.\d+)?秒/g,'').replace(/(?:从|在)?(?:第)?\d+(?:\.\d+)?(?:秒钟?|帧)?(?:到|至|~|—|-)(?:第)?\d+(?:\.\d+)?(?:秒钟?|帧)/g,'').replace(/(?:第|在|从)\d+(?:\.\d+)?(?:帧|秒钟?)(?:处|开始)?/g,'')
 const hit=/(\d+(?:\.\d+)?)(秒|帧|s\b)/i.exec(short)
 if(hit)assert(+hit[1]>0,'三维动画的时长需要大于零。')
 return {words,preset,registration,reel:reel&&gallery!=null,gallery,revise:registration?false:revise,phrase,particles,alone,duration:hit&&hit[2]!=='帧'?+hit[1]:undefined,frames:hit&&hit[2]==='帧'?Math.round(+hit[1]):undefined,material:surface,front,keepCrop:/允许(?:贴边|出框|裁切)|局部特写|保持构图|保留(?:布局|构图)|满屏特写/.test(original),forceFit:/完整(?:入画|显示|可见)|适配画布|修复裁切|重新构图|避免裁切/.test(original)}
}
const parse=(text:string,label:string)=>{
 const value=new RegExp('(?:'+label+')(?:设为|设成|改为|改成|调整为|调整到|调成|调到|调至|到|为|是|:|=)?([+-]?\\d+(?:\\.\\d+)?)','i').exec(text)
 return value?+value[1]:undefined
}
const limited=(value:number|undefined,name:string,min:number,max:number)=>{
 if(value==null)return
 assert(Number.isFinite(value)&&value>=min&&value<=max,name+' 需要在 '+min+' 到 '+max+' 之间')
 return value
}
const lightText=(words:string)=>words.replace(/(快门|光圈|强度)(角度|半径)?/g,'$1')

export function composeScene(request:SceneRequest,w:number,h:number,fps:number,frames:number,previous?:World,images:Asset[]=[],reel?:PlateReel){
 const t=lightText(request.words).replace(/粒子自转|随机自转/g,'粒子角速度')
 const size=worldSize(w,h)
 assert(frames>=1&&frames<=18000,'单段三维合成需要 1 到 18000 帧。')
 const d=previous?structuredClone(previous):startWorld(size.w,size.h,fps,frames,request.preset,request.phrase)
 const old=JSON.stringify(d)
 const screen=request.gallery!=null?applyScreens(d,request.words,request.gallery,images,!!previous,reel):undefined
 if(request.alone){d.nodes=[];d.camera=[camera3d()];d.name='三维粒子'}
 if(request.particles!=null){
   const cloud=sceneParticle(d,request.particles,request.words,!!previous)
   if(request.alone)d.name='三维粒子 · '+cloud.name
 }
 const last=d.frames-1
 const rank=parse(t,'第(?=\\d+(?:个|号)?(?:节点|物体|模型))')
 const eligible=d.nodes.filter(n=>n.kind!=='empty')
 const target=screen?screen:rank?eligible[rank-1]:/模型/.test(t)&&!request.phrase?eligible.find(q=>q.kind==='model'):eligible.find(q=>q.kind==='text')||eligible.find(q=>q.kind==='model'||q.kind==='knot')||eligible[0]
 assert(target,'没有找到要调整的三维节点。')
 const scale=limited(parse(t,'(?:节点|主体|文字|整体|标题)?缩放|(?:放大|缩小)(?:至|为|到)'),'缩放百分比',.1,5000)
 const fontSize=limited(parse(t,'字号|字高'),'字号',1,6000)
 const depth=limited(parse(t,'厚度|挤出深度|挤出'),'厚度',.05,18000)
 const bevel=limited(parse(t,'倒角'),'倒角',0,96)
 const angle=limited(parse(t,'(?:物体|文字|标题|模型|绕Y轴|自)?旋转|自转')??(/旋转一圈|转1圈|转一圈/.test(t)?360:undefined),'旋转角度',-36000,36000)
 const opacity=limited(parse(t,'不透明度'),'不透明度',1,100)
 const paint={...target.material}
 if(request.material!=null)Object.assign(paint,finish(request.material))
 if(request.front)paint.front=request.front
 for(const [k,label,max] of [['glow','自发光',8],['rough','粗糙度',1],['metal','金属度',1],['clear','清漆',1]] as const){
   const v=limited(parse(t,label),label,k==='rough'?.015:0,max)
   if(v!=null)paint[k]=v
 }
 if(/线框/.test(t))paint.wire=!/关(?:掉|闭)线框/.test(t)
 if(JSON.stringify(paint)!==JSON.stringify(target.material)){
   target.material=paint
   if(target.file)target.file.paint=true
 }
 if(/保留模型原材质|恢复(?:模型)?原(?:始)?材质/.test(t)&&target.file)target.file.paint=false
 if(request.phrase||fontSize||bevel!=null){
    assert(target.text,'所选节点没有可替换的立体字。请指定文字节点，或另加一段三维标题。')
 }
 if(target.text){
    const letter=target.text
    const family=matchFont(t)?.family||(/黑体/.test(t)?'SimHei':/楷体/.test(t)?'KaiTi':/宋体/.test(t)?'SimSun':/微软雅黑/.test(t)?'Microsoft YaHei UI':undefined)
    if(request.phrase&&request.phrase!==letter.text){
       letter.text=request.phrase;letter.paths=undefined
       target.name=request.phrase.split('\n')[0].trim().slice(0,62)||'立体字'
       const k=Math.max(1,...letter.text.split('\n').map(v=>v.replace(/[^\x00-\xff]/g,'--').length/2))
       const fit=Math.min(840*d.w/d.h/k,790/(1+(letter.text.split('\n').length-1)*letter.leading))
       if(letter.size>fit){target.d*=fit/letter.size;letter.size=Math.max(1,fit)}
    }
    if(family&&letter.family!==family){letter.family=family;letter.paths=undefined}
    if(/粗体|加粗|细体/.test(t)){letter.bold=!/细体/.test(t);letter.paths=undefined}
    if(fontSize!=null)letter.size=fontSize
    if(bevel!=null)letter.bevel=bevel
    if(request.phrase)d.name='立体字 · '+target.name.slice(0,46)
 }
 if(depth!=null)target.d=depth
 if(angle!=null){
    const first=target.keys[0]
    target.keys=key3d([first],{...first,f:last,ry:first.ry+angle})
 }
 if(scale!=null||opacity!=null)target.keys=target.keys.map(k=>({...k,scale:scale!=null?scale/100:k.scale,opacity:opacity!=null?opacity/100:k.opacity}))
 const offset=(parse(t,'右移|向右移动')||0)-(parse(t,'左移|向左移动')||0)
 const rise=(parse(t,'上移|向上移动')||0)-(parse(t,'下移|向下移动')||0)
 if(offset||rise)target.keys=target.keys.map(k=>({...k,x:k.x+offset,y:k.y+rise}))
 if(target.locked&&previous)assert(JSON.stringify(target)===JSON.stringify(previous.nodes.find(q=>q.id===target.id)),'该三维节点已锁定，未修改。')
 const initial=d.camera[0]
 if(/固定镜头|相机静止|固定相机/.test(t))d.camera=[{...initial,f:0}]
 const cameraText=screen?t.replace(/弧幕环绕/g,'曲面屏'):t
 const spin=limited(parse(cameraText,'(?:相机|镜头)?(?:环绕|环拍|绕拍)')??(/(?:镜头|相机)?(?:环绕|环拍|绕拍)/.test(cameraText)?36:undefined),'相机环绕角',-36000,36000)
 const move=/推近|推进|推入|靠近/.test(t)?.8:/拉远|拉开|后退/.test(t)?1.3:1
 if(spin!=null||move!==1){
    const a={...initial,f:0,...(spin==null?{}:{yaw:-spin*.5})}
    d.camera=key3d([a],{...a,f:last,distance:initial.distance*move,...(spin==null?{}:{yaw:spin*.5})})
 }
 const params:Partial<CameraKey>={}
 const focus=/景深|离焦|大光圈/.test(t)&&!/关闭景深|去掉景深/.test(t)
 for(const [key,name,def] of [['lens','焦距',undefined],['pitch','俯仰',undefined],['focus','对焦距离|焦点距离',undefined],['iris','光圈',/关闭景深/.test(t)?0:focus?22:undefined],['roll','横滚',undefined],['distance','相机距离',undefined]] as const){
    const [lo,hi]=worldLimits[key]
    const value=limited(parse(t,name)??def,name,lo,hi)
    if(value!=null)params[key]=value
 }
 if(Object.keys(params).length)d.camera=d.camera.map(k=>({...k,...params}))
 const exposure=limited(parse(t,'曝光'),'曝光',.01,10)
 if(exposure!=null)d.exposure=exposure
 const lamp=d.lights[0],intensity=limited(parse(t,'主光(?:强度)?|灯光强度'),'主光强度',0,60)
 if(intensity!=null||/扫光|光线扫过|冷光|暖光/.test(t)){
    assert(lamp,'所选场景没有灯光。')
    if(intensity!=null)lamp.keys=lamp.keys.map(k=>({...k,intensity}))
    if(/冷光/.test(t))lamp.color='#98caff'
    if(/暖光/.test(t))lamp.color='#ffcc91'
    if(/扫光|光线扫过/.test(t)){
        const a={...lamp.keys[0],f:0,x:-1350}
        lamp.keys=key3d([a],{...a,f:last,x:1350})
    }
 }
 if(/透明背景|透明底|透底/.test(t))d.transparent=true
 if(/(?:纯黑|黑色|深色|白色|纯白)(?:背景|底)|黑底|白底|不透明背景|实色背景/.test(t)){
    d.transparent=false;d.bg=/白色背景|纯白|白底/.test(t)?'#ffffff':/黑色|黑底|纯黑/.test(t)?'#000000':'#0b1320'
 }
 if(/地面阴影|地面投影|接收阴影|接触阴影/.test(t)){d.ground='shadow';d.floor=-Math.max(130,(target.text?.size||450)/2+40)}
 if(/实体地面/.test(t))d.ground='solid'
 if(/关(?:掉|闭)地面|去掉地面/.test(t))d.ground='off'
 d.shutter=limited(parse(t,'快门'),'快门角度',0,720)??(/关闭运动模糊|去掉运动模糊/.test(t)?0:/运动模糊|快门模糊/.test(t)?180:d.shutter)
 d.samples=parse(t,'采样')??(t.match(/(\d+)次采样/)?.[1]?Number(t.match(/(\d+)次采样/)![1]):d.camera.some(q=>q.iris)||d.shutter?Math.max(8,d.samples):d.samples)
 if(previous&&JSON.stringify(d)===old&&!request.forceFit&&!request.registration)throw Error('请写明要修改的文字、材质、灯光或镜头参数，当前场景尚未变化。')
 checkWorld(d)
 return d
}

export function gradeScene(d:World,measure:WorldResult,request:SceneRequest){
 const active=measure.checks.filter(k=>k.coverage>.00015)
 const mixed=!!measure.solidChecks?.length
 const only=d.nodes.filter(q=>!q.off&&q.kind!=='empty').every(q=>q.field)
 const body=mixed?measure.solidChecks!.filter(k=>k.coverage>.00015):active
 const blank=!active.length||mixed&&!body.length
 // Full-frame effects must not shrink the title to fit a falling flake.
 const clipped=only?0:body.filter(k=>k.edges>=2).length
 const allow=request.keepCrop||!request.forceFit&&d.nodes.some(q=>q.locked||q.kind==='plane')
 const darkness=body.length?Math.max(...body.map(k=>k.brightness)):0
 const low=!!body.length&&!allow&&darkness<.045&&d.nodes.some(q=>q.text)&&!/黑色|炭黑|暗调|剪影|暗色/.test(request.words)
 const issues=[blank?'全部样帧未见主体':'',clipped?'主体碰到画边 '+clipped+' 帧':'',low?'文字亮度偏低':''].filter(Boolean)
 const fix=!allow&&!only&&(blank||clipped>0||low)
 const detail=mixed?' · 隐去粒子另查主体 '+body.length+' 帧':only?' · 粒子允许触边':''
 return {blank,clipped,low,fix,summary:'抽查 '+measure.checks.length+' 帧，可见 '+active.length+' 帧'+detail+(issues.length?' · '+issues.join('，'):only?'':'，未见整体消失或触边')}
}
export function reframeScene(d:World,report:ReturnType<typeof gradeScene>,round:number){
 const out=structuredClone(d)
 if(report.blank||report.clipped){
    const titles=out.nodes.filter(q=>!q.locked&&q.kind==='text'&&q.text)
    const fit=titles.map(node=>{
       const t=node.text!
       const len=Math.max(1,...t.text.split('\n').map(q=>q.replace(/[^\x00-\xff]/g,'--').length/2))
       const w=t.size*len,h=t.size*(1+(t.text.split('\n').length-1)*t.leading)
       return Math.min(...node.keys.map(k=>Math.min(810/(h*k.scale),820*out.w/out.h/(w*k.scale))))
    })
    const scale=Math.max(.001,Math.min(round===0?.77:.58,...fit))
    for(const n of out.nodes)if(!n.parent&&!n.locked){
       n.keys=n.keys.map(k=>({...k,x:k.x*scale,y:k.y*scale,z:k.z*scale,scale:clamp(k.scale*scale,.001,50)}))
    }
    if(report.blank||round>0)out.camera=out.camera.map(q=>({...q,x:0,y:0,z:0,distance:Math.max(1920,q.distance)}))
 }
 if(report.low){out.exposure=Math.min(9,out.exposure*1.9+.5);out.studio=Math.max(out.studio,1.5)}
 checkWorld(out,true)
 return out
}
