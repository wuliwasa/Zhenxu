import {assert,clamp} from '../core/model'
import {type Channel,type Method,type Spectrum,type Span,fullZone,blankSpectrum,operations,sides,toSamples} from '../core/spectral'
import {instructions} from './intents'

export const spectralMarker='频谱修音'
const undo=/(?:撤销|取消|关闭|去掉|移除|清除|撤下)(?:全部|所有|这次|本次|上次|原有|之前|片段的?)?(?:的)?频谱(?:修音|降噪|处理|编辑|修复)|(?:恢复|还原|找回|换回)(?:频谱)?修音前的?(?:声音|原声|音频|版本)/
const fix=/频谱(?:修音|降噪|消噪|处理|清理|编辑|修复|增强|去噪|选区|衰减|增益|削减|去除|减轻)|(?:学习|采集|采样|消除|去除|去掉|消减|压低|减轻|削弱|降低)底噪|底噪(?:消减|采样|学习)|(?:去掉|去除|消除|消减|削弱|减轻|滤除|压低|消掉|压制|去)\s*(?:\d+\s*(?:Hz|赫兹)\s*的?)?(?:电流声|电源声|工频谐波|嗡嗡声)|(?:消除|压低|削弱|减轻|修复|压制|降低|消减)齿音|(?:去除|消减|消除|压低|滤除)\s*(?:50|60)\s*(?:Hz|赫兹)\s*(?:工频)?谐波/i
const clean=/学习|底噪|降噪|去噪|消噪|去除噪声|消除噪声|清理噪音/
const hum=/电流声|电源声|谐波|嗡嗡声|工频/
const ess=/齿音/
const gain=/增益|衰减|频段|频带|削弱|降低|压低|提高|提升|加强|增加|调高|削减|减弱/
const up=/提高|增加|调高|增强|提升|加强|上调|\+\s*\d/
const manual=/(?:手动|手选|采集|采样|取样|作为|用作|选取).{0,16}(?:底噪|噪声样本)|底噪(?:样本|采样|取样)/
const time=/(\d+(?:\.\d+)?)\s*(?:秒钟?|s)?\s*(?:到|至|~|—|–|-)\s*(?:第)?\s*(\d+(?:\.\d+)?)\s*(?:秒钟?|s\b)/i
const freq=/(\d+(?:\.\d+)?)\s*(k?hz|千赫兹?|赫兹)?\s*(?:到|至|~|—|–|-)\s*(\d+(?:\.\d+)?)\s*(k?hz|千赫兹?|赫兹)/i
const level=/([+-]?\d+(?:\.\d+)?)\s*(?:分贝|dB)(?!FS)/i
const chan=/左声道|右声道|中间声道|中置声道|侧面声道|侧声道|双声道|两声道/
const scope=/(?:第\s*\d+\s*(?:条|个|路)?音轨|音轨\s*\d+|(?:配乐|人声|对白|旁白|配音|原声|音效|环境声|音乐)轨道?)/
const band=(n:string,u:string)=>+n*(/^k|^千/i.test(u)?1000:1)
const toSide=(v:string):Channel=>/左/.test(v)?'left':/右/.test(v)?'right':/中/.test(v)?'center':/侧/.test(v)?'width':'both'
type Interval=[number,number]
type Adjustment={op:Method;side:Channel;db?:number;band?:Interval;mains?:50|60;gentle:boolean}
export type SoundTask={restore:boolean;clean:string;steps:Adjustment[];region?:Interval;noise?:Interval;timeline:boolean;lane?:string;all:boolean}
const once=(v:string,re:RegExp,msg:string)=>{
 const m=v.match(new RegExp(re.source,re.flags+'g'))
 assert(!m||m.length<2,'同一次频谱修音请只指定一个'+msg)
 return v.match(re)
}
const interval=(m:RegExpMatchArray):Interval=>{
 const lo=+m[1],hi=+m[2]
 assert(lo>=0&&hi>lo&&hi<=864000,'请核对修音选区的起止秒数')
 return [lo,hi]
}
export function frequencyTask(raw:string):SoundTask|undefined{
 const text=instructions(raw)
 if(!undo.test(text)&&!fix.test(text)||/仅(?:需|做)?检查|只(?:需|做)?(?:审片|检查)|仅审片|保持原样|不做改动|先不修改|只标记|不修改/.test(raw))return
 const restore=undo.test(text)
 const quotes:string[]=[]
 const split=raw.replace(/[“「『"‘']([^”」』"’'\n]*)[”」』"’']/g,q=>'〔'+(quotes.push(q)-1)+'〕').split(/[，；。！\n,;!]+/)
 const parts=split.map(v=>instructions(v).trim())
 const used=parts.map(v=>{
   if(fix.test(v)||undo.test(v))return true
   if(!v||/音量|推子|音频效果链|混响|避让|响度|LUFS/i.test(v))return false
   if(freq.test(v)||time.test(v)&&!/画面|镜头|标题|裁剪|切一刀|调色|转场|放大|字幕|剪掉|缩小|变速|模糊/.test(v))return true
   if(/学习底噪|底噪采样|底噪消减|去齿音|去电流声|自动降噪|自动去噪|电源谐波|工频谐波/.test(v))return true
   return /^(?:并|再|然后|只|仅|用|处理|把|第|片段内|从|在|\s)*(?:底噪|消减|降噪|去噪|齿音|工频|电流声|增益|衰减|压低|提高|降低|提升|减轻|增强|削减|增加|调低|调高|双声道|左声道|右声道|中间声道|侧面声道|[+-]?\d+(?:\.\d+)?\s*(?:分贝|dB))(?!画面|片段音量|音量|推子|亮度|饱和度|清晰度|对比度|曝光|人声)/i.test(v)
 })
 const chunks=parts.filter((_,i)=>used[i]),allText=chunks.join('，')
 if(!allText)return
 const lane=allText.match(scope)?.[0].replace(/\s/g,'')
 const all=/全片|全部|整条|所有片段|全部声音/.test(allText)
 const timeline=/时间线|序列时间/.test(allText)
 const marked=chunks.filter(v=>manual.test(v)&&time.test(v))
 assert(marked.length<=1,'一次只能选择一段底噪样本')
 const noise=marked.length?interval(marked[0].match(time)!):undefined
 if(noise)assert(noise[1]-noise[0]<=12&&noise[1]-noise[0]>=.05,'底噪样本时长请设置在 0.05 到 12 秒之间')
 const target=chunks.filter(v=>!marked.includes(v)).join('，')
 const regionMatch=once(target,time,'时间范围'),region=regionMatch?interval(regionMatch):undefined
 const side=toSide(once(allText,chan,'声道位置')?.[0]||'')
 const both=allText.match(freq),tone=!both&&allText.match(/(\d+(?:\.\d+)?)\s*(k?hz|千赫兹?|赫兹)/i)
 let hz:Interval|undefined
 if(both){
    hz=[band(both[1],both[2]||both[4]),band(both[3],both[4])]
    assert(hz[0]>=0&&hz[1]>hz[0]&&hz[1]<=24000,'修音频段须在 0 到 24000 Hz 内，低频在前')
 }else if(tone&&!hum.test(allText)){
    const h=band(tone[1],tone[2])
    assert(h>0&&h<24000,'指定的频率须在 0 到 24000 Hz 内')
    hz=[Math.max(0,h-Math.max(6,h*.045)),Math.min(24000,h+Math.max(6,h*.045))]
 }
 const levels=chunks.filter(v=>level.test(v))
 const steps:Adjustment[]=[]
 const add=(op:Method,token:RegExp)=>{
    const here=chunks.find(x=>token.test(x)&&level.test(x))||(levels.length===1&&!/齿音|底噪|电流声|谐波|降噪/.test(levels[0])?levels[0]:'')
    const input=here.match(level)
    const amount=input?Number(input[1]):undefined
    const db=amount===undefined?undefined:op==='gain'&&up.test(allText)?Math.abs(amount):-Math.abs(amount)
    if(db!=null)assert(db!==0&&db>=-90&&db<=18,'频谱增益范围是 -90 到 +18 dB，请指定非零值')
    const item:Adjustment={op,side,db,band:hz,gentle:/轻微|少量|温和|轻柔|稍微|一点点/.test(allText)}
    if(op==='hum'){
       assert(!tone||[50,60].includes(band(tone[1],tone[2])),'工频谐波请选择 50 或 60 Hz')
       item.mains=tone&&band(tone[1],tone[2])===60?60:50
    }
    steps.push(item)
 }
 if(!restore){
    if(hum.test(allText))add('hum',hum)
    if(clean.test(allText))add('clean',clean)
    if(ess.test(allText))add('ess',ess)
    if(!steps.length)add(hz||gain.test(allText)||level.test(allText)?'gain':'clean',/./)
 }
 if(restore)assert(!region&&!hz&&!levels.length,'恢复原声会撤销整段修音。局部撤销请在频谱修音窗口调整处理记录。')
 if(steps.length>1&&levels.length===1&&!/齿音|底噪|电流声|谐波|降噪/.test(levels[0]))throw Error('请把分贝数紧跟在需要调整的修音步骤后面')
 if(steps.some(x=>x.op==='gain'&&!x.db&&up.test(allText)))steps[0].db=3
 // Sound parameters never reach picture, rack, clip-volume or time-range parsers.
 let placed=false
 const rest=split.map((v,i)=>{
   if(!used[i])return v
   let remaining=parts[i]
   if(/〔\d+〕/.test(remaining))return v.replace(fix,spectralMarker)
   remaining=remaining.replace(undo,'').replace(fix,'').replace(freq,'').replace(time,'').replace(level,'').replace(chan,'').replace(scope,'')
      .replace(/(?:\d+(?:\.\d+)?\s*(?:k?hz|千赫兹?|赫兹))|功率|电流声|电源声|工频|谐波|齿音|底噪|噪声样本|消减|削减|削弱|压制|降噪|修音|手动取样|自动学习|减轻|去噪|消噪|频谱|增益|衰减/gi,'')
   if(!/剪成|混剪|剪一|剪出|出片|导出|交付|字幕|特效|画面|放大|缩小|淡入|淡出|标题|时长|剪掉|横版|竖版|横屏|竖屏|口播|剧情|切片|台词|检查|复检|调色|倒放|速度|变速/.test(remaining)){
     remaining=remaining.match(/(?:倒数)?第\s*\d+(?:(?:和|与|、|到|至|~|-|—)(?:第)?\s*\d+)*\s*(?:个)?(?:镜头|片段|镜|段)|选中(?:片段|镜头)?|所选(?:片段|镜头)?|全片|所有片段|全部片段|整条时间线/g)?.join('')||''
   }
   if(placed)return remaining
   placed=true
   return remaining+spectralMarker
 }).filter(x=>x.trim()).join('，').replace(/〔(\d+)〕/g,(_,i)=>quotes[+i]??'')
 return {restore,clean:rest||spectralMarker,steps,region,noise,lane,timeline,all}
}
export const describeTask=(x:SoundTask)=>x.restore?'恢复修音前原声':x.steps.map(z=>operations[z.op]+(z.mains?' '+z.mains+' Hz':'')+(z.band?' '+z.band.map(h=>+h.toFixed(1)).join('–')+' Hz':'')+(z.side==='both'?'':' · '+sides[z.side])+(z.db==null?'':' '+z.db+' dB')).join('、')
export function makeSoundPlan(x:SoundTask,range:Span,speed:number,start:number,prior?:Spectrum,limit?:Interval){
 const resolve=([a,b]:Interval):Span=>{
   const time=(at:number)=>range.a+toSamples((at-(x.timeline?start:0))*speed)
   return {a:Math.max(range.a,time(a)),b:Math.min(range.b,time(b))}
 }
 const part=x.region?resolve(x.region):{...range}
 if(limit){
   part.a=Math.max(part.a,range.a+toSamples((limit[0]-start)*speed))
   part.b=Math.min(part.b,range.a+toSamples((limit[1]-start)*speed))
 }
 if(part.a>=part.b)return
 const plan=structuredClone(prior||blankSpectrum())
 if(!prior){
   if(x.steps.some(z=>z.op==='hum'||z.band&&z.band[1]-z.band[0]<240))plan.size=8192
   else if(x.steps.some(z=>z.op==='clean'||z.band))plan.size=4096
 }
 if(x.steps.some(v=>v.op==='clean')){
    if(x.noise){
       const sample=resolve(x.noise)
       assert(sample.b-sample.a>=2400&&sample.b-sample.a<=12*48000,'指定的底噪样本超出可学习范围')
       assert(!prior?.zones.some(z=>z.op==='clean'&&!z.off),'该片段已有底噪处理，请在修音窗口改采样，或先恢复原声。')
       plan.print={...sample,auto:false}
    }else if(!plan.print)plan.print={a:part.a,b:Math.min(part.b,part.a+48000*12),auto:true}
    if(plan.print.b-plan.print.a<Math.min(2400,plan.size))return
 }
 for(const v of x.steps){
   const z=fullZone(v.op,part.a,part.b)
   if(v.band)[z.lo,z.hi]=v.band
   z.side=v.side
   if(v.mains)z.mains=v.mains
   if(v.db!=null)z.db=v.db
   else if(v.gentle)z.db*=.5
   if(v.op==='hum')z.edge=0
   plan.zones.push(z)
 }
 return plan
}
