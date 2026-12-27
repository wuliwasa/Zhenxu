
import {Asset,Project,clamp,uid,parseTC} from './model'
export type BoardOverride={index:number;asset?:string;offset?:number;seconds?:number;caption?:string}
export type BoardRow={number:string;source:string;in:string;out:string;length:string;caption:string;shot:string;camera:string;note:string}
export type Match={row:BoardRow;index:number;asset?:Asset;offset:number;seconds:number;frames:number;caption:string;method:string;problem:string}
const aliases:Record<keyof BoardRow,string[]>={number:['镜号','镜头','编号','镜头序号','序号','镜头编号','镜头号','分镜号','分镜编号','shot','no','id','shotid'],source:['文件','文件名','原片','素材','素材名','素材文件','素材名称','素材文件名','视频','视频名','原片名','视频文件','画面素材','视频文件名','file','filename','clip','source','media'],in:['入点','源入','源入点','原片入点','素材入点','in','sourcein','start','起点'],out:['出点','源出','源出点','原片出点','素材出点','out','sourceout','end','终点'],length:['秒','时长','镜头时长','建议时长','持续时间','时长秒','时长s','秒数','长度','duration','length','seconds','time'],caption:['对白','对白字幕','字幕','台词','对白台词','台词旁白','旁白台词','解说词','旁白','口播文案','文案','字幕内容','caption','line','text','dialogue'],shot:['场景','画面','画面描述','画面内容','镜头内容','镜头描述','画面提示词','内容','描述','description','action','scene','visual'],camera:['运镜','运动','机位运动','镜头运动','运镜方式','摄影机运动','camera','motion'],note:['备注','说明','音效','景别','note','notes']}
const token=(s:string)=>s.normalize('NFKC').trim().toLowerCase().replace(/[\s<>\[\]_（）(){}./\\·、，,：:|%#-]+/g,'')
const field=(x:string)=>(Object.keys(aliases) as (keyof BoardRow)[]).find(k=>aliases[k].includes(token(x)))
export function parseDelimited(body:string,sep:string){
 const rows:string[][]=[]
 let row:string[]=[],cell='',quoted=false
 const put=()=>{row.push(cell.trim().replace(/<br\s*\/?>/gi,'\n'));cell=''}
 const push=()=>{put();if(sep==='|'){if(!row[0])row.shift();if(!row.at(-1))row.pop()}if(row.some(Boolean))rows.push(row);row=[]}
 for(let i=0;i<body.length;i++){
   const ch=body[i]
   if(quoted){
     if(ch==='"'){if(body[i+1]==='"'){cell+='"';i++}else quoted=false}
     else cell+=ch
   }else if(ch==='"'&&!cell&&sep!=='|')quoted=true
   else if(ch===sep)put()
   else if(ch==='\n')push()
   else if(ch!=='\r')cell+=ch
 }
 if(cell||row.length)push()
 return rows
}
export function parseBoard(body:string){
 const text=body.replace(/^\uFEFF/,'').replaceAll('｜','|').trim()
 if(!text)return []
 const first=text.split('\n',24).join('\n')
 for(const sep of ['\t','|',',','，',';']){
  if(!first.includes(sep))continue
  const rows=parseDelimited(text,sep)
  const header=rows.slice(0,24).findIndex(r=>{
   const k=r.map(field).filter(Boolean)
   return new Set(k).size>=2&&(k.includes('source')||k.includes('number'))&&k.some(v=>['source','shot','length','caption'].includes(v!))
  })
  if(header===-1)continue
  const columns=rows[header].map(field),data:BoardRow[]=[]
  for(const row of rows.slice(header+1)){
   if(row.every(x=>!x||/^\s*:?-{2,}:?\s*$/.test(x))||row.length<2)continue
   const item={number:'',source:'',in:'',out:'',length:'',caption:'',shot:'',camera:'',note:''}
   for(const [i,k] of columns.entries())if(k&&row[i]&&!item[k])item[k]=row[i].trim().slice(0,k==='caption'?5000:1200)
   if(!item.number&&!item.source&&!item.shot&&!item.caption)continue
   if(item.number&&field(item.number)==='number'&&field(item.source)==='source')continue
   if(!item.number)item.number=String(data.length+1)
   data.push(item)
  }
  return data
 }
 return []
}
export function timeValue(raw:string,fps:number){
 const v=raw.normalize('NFKC').trim().replace(/(?:秒钟?|s|sec)$/i,'').replace(',','.').trim()
 if(!v||/^(-|—|无|自动|原长)$/.test(v))return undefined
 if(/^\d+(?:帧|f)$/i.test(v))return parseInt(v,10)/fps
 if(/^\d+(?::\d+){0,2}(?:\.\d+)?$/.test(v))return v.split(':').reduce((a,n)=>a*60+Number(n),0)
 if(/^\d+:\d{2}:\d{2}:\d{2,3}$/.test(v))return parseTC(v,fps)/fps
 return NaN
}
const stem=(file:string)=>file.replace(/^.*[\\/]/,'').replace(/\.[a-z0-9]{2,5}$/i,'').trim()
const shotId=(name:string)=>{
 const src=stem(name).normalize('NFKC').toLowerCase().replace(/^(?:分镜头?|镜头|镜号|sh(?:ot)?|s|第|#)[\s._-]*/,'')
 const number=src.match(/^0*(\d{1,5})(?:[.\-_](\d{1,4}))?(?=[^\d]|$)/)
 return number?Number(number[1])+(number[2]?'-'+Number(number[2]):''):token(src)
}
function pair(files:Asset[]){
 const map=new Map<string,Asset[]>()
 const key=(kind:string,k:string)=>kind+'|'+k
 for(const a of files)for(const [t,v] of [['id',a.id],['name',a.name.toLowerCase()],['stem',token(stem(a.name))],['no',shotId(a.name)]]){
   if(!v)continue
   const name=key(t,v)
   const list=map.get(name)||[];list.push(a);map.set(name,list)
 }
 return (kind:string,v:string)=>map.get(key(kind,v))||[]
}
export function matchBoard(rows:BoardRow[],assets:Asset[],overrides:BoardOverride[]=[],fps=30){
 const find=pair(assets.filter(a=>a.kind!=='audio'&&!a.warp)),links=new Map(overrides.map(o=>[o.index,o]))
 return rows.map((row,index):Match=>{
   const binding=links.get(index),hint=row.source?.trim().replace(/^.*[\\/]/,'')||''
   let method=binding?.asset?'手动':hint?'文件名':'镜号'
   let matches=binding?.asset?assets.filter(a=>a.id===binding.asset&&a.kind!=='audio'):hint?find('name',hint.toLowerCase()):find('no',shotId(row.number))
   if(!matches.length&&hint&&!binding?.asset&&!/\.(?:mp4|mkv|avi|jpg|jpeg|png|mov|mxf|webm|gif|webp|bmp|m4v|ts)$/i.test(hint))matches=find('stem',token(hint))
   const a=matches.length===1?matches[0]:undefined
   const offset=binding?.offset??timeValue(row.in,fps)??0
   const end=timeValue(row.out,fps),duration=timeValue(row.length,fps)
   const declared=binding?.seconds??(duration??(end===undefined?undefined:end-offset))
   const available=a&&a.kind!=='image'?Math.max(0,a.duration-offset):undefined
   let seconds=declared??available??4
   const requested=Math.round(seconds*fps)
   let problem=matches.length>1?'同名或同镜号':!a?'未匹配到素材':a.offline||a.changed?'需要重连原片':''
   if(!problem){
    if(!Number.isFinite(offset)||offset<0||!Number.isFinite(seconds)||seconds<=0||seconds>86400||requested<1)problem='检查入点和时长'
    else if(a?.kind==='image'&&offset!==0)problem='图片入点应为 0'
    else if(available!=null&&available*fps<requested-.501)problem='原片不足，余 '+available.toFixed(2)+' 秒'
    else if(end!==undefined&&duration!==undefined&&binding?.seconds==null&&(!Number.isFinite(end)||Math.abs(offset+seconds-end)>.501/fps))problem='出点与时长冲突'
   }
   if(!Number.isFinite(seconds)||seconds<=0)seconds=0
   return {row,index,asset:a,offset:Number.isFinite(offset)?offset:0,seconds,frames:Math.max(0,Math.round(seconds*fps)),caption:binding?.caption??row.caption,method,problem}
 })
}
export function validBoard(o:BoardOverride){
 return o&&Number.isInteger(o.index)&&o.index>=0&&o.index<50000&&(o.asset==null||typeof o.asset==='string'&&/^[a-z0-9_-]{1,70}$/i.test(o.asset))&&[o.offset,o.seconds].every(v=>v==null||Number.isFinite(v)&&v>=0&&v<=864000)&&(o.caption==null||typeof o.caption==='string'&&o.caption.length<=5000)
}
