
import {opticHint} from './optic-command'
import {assemblyIntent} from './impact-command'
import {wantsSpatial,spaceHint} from '../core/space-intent'
import {faceIntent} from '../core/face-intent'
import {scenesRequest} from '../core/scenes'
import {steadyRequest} from '../core/steady'
import {layoutIntent} from '../core/layout-intent'
import {gestureHint} from './gesture'
import {artHint} from './art-command'
import {trimHint} from './precision'
import {insertCommand} from './rack'
import {JobSpec,Sequence,lengthOf,ratioSizes,clamp} from '../core/model'
export const labels={story:'剧情剪辑',mix:'智能混剪',talk:'口播精剪',shorts:'长片切片',subtitles:'对白字幕',edit:'局部修改',audit:'审片',repair:'审片与复修',auto:'自由任务'}
const digit='零一二三四五六七八九'
export function numberCN(v=''){
 if(!v)return 0
 v=v.replaceAll('两','二').replaceAll('〇','零')
 if(Number.isFinite(+v))return +v
 if(v==='半')return .5
 if(!/[十百千]/.test(v))return Number([...v].map(d=>digit.indexOf(d)).join(''))||0
 let sum=0,n=0
 for(const ch of v){
  const b=({千:1000,百:100,十:10} as Record<string,number>)[ch]
  if(b){sum+=(n||1)*b;n=0}else n=Math.max(0,digit.indexOf(ch))
 }
 return sum+n
}
export function numeric(v:string){
 return v.normalize('NFKC').replace(/([零〇一二三四五六七八九十两百千]+)(?=\s*(?:秒|分(?!比)|小时|帧|倍|条|段|个|处|份|镜|度|路|轨|版|集|层|张|分贝))/g,x=>String(numberCN(x))).replace(/半(?:个)?小时/g,'30分钟').replace(/半分钟/g,'30秒').replace(/半秒/g,'0.5秒')
}
export const cleanPrompt=(s:string)=>s.replace(/[“「『"‘']([^”」』"’'\n]*)[”」』"’']/g,'「」')
/** Keep title contents and negative clauses out of imperative matching. */
export function instructions(raw:string){
 const n=numeric(cleanPrompt(raw)).replace(/(?:不(?:要|用)?|别)(?:变调|变音|改变(?:原声)?音高|升调|降调)/g,'保持音高').replace(/(?:不(?:要|用|需要)?|别)(?:保留|留)?原声(?!不变|不要动|不动)/g,'关闭原声')
 return n.replace(/(?:切勿|请勿|不得|禁止|避免|不要|不用|不需(?:要)?|不必|不准|(?<![识分特个区类差])别|无需|不可以|不能|不许|不(?=压|缩短|收紧|精简|去除|删|改|加|做|剪|调|切|开|变(?!调|音)|用|放大|缩小|翻转|旋转|静音|降噪|拉远|推近|移除|去掉))(?:(?![。！；，,、\n]|但是|只需|只要|改为|只把|只给|改用|仅需).)*/g,' ')
}
export function durationOf(prompt:string,editing=false){
 const text=numeric(cleanPrompt(prompt))
 const time=/(\d+(?:\.\d+)?)\s*(小时|分半(?:钟)?|分钟?(?!贝|辨率)|秒钟?|s(?:ec)?\b)/ig
 let best=0,score=-10
 for(const m of text.matchAll(time)){
   const at=m.index!,before=text.slice(Math.max(0,at-13),at),after=text.slice(at+m[0].length)
   let total=Number(m[1])*(m[2]==='小时'?3600:m[2].startsWith('分')?60:1)+(m[2].includes('半')?30:0)
   const parts=after.match(/^\s*(?:零|0)?(\d+(?:\.\d+)?)\s*秒/)
   if(parts&&m[2].startsWith('分'))total+=Number(parts[1])
   if(/^分钟/.test(m[2])&&/^\s*半/.test(after))total+=30
   const hrs=after.match(/^\s*(\d+)\s*分(?:钟)?(?:\s*(\d+)\s*秒)?/)
   if(hrs&&m[2]==='小时')total+=Number(hrs[1])*60+Number(hrs[2]||0)
   let priority=/(?:时长|总长|全长|剪成|剪到|每条|每段|目标|控制在|压到|做成|成片|约|不超过|长度)\s*(?:约|为|到|在)?\s*$/.test(before)?5:0
   if(/(?:淡入|淡出|转场|定格|停顿|镜头|开头|片头|片尾|结尾|留白|预留|前|后|第|从|切点|节奏|持续|标题|空镜|补镜|每个|每次|每隔|每处|每镜)\s*(?:各|约|为|到|在)?\s*$/.test(before)||/^\s*(?:的)?(?:转场|淡入|淡出|定格|停顿|片头|片尾|切换|切一刀|一换|一切|左右一)/.test(after))priority=editing?1:-3
   if(priority>score&&total>0){score=priority;best=total}
 }
 return score<0?0:best
}
export function secondsNear(text:string,key:RegExp,def:number){
 const n=numeric(text),match=n.match(key)
 if(!match)return def
 const units=/^(?:时间|时长|约|为|至|到|各|持续|设置|是|用|\s)*(\d+(?:\.\d+)?)\s*(?:秒|s)/i
 const a=n.slice(match.index!+match[0].length).match(units)
 const b=n.slice(0,match.index).match(/(\d+(?:\.\d+)?)\s*(?:秒|s)\s*的?\s*$/i)
 return Number(a?.[1]??b?.[1]??def)
}
export const meshWords=/(?:木偶|网格)(?:局部)?(?:动画|变形|形变|摇摆|摆动|飘动|呼吸)/
export const subjectWords=/沿用选区|沿用上次的?选区|(?:物体|物件|物品|物件跟踪|物体跟踪|目标|商品|选区)抠[图像]|抠(?:取|出)(?!人(?:像|物|形|，|。|$)|主体)(?:「」|[\u3400-\u9fff])|(?:提取|分离|抠出)(?:画面中的?)?(?:物体|物件|目标)|跟踪抠像|(?:跟踪|选中|保留|圈出|只把|单独给|给|把)\s*(?:画面中的?)?\s*「」.{0,18}(?:马赛克|打码|虚化|模糊|去色|变成黑白|发光|压暗|补背景|修补|擦除|纯色覆盖|移除)|(?:跟踪|物体|目标|物件)(?:虚化|去色|马赛克|打码|移除|消除|修补|擦除|轮廓发光)(?!人脸)|(?:擦除|移除|消除|抹去|去除)\s*(?:画面中的?)?\s*「」.{0,16}(?:修补|补上?背景|填补|补齐)|(?:擦除|移除|消除|抹去|去除)\s*(?:画面中的?)?(?:物体|物件|目标)(?!抠)/
export const noMovie=/别(?:给我)?导出|不(?:要|需要|必|用|允许|可以|能|许|准)?(?:自动|另外|再|给我)?(?:导出|出片|输出成片|生成成片)|(?:无需|禁止|请勿|暂缓|暂不|先别)(?:自动)?(?:导出|出片|交片)|(?:只|仅)(?:给我|给|生成|需要|需|做|要|保留|保存|交付|交|留|出|提交|改|修改|写入|提供)?(?:一个|一份|一条|可编辑的?|本机|本地|原|新|工程的)?(?:时间线|工程(?:文件|副本)?)(?:即可|就行|就好)?(?:$|[，。,\s；;！→])/
export function parseGoal(job:JobSpec,s:Sequence){
 const text=numeric(cleanPrompt(job.prompt.trim())),positive=instructions(job.prompt.trim()),hasClip=!!lengthOf(s)
 let mode=job.mode
 const make=/导演剪辑|导演模式|导演式剪辑|剪成|剪一|生成一|整理成|混剪|剪出|剪辑成|新剪|做成|集锦|长片切片|分成|根据剧本|按剧本|配画面|旁白配画|配音配图|(?:根据|使用|按|保留)(?:完整)?(?:旁白|录音|配音|解说)(?:$|配|剪|加|选|铺|制|匹|，|。|、|,)/.test(assemblyIntent(positive))
 const readingOnly=job.readingOnly===true||hasClip&&!make&&/(?:只|仅)(?:需要|要|帮我|用)?(?:修|整理|校对|优化|修复|修正|处理)(?:一下|下)?(?:当前|原有)?字幕(?:[，。！、,\s]|断句|闪空|位置|阅读|安全区|$)/.test(positive)&&!/翻译|换字|改字|改成|改为|样式|字体|字号|高亮|双语/.test(text)
 const fix=/精剪复审|返工|修复|修正|修好|复修|修一遍|自动修|检查并修|修补/.test(positive)&&!/不要修|不修|仅检查|只审/.test(text)
 const paired=/横竖|竖横|横[版屏]?.{0,6}竖[版屏]|竖[版屏]?.{0,6}横[版屏]|9\s*:\s*16.{0,8}16\s*:\s*9|16\s*:\s*9.{0,8}9\s*:\s*16/.test(positive)
 if(mode==='auto'){
   if(hasClip&&!make&&/仅(?:需|做)?检查|只(?:需|做)?(?:审片|检查)|仅审片|只标记/.test(text)&&/频谱|底噪|电流声|齿音|网格变形|人声分离|分离人声|提取人声|对白降噪|4轨分离|分轨前/.test(text))mode='audit'
   else if(hasClip&&!make&&opticHint(positive)&&!/只检查|仅检查|只审片|仅审片|不改动|不修改/.test(text))mode='edit'
   else if(hasClip&&!make&&meshWords.test(positive)&&!/只检查|只审片|不修改|不改动/.test(text))mode='edit'
   else if(hasClip&&!make&&/声部分轨|频谱修音|频谱降噪|频谱处理|频谱编辑|频谱修复|恢复修音前|减轻齿音|电流声|学习底噪/.test(positive)&&!/仅检查|只检查|只审片|仅审片|不改动/.test(text))mode='edit'
   else if(hasClip&&!make&&(spaceHint(positive)||wantsSpatial(positive)&&!/检查|审片|不做改动|不修改|沿用原|保持原声/.test(text)))mode='edit'
   else if(hasClip&&!make&&layoutIntent(positive,!!job.selected?.length))mode='edit'
   else if(hasClip&&!make&&faceIntent(positive))mode='edit'
   else if(hasClip&&scenesRequest.test(positive)&&(!make||/场景分成|镜头分成|按切点分成/.test(positive))&&!/成\s*\d+\s*条/.test(positive))mode='edit'
   else if(hasClip&&!make&&(subjectWords.test(positive)||/抠[取出]/.test(positive)))mode='edit'
   else if(hasClip&&!make&&(fix||readingOnly))mode='repair'
   else if(/审片|检查成片|找问题|检查时间线|复检|检查一遍|直接导出/.test(text)&&hasClip&&!make)mode='audit'
   else if(hasClip&&!make&&(artHint(positive)||gestureHint(positive)||steadyRequest.test(positive)))mode='edit'
   else if(/(?:识别|转写|生成|添加|做|加上|加|打上)(?:中文|中英|自动|对白|语音|一轨|一条)?字幕/.test(positive)&&hasClip&&!make&&!/剪掉|去停顿|口播精剪/.test(text))mode='subtitles'
   else if(hasClip&&!make&&(paired||trimHint.test(positive)||insertCommand.test(positive)||/第\s*\d+\s*(?:镜|个镜|帧|秒|条音轨)|(?:音轨|人声|配乐|音乐|音效).{0,12}(?:分贝|db|静音|避让|声像|压低|推子|提高|降低|高通|压缩|低频|高频)|最后一个镜头|首镜|控制层|空对象|表达式|(?:音频|声音|音量|音轨|人声|音乐|低频|高频)(?:驱动|联动|响应)|(?:随|跟随|跟着|随着)(?:人声|声音|低频|配乐|音轨|音乐).{0,10}(?:跳动|缩放|起伏|律动)|图层联动|图层同步|图层一起|运镜|分层相机|视差镜头|滑动变焦|定格|静帧|选中|压短停顿|缩短停顿|去停顿|删掉|删除|去掉|清空|清除|移除|裁掉|剪掉|剪去|取消|第\s*\d+\s*(?:个)?镜头|第.{1,4}段|倒放|反向播放|正向播放|正放|倒着放|逆向播放|恢复原速|清除变速|子弹时间|光流|不变调|音高|补帧|帧混合|重复帧|逐渐加速|逐渐减速|卡点|踩点|按节奏切|对齐鼓点|对齐节拍|跟随鼓点|节拍标记|节奏标记|打节奏点|智能构图|智能裁切|跟随主体|主体居中|跟踪主体|快慢快|曲线变速|缩放|放大|缩小|音量|翻转|倒数|改为|改成|打标|加标记|切一刀|替换|裁掉|倍速|快放|慢放|淡入|淡出|标题|加文字|音频分离|分离音频|提前入声|声音提前|声音延后|J\s*[切剪]|L\s*[切剪]|转场|变速|特效|调整层|调节层|遮罩|调色|明度|饱和度|色轮|色相|白平衡|色彩|统一颜色|匹配颜色|色调|阴影偏|高光偏|绿幕|蓝幕|抠绿|抠蓝|抠像|去溢色|色度键|亮度键|抠黑底|抠白底|抠图|抠出|提取人像|提取人物|去除背景|只保留人像|仅保留人物|蒙版|跟踪轮廓|黑白|滤镜|暗角|发光|辉光|柔光晕染|反相|畸变|色散|浮雕|海报化|虚化|模糊|快门角度|运动拖影|马赛克|胶片|颗粒|锐化|扫描线|降噪|人声增强|静音|旋转|缓慢推进|拉远|逐字|键入|推近|淡化|补画面|填满|画幅|横版|竖版|横屏|竖屏|原声关闭|透明度/i.test(text)))mode='edit'
   else if(hasClip&&!make&&/(?:当前|现有|本条|这条)?(?:时间线|工程|序列|版本)?(?:直接)?(?:导出|输出|出片|交付成片|交付母版)|(?:做|出|交)(?:一份|个|一个)?(?:ProRes|HEVC|母版|审片版)/i.test(positive))mode='audit'
   else if(/导演剪辑|导演模式|导演式剪辑/.test(positive))mode=/剧情|漫画|漫剧|剧本|故事|情绪|叙事/.test(positive)?'story':'mix'
   else if(/切片|分成\s*(?:[2-9]|1[0-2])\s*条|剪(?:成|出)?\s*(?:[2-9]|1[0-2])\s*条|精彩片段/.test(text))mode='shorts'
   else if(/口播|访谈|对谈|停顿|口误|演讲|重说|旁白|解说/.test(text))mode='talk'
   else if(/剧情|故事|漫剧|分镜|剧本|情绪|叙事/.test(text))mode='story'
   else mode='mix'
 }
 const target=(mode==='edit'?durationOf(positive,true):job.target||durationOf(text))||0
 const count=job.count||Number(text.match(/(\d+)\s*条/)?.[1])||3
 const automatic=paired?'pair':/竖[版屏]|9\s*:\s*16/.test(positive)?'9:16':/横[版屏]|16\s*:\s*9/.test(positive)?'16:9':/方[形版]|1\s*:\s*1/.test(positive)?'1:1':/4\s*:\s*5/.test(positive)?'4:5':/4\s*:\s*3/.test(positive)?'4:3':''
 const choice=job.ratio&&(job.ratio==='pair'||Object.hasOwn(ratioSizes,job.ratio))?job.ratio:automatic
 const ratio=choice==='pair'?'16:9':choice
 const protect=/只(?:把|对)?画面(?:做)?(?:倒放|变速)|只(?:倒放|变速)画面|原声保留原样|原声不(?:要)?动|声音不变(?!调|音)|别动(?:原声|音轨)|不改(?:音轨|声音)|保持原声|原声原样|不处理(?:原声|声音)/.test(text)
 const normalize=protect||/不(?:用|要)?(?:统一|调整)响度/.test(text)?undefined:job.normalize||(/响度|音量统一|统一音量/.test(text)?-(Number(text.match(/-?(14|16|18|23)\s*(?:LUFS|分贝)/i)?.[1])||16):undefined)
 return {...job,mode,...(mode==='repair'&&readingOnly?{readingOnly:true,autoFrame:false}:{}),normalize:mode==='repair'&&readingOnly?undefined:normalize,protect,paired:choice==='pair',target:clamp(target,0,7200),count:clamp(Math.round(count),1,12),ratio,
    tighter:/保留(?:全部|自然|原有|完整)?停顿|不剪停顿/.test(text)?false:job.tighter,
    captions:!/不(?:需要|要|用)?(?:添加|加|带|生成)?字幕|无字幕|去掉字幕/.test(text)&&(mode==='subtitles'||job.captions===true||/字幕/.test(text)||job.captions!==false&&['talk','shorts','story'].includes(mode)),
    export:!noMovie.test(text)&&(job.export??/导出|出片|交片|输出成片|交付母版|交付成片/.test(positive))}
}
export type Goal=ReturnType<typeof parseGoal>
