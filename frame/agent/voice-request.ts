import {type Project,type Sequence,end,assert} from '../core/model'
import {type CueMethod,cameras,readyForVoices,defaultsForCameras,program,masterLane,voiceSettings,cueMethods} from '../core/voice-cut'
import {type Goal,cleanPrompt,instructions,numberCN} from './intents'
import {reviewRounds} from './review-guard'

const common=/共同起点|统一起点|同一(?:个)?起点|从零对齐|从头对齐|同时开录|同步开录|已(?:经)?(?:同起|对齐)|起点一致/
export const byStart=(raw:string)=>common.test(instructions(raw))
function clean(raw:string){
 return instructions(raw).replace(/([零〇一二三四五六七八九十两百]+)(?=\s*(?:号|机|台|道|通道)|$|[，。；,、\s])/g,n=>String(numberCN(n)))
   .replace(/(机位|相机|音轨|音流|话筒|轨道|机)\s*([零〇一二三四五六七八九十两]+)(?![零〇一二三四五六七八九十两])/g,(_,x,n)=>x+numberCN(n))
}
export function voiceRequest(raw:string){
 const t=clean(raw)
 const cue=/(?:发言(?:人|者)?|说话(?:人|者)?|讲话(?:人|者)?|话筒|麦克风|麦克|左(?:右|、右)声道|左右分录|声道|口型|嘴型|嘴部|对话|对谈|谁在说|谁开口)/
 return /(?:对话|发言|访谈|播客|对谈|话筒|声音跟随|跟人|说话人|口型)导播|谁(?:在)?(?:说话|讲话|发言|开口|说)(?:就)?(?:切|拍|跟|给|转)/.test(t)
      ||cue.test(t)&&/(?:切|换|轮换|切换|选择|自动跟|跟随|导播|切到|对准)(?:摄像)?(?:发言人|讲话人|说话人|人脸|主讲人|讲话者|机位|镜头|发言者|说话者|发言)|(?:机位|镜头)跟随|多机位导播|自动导播/.test(t)
}
export function modeFor(raw:string):CueMethod{
 const t=clean(raw)
 if(/左右(?:声道|分录|分轨|音轨)|立体声分录|双声道分录|一人一侧/.test(t))return 'split'
 if(/仅(?:按|靠|看)?(?:嘴|口)型|(?:按|靠|看|使用|用)(?:嘴|口)型|口型(?:导播|优先|辅助)|嘴型导播/.test(t))return 'face'
 if(/(?:近讲|话筒|分轨|每人|独立|分录|麦克风|麦克|领夹麦|分声道)|音轨\s*\d|[Aa]\s*\d|[左右]声道/.test(t)||/(?:不|不要|不用|不看|不分析|不靠|关闭|禁用|禁止|避免|不要分析)(?:看|用)?(?:面部|脸部|人脸|画面|嘴型|口型)/.test(cleanPrompt(raw)))return 'mics'
 return 'auto'
}
export function wideFor(raw:string){
 const t=clean(raw)
 const set=t.match(/(?:(?:机位|相机|摄像机)\s*(\d+)|第?\s*(\d+)\s*(?:号|台)?\s*(?:机位|相机|摄像机|机|号机)?)\s*(?:是|保留|设|用|用作|作为|作|当|做|当作|指定为|设置为|留作|设为|做为|为|拍)?\s*(?:全景|远景|双人景|双人镜头|全场|大全景)/)
 const alt=t.match(/(?:全景|远景|双人景|双人镜头|全场)(?:机位)?\s*(?:是|为|用|设|选|选用|指定|指定为|设为|留给|切到|使用)?\s*(?:机位|相机|摄像机|第)?\s*(\d+)(?![\d.]|\s*(?:秒|帧))/)
 const n=set?.[1]||set?.[2]||alt?.[1]
 return n?Number(n):0
}
export const newCameras=(s:Sequence,raw:string)=>!readyForVoices(s)||/重新(?:建立|做|创建|同步|对齐)|新建多机位|从素材(?:库)?(?:建立|同步|开始|对齐)/.test(clean(raw))
export function describeVoices(s:Sequence,raw:string){
 const fresh=newCameras(s,raw),wide=wideFor(raw),mode=modeFor(raw)
 return [fresh?byStart(raw)?'按共同起点建立机位':'按波形建立机位':'当前同步节目',cueMethods[mode],...(wide?['机位 '+wide+' 作全景']:[])].join(' · ')
}
export function direction(p:Project,s:Sequence,goal:Goal,fresh=false){
 const raw=goal.prompt,t=clean(raw),denied=cleanPrompt(raw)
 const wide=wideFor(raw),mode=modeFor(raw)
 const q=defaultsForCameras(p,s,mode,wide)
 const seconds=(re:RegExp,def:number)=>{const n=t.match(re)?.[1];return n!=null?Number(n):def}
 q.min=seconds(/(?:最短(?:镜头|停留|镜长|时长)?|(?:镜头|每镜|每个镜头|每次)(?:时长)?(?:不短于|不低于|至少|最少|最短|最短停留|保持))\s*(?:为|设为|不少于|至少|保持|停留|保留|持续)?\s*([\d.]+)\s*秒/,q.min)
 q.open=seconds(/(?:开场|开头|片头)(?:用|留|保持|切)?\s*(?:全景|双人景|远景)\s*(?:保持|停留|保留)?\s*([\d.]+)\s*秒/,0)
 q.pause=seconds(/(?:停顿(?:达到|超过|阈值|全景)?|静默|无人(?:说话|发言)|冷场)\s*(?:为|设为|超过|达到)?\s*([\d.]+)\s*秒/,q.pause)
 q.gate=seconds(/(?:电平差|音量差|门槛|判定差|差值)(?:为|设为|至少)?\s*([\d.]+)\s*(?:dB|分贝)/i,q.gate)
 const delay=t.match(/(?:切点|切镜|切换|切机位|切入)?\s*(提前|提早|延迟|延后|推后|滞后|晚)\s*([+-]?[\d.]+)\s*(帧|秒)/)
 if(delay)q.lead=Math.round(+delay[2]*(delay[3]==='秒'?s.fps:1))*(delay[1].startsWith('提')?1:-1)
 if(/不提前|不要提前|零提前/.test(denied))q.lead=0
 if(/(?:不|别|禁止)(?:要|用)?(?:在)?(?:停顿|静默)(?:时)?(?:切|回|用)|(?:停顿|静默)(?:时)?(?:别|不)(?:要)?(?:切|用|回)/.test(denied))q.pause=0
 q.overlap=!/(?:重叠|抢话|同时(?:说话|发言)|多人(?:说话|发言))(?:时)?(?:别|不)(?:要)?(?:切|回|用)|(?:不|别|无需)(?:要|用)?(?:在)?(?:抢话|重叠|同时说话|同时发言)(?:时)?切/.test(denied)
 q.rescue=reviewRounds(goal)>0&&!/保留黑(?:场|屏|帧)|黑(?:场|屏|帧)(?:不动|不改|保留)|不(?:改|替换|处理)黑/.test(denied)
 if(/交换(?:左右)?声道|调换左右|左右(?:对调|交换|调换|互换)/.test(t)&&mode==='split')q.mics.forEach(m=>{if(m.channel>=0)m.channel=1-m.channel})
 for(const part of t.split(/[，,。；;、\n]/)){
   const req=part.match(/(?:(?:机位|相机)\s*(\d+)|(?:第)?\s*(\d+)\s*(?:号|台)?(?:机位|机|相机))\s*(?:指定|使用|对应|绑定|接|配|用|听|选|跟随|对|取|分配|接入|[:：=]|来自|跟|增益|补偿)/)
   if(!req)continue
   const angle=Number(req[1]||req[2]),m=q.mics.find(v=>v.angle===angle)
   assert(m,'机位 '+angle+' 不存在，请检查编号。')
   if(angle===wide)continue
   const lane=part.match(/(?:音轨|录音轨|话筒|轨道|麦克风|[Aa])\s*(\d+)|第\s*(\d+)\s*(?:路|条|轨)(?:音轨|录音|话筒|声音)?/)
   const stream=part.match(/音流\s*(\d+)|第\s*(\d+)\s*音流/)
   const ch=part.match(/([左右])(?:侧|声道|通道|耳)|声道\s*(\d+)|第\s*(\d+)\s*声道/)
   const gain=part.match(/(?:增益|补偿|增加|提高|降低)\s*([+\-]?[\d.]+)\s*(?:dB|分贝)/i)
   if(lane){m.lane=Number(lane[1]||lane[2])-1;assert(m.lane>=0,'音轨编号从 1 开始。')}
   else if(/主录音|主音轨/.test(part))m.lane=masterLane(s)
   else if(/原声|机内录音/.test(part))m.lane=-1
   if(stream)m.stream=Number(stream[1]||stream[2])-1
   if(ch)m.channel=ch[1]?ch[1]==='左'?0:1:Number(ch[2]||ch[3])-1
   if(gain)m.trim=+gain[1]*(gain[0].startsWith('降低')?-1:1)
 }
 if(fresh&&goal.range)throw Error('先建立同步时间线，再指定节目入出点导播。')
 if(!fresh){
    let scope=goal.range
    if(goal.selected?.length){
       const ids=new Set(goal.selected)
       const rows=program(s)!.clips.filter(c=>ids.has(c.id)).sort((a,b)=>a.start-b.start)
       assert(rows.length===ids.size&&rows.every((c,i)=>!i||end(rows[i-1])===c.start),'请在节目轨选择相连的镜头，或清空选择后对整条节目导播。')
       scope=[Math.max(rows[0].start,scope?.[0]||0),Math.min(end(rows.at(-1)!),scope?.[1]??Infinity)]
    }
    if(scope)q.range=scope
 }
 voiceSettings(p,s,q)
 return q
}
