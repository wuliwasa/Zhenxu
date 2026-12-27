
import {type Region,type Point,type Review,validRegion,region} from './review'
import {type Sequence,type Project,active,mediaBy,lengthOf,assert,sequence,makeClip,mainTrack,type Asset,clamp,tc} from './model'

export type ReturnList={job:string;selected:number[];filter:string;at:number}
export type Scope='all'|'inside'|'outside'
export type CompareSpec={
 id:string;sequence:string;revision:number
 asset?:string;baseline?:number;at:number;stop:number;shift:number
 short:number;deep:boolean;subs:boolean;epsilon:number;minimum:number;scope:Scope;area:Region;lag:number
}
export type Measure={x:number;y:number;pixels:number;fraction:number;peak:number;mean:number;plane:0|1|2;box:Region}
export type Difference=Measure&{at:number;start:number;end:number;code:'local'|'wide'|'timing'|'missing';shift:number;confidence:number}
export type ChartBin={at:number;peak:number;fraction:number;count:number;shift:number}
export type ScanResult={checked:number;flagged:number;offsets:number;peak:number;maxMean:number;bins:ChartBin[];runs:number;items:Difference[]}
export type Comparison=ScanResult&{spec:CompareSpec;cw:number;ch:number;w:number;h:number;start:number;stop:number;reference:string;fps:number;elapsed:number}
export const checkModes:Record<Scope,string>={all:'完整画面',inside:'只查框内',outside:'只查框外'}
export const components=['Y′','Cb','Cr']
export function validRequest(p:Project,x:CompareSpec){
 const s=active(p),valid=(v:number,l:number,h:number)=>Number.isSafeInteger(v)&&v>=l&&v<=h
 assert(x&&x.id===p.id&&x.sequence===s.id&&x.revision===p.revision,'工程已有更新，请重新选择验版范围')
 assert(valid(x.at,0,lengthOf(s)-1)&&valid(x.stop,x.at+1,lengthOf(s))&&valid(x.shift,-12000000,12000000),'起止帧或时间偏移无效')
 assert(valid(x.lag,0,6)&&typeof x.subs==='boolean'&&typeof x.deep==='boolean'&&valid(x.epsilon,0,x.deep?1023:255)&&
    valid(x.minimum,1,16777216)&&[0,270,540,720,1080].includes(x.short)&&Object.hasOwn(checkModes,x.scope)&&validRegion(x.area),'验版参数不在有效范围内')
 if(x.asset){
    const a=mediaBy(p,x.asset)
    assert(a&&a.kind==='video'&&!a.offline&&!a.changed,'比较对象须为可用的本地视频素材')
 }else assert(valid(x.baseline||0,1,p.revision-1),'请选择先前的版本或一条基准视频')
}
export function referenceSequence(s:Sequence,a:Asset){
 const source=sequence(a.name,s.w,s.h,s.fps)
 const c=makeClip(a,0,s.fps)
 c.len=Math.max(1,Math.round(a.duration*s.fps));c.muted=true
 mainTrack(source,'video').clips=[c]
 return source
}
export function reviewSize(s:Sequence,short:number){
 const k=Math.min(1,short?short/Math.min(s.w,s.h):1,4096/Math.max(s.w,s.h),Math.sqrt(9000000/s.w/s.h))
 return {w:Math.max(2,Math.round(s.w*k/2)*2),h:Math.max(2,Math.round(s.h*k/2)*2)}
}
export function checkBounds(w:number,h:number,area:Region,scope:Scope){
 const [x,y,u,v]=area
 const l=clamp(Math.floor(x*w+1e-8),0,w-1),t=clamp(Math.floor(y*h+1e-8),0,h-1)
 const r=clamp(Math.ceil((x+u)*w-1e-8),l+1,w),b=clamp(Math.ceil((y+v)*h-1e-8),t+1,h)
 const inner=(r-l)*(b-t)
 return {l,t,r,b,total:scope==='all'?w*h:scope==='inside'?inner:w*h-inner}
}
export function kindLabel(x:Difference){
 if(x.code==='timing')return '疑似错位 '+(x.shift>=0?'+':'')+x.shift+' 帧'
 if(x.code==='missing')return '基准缺帧'
 return (x.end-x.start<=2?'短时':'')+(x.code==='wide'?'整幅变化':'局部变化')
}
export function details(x:Difference){
 return 'Δ'+components[x.plane]+' '+x.peak+' · '+x.pixels+' 像素 · '+(x.fraction*100).toFixed(x.fraction<.001?4:2)+'%'
}
export function differenceMark(result:Comparison,d:Difference,brightness=1){
 const {spec:x}=result
 const pin:Point=[d.x,d.y]
 const review:Review={pin,brightness,baseline:x.asset?undefined:x.baseline,previous:x.asset||undefined,shiftB:x.shift,program:true,noCaptions:!x.subs,meter:x.deep?5:undefined}
 const zoom=d.code==='wide'||d.code==='timing'?1:clamp(1/(Math.max(d.box[2],d.box[3],.04)*1.45),1,12)
 const text=kindLabel(d)+' · '+tc(d.start,result.fps)+' 至 '+tc(d.end-1,result.fps)+' · '+details(d)
 return {frame:d.at,kind:'warn' as const,region:region(zoom,d.x,d.y),review,text}
}

/** Use internally generated headings and numeric cells. No filename, path
 * or marker text is ever interpreted as a spreadsheet formula. */
export function table(result:Comparison,width:number,height:number){
 const x=result.spec
 const header=['本版版本号','节目帧率','检查宽','检查高','位深','容差','至少像素','区域','基准偏移帧','已检查帧','变化帧','差异段总数','记录类型','开始帧','结束帧含','复核帧','开始时码','复核时码','提示偏移帧','匹配改善百分比','峰值分量','峰值绝对差','每像素最大差均值','超差像素','超差比例百分比','箭头X','箭头Y','左','上','宽','高']
 const base=[x.revision,result.fps,result.w,result.h,x.deep?10:8,x.epsilon,x.minimum,checkModes[x.scope],x.shift,result.checked,result.flagged,result.runs]
 const rows=result.items.map(d=>[...base,kindLabel(d),d.start,d.end-1,d.at,tc(d.start,result.fps),tc(d.at,result.fps),d.shift,(d.confidence*100).toFixed(2),components[d.plane],d.peak,d.mean.toFixed(5),d.pixels,(d.fraction*100).toFixed(6),Math.floor(d.x*width),Math.floor(d.y*height),Math.floor(d.box[0]*width+1e-8),Math.floor(d.box[1]*height+1e-8),Math.ceil(d.box[2]*width-1e-8),Math.ceil(d.box[3]*height-1e-8)])
 if(!rows.length)rows.push([...base,'共同范围内没有超过门槛的变化'])
 return '\uFEFF'+[header,...rows].map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n'
}
