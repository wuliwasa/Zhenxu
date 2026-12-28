import {active,clamp,end,findClip,lengthOf,type Clip,type Sequence,type Project} from './model'

/** Visible editing decisions. No model messages, access tokens or executable commands. */
export const journalRoutes={
 direct:'外部直剪',delegate:'外部委托',assistant:'内置助手',service:'授权模型',recovery:'回放恢复'
} as const
export type EditRoute=keyof typeof journalRoutes
export const recordStates={running:'记录中',done:'已完成',interrupted:'上次中断',cancelled:'已取消',error:'未完成',preview:'仅预演',rejected:'未提交'} as const
export type RunState=keyof typeof recordStates
export const stepKinds={
 start:'起点',edit:'修改',assemble:'组接',adjust:'调整',check:'复核',repair:'返工',
 draft:'预演',undo:'撤销',save:'提交',deliver:'交付',note:'批注',restore:'恢复'
} as const
export type StepKind=keyof typeof stepKinds
export type ReviewStep={
 kind:StepKind;title:string;why:string;time:number;revision?:number;frame:number;frames:number;fps:number;w:number;h:number;
 tracks:number;clips:number;name:string;branch:number;previous:number;notes:string[];picture?:boolean;waiting?:boolean;missed?:boolean
}
export type RunCard={
 id:string;project:string;session:string;source:EditRoute;subject:string;start:number;end:number;count:number;
 state:RunState;before:number;after?:number;model?:string;turns:number;title:string;error?:string;job?:string;wantPhotos?:number
}
export type ModelUse={time:number;images:number;input?:number;output?:number;ms:number;ok:boolean;model:string;remote:boolean}
export type Activity={time:number;text:string;picture?:string}
export const activities:Record<string,string>={
 screen:'逐镜核对字幕与画面',
 status:'读取工程状态',script:'核对工程剧本',styles:'查看内置模板',media:'查看授权素材',music:'查找配乐',search:'查询素材索引',timeline:'核对时间线',frame:'抽查画面',contact:'浏览多帧小样',transcribe:'本机提取对白',edit:'直接提交剪辑',
 recut:'局部重剪方案',note:'记录审片批注',simulate:'预演剪辑',audit:'检查工程',conform:'逐帧验版',export:'导出成片',output:'回看实际成片',report:'获取复检结果',
 plan:'预读委托',agent:'委托本机助手',undo:'撤销上次编辑',job:'查看任务',cancel:'取消任务'
}
export type RunDetail={
 card:RunCard;origin?:string;brief:string;steps:ReviewStep[];requests:ModelUse[];scope:string[];log:Activity[]
}
export type VisualTrack={name:string;type:string;off:boolean;changed?:boolean;clips:{start:number;len:number;label:string;id:string;changed:boolean;muted:boolean}[]}
export type EditFrame={
 scene?:Sequence;offline?:string;tracks:VisualTrack[];changes:string[];count:number;thumb?:string;
 positions:{f:number;label:string}[];before:number;luts?:Project['luts']
}
export type PointOptions={title:string;why?:string;notes?:string[];kind:StepKind;at?:number;branch?:number;revision?:number;previous?:number;onlyChanged?:boolean}
export type BeginOptions={source:EditRoute;subject?:string;session?:string;job?:string;title:string;brief?:string;scope?:string[];model?:string;frame?:number}
export const opTitles:Record<string,string>={
 add:'添加片段',text:'添加文字',move:'移动片段',trim:'修剪片段',split:'分割片段',slip:'滑移选段',speed:'调整速度',
 delete:'删除片段',set:'修改属性',key:'设置关键帧',extract:'分离声音',audioCut:'错位剪辑',transition:'添加转场',
 unjoin:'解除转场',track:'调整轨道',copy:'复制片段',group:'片段编组',replace:'替换素材',newTrack:'新增轨道',
 newSequence:'新建时间线',duplicateSequence:'复制时间线',activate:'切换时间线',marker:'新增标记',mark:'更新标记',unmark:'移除标记'
}
export function recLabel(input:unknown,max=480){
 return String(input??'').replace(/[\x00-\x08\x0B-\x1F\x7F]+/g,' ').replace(/\bBearer\s+\S+|\bsk-[a-zA-Z0-9_-]{10,}|(?:api[-_]?key|access[-_]?token|password|密钥)\s*[:=：]\s*[\w.\/+-]+/ig,'[已隐藏]')
   .replace(/\bhttps?:\/\/[^\s）<]+/gi,'[服务地址]').replace(/\b[a-z]:[\\/][^\r\n]*/gi,'[本机文件]').slice(0,max)
}
export function frameSpot(s:Sequence,f?:number){
 return clamp(Math.round(Number.isFinite(f)?f!:0),0,Math.max(0,lengthOf(s)-1))
}
export function clipSpot(c:Clip){
 return c.start+clamp(Math.round((c.len-1)*.35),0,Math.max(0,Math.min(c.len-1,45)))
}
const titles:Record<string,string>={
  db:'音量',scale:'缩放',speed:'速度',rotation:'旋转',text:'文字',muted:'静音',hidden:'隐藏',opacity:'不透明度',x:'水平位置',y:'垂直位置',
  audioIn:'声音淡入',audioOut:'声音淡出',fadeIn:'淡入',fadeOut:'淡出',crop:'裁切',rig:'运镜',mask:'蒙版',keyer:'抠像',grade:'调色',
  saturation:'饱和度',hue:'色相',brightness:'亮度',contrast:'对比度',blur:'模糊',effects:'特效',optics:'光效',mix:'混音',rack:'效果器',automation:'音轨自动化',
  blend:'混合方式',fit:'适配',style:'样式',kinetic:'逐字动效',keys:'关键帧',caption:'字幕',inFx:'入场',outFx:'出场',name:'名称',roto:'轮廓',steady:'防抖',shutter:'运动模糊'
}
const valueOf=(k:string,v:any)=>{
 if(typeof v==='boolean')return v?'开启':'关闭'
 if(typeof v==='string')return '「'+recLabel(v,26).replace(/\s+/g,' ')+'」'
 if(typeof v!=='number')return ''
 const pct=['scale','saturation','x','y','opacity'].includes(k)
 return String(Math.round(v*(pct?10000:100))/100)+(pct?'%':k==='db'?' dB':k==='speed'?'×':['rotation','hue'].includes(k)?'°':['audioIn','audioOut','fadeIn','fadeOut'].includes(k)?' 帧':'')
}
export function describeOp(s:Sequence,cmd:Record<string,any>,last?:string){
 const id=cmd.id||cmd.ids?.[0]||cmd.track
 const target=id==='$last'?last:id
 const clip=target&&findClip(s,target)?.c
 const track=s.tracks.find(t=>t.id===target)
 const title=opTitles[cmd.op]||'编辑片段',count=cmd.ids?.length>1?' ('+cmd.ids.length+' 段)':''
 const label=recLabel(clip?.text||clip?.name||track?.name,32)
 const prefix=label?label+' · ':''
 switch(cmd.op){
  case 'text':return '添加'+(cmd.caption?'字幕':'标题')+'「'+recLabel(cmd.text,36)+'」'
  case 'accent':return '分层镜头 · '+label+' · '+cmd.len+' 帧'
  case 'adjustment':return '调整层 · '+recLabel(cmd.patch?.name||'画面效果',40)
  case 'add':return '添加'+(clip?.type==='audio'?'声音':'画面')+(label?' · '+label:'')
  case 'set':case 'track':case 'key':{
    const k=Object.keys(cmd.patch||{}).filter(k=>Object.hasOwn(titles,k))
    if(!k.length)return prefix+title+count
    const values=k.slice(0,2).map(key=>{
       const x=cmd.op==='key'?cmd.patch[key]:(clip||track)?.[key]
       return titles[key]+(valueOf(key,x)?' '+valueOf(key,x):'')
    })
    return (cmd.op==='key'?'关键帧 · ':'')+(k[0]==='text'?(clip?.caption?'修改字幕':'修改标题')+' · '+valueOf('text',clip?.text):prefix+values.join('，'))+count
  }
  case 'speed':return prefix+'速度 '+valueOf('speed',clip?.speed)
  case 'trim':return prefix+'修剪为 '+clip?.len+' 帧'
  case 'move':return prefix+'移动至 F'+clip?.start
  case 'transition':return '添加转场 · '+(cmd.frames??0)+' 帧'
  case 'newSequence':case 'duplicateSequence':case 'activate':return title+' · '+s.name
  default:return label?title+' · '+label+count:title
 }
}
export function opSpot(s:Sequence,item:Record<string,any>,last?:string){
 const id=item.id||item.ids?.[0]||item.track
 const target=id==='$last'?last:id
 const clip=target&&findClip(s,target)?.c||s.tracks.find(t=>t.id===target)?.clips[0]
 const right=item.right&&findClip(s,item.right)?.c
 if(right)return Math.max(0,right.start)
 if(item.op==='move'&&clip)return clip.start
 if(item.op==='trim'&&clip)return item.start!=null?clip.start:end(clip)-1
 if(item.op==='split'&&Number.isSafeInteger(item.frame))return item.frame
 if(Number.isSafeInteger(item.frame))return item.frame
 const start=Number.isSafeInteger(item.start)?item.start:clip?.start
 if(start==null)return s.marks.find(m=>m.id===target)?.frame
 const len=Number.isSafeInteger(item.len)?item.len:(Number.isSafeInteger(item.end)?item.end-start:clip?.len||1)
 if(item.patch?.fadeOut)return start+Math.max(0,len-1-Math.floor(item.patch.fadeOut/2))
 if(item.patch?.fadeIn)return start+Math.max(0,Math.floor(item.patch.fadeIn/2))
 return start+Math.max(0,Math.min(35,Math.floor(len*.35)))
}
export function changeSpot(s:Sequence,old?:Sequence){
 const mark=s.marks.find(m=>!old?.marks.some(q=>q.id===m.id||q.text===m.text&&q.frame===m.frame))
 let focus:number|undefined
 const match=new Map(old?.tracks.flatMap(t=>t.clips.map(c=>[c.id,c] as const)))
 for(const [i,t] of s.tracks.entries()){
   const prev=old?.tracks[i+old.tracks.length-s.tracks.length]
   for(const [j,c] of t.clips.entries()){
     const a=match.get(c.id)||(prev?.type===t.type?prev.clips[j]:undefined)
     if(!a)return clipSpot(c)
     if(a.start!==c.start||a.len!==c.len||a.asset!==c.asset||a.offset!==c.offset)return clipSpot(c)
     if(focus==null){
       const where=(v:Clip)=>JSON.stringify({...v,id:undefined,group:undefined})
       if(where(c)!==where(a))focus=clipSpot(c)
     }
   }
 }
 return focus??mark?.frame??Math.max(0,Math.min(30,Math.floor(lengthOf(s)/3)))
}
export function atSameTime(time:number,from:number,to:ReviewStep){
 return clamp(Math.round(time*to.fps/from),0,Math.max(0,to.frames-1))
}
