import {type Clip,type Track,uid,assert,end,clamp,makeClip} from './model'
import {type RunMark,type Cue,clipCues,remapText} from './typography'
export type SheetRow=Clip&{sourceId?:string}
export function sheetRows(t:Track){
 return t.clips.filter(c=>c.caption).sort((a,b)=>a.start-b.start) as SheetRow[]
}
const ordered=(rows:SheetRow[])=>[...rows].sort((a,b)=>a.start-b.start)
const unlocked=(c:Clip)=>assert(!c.locked,'这条字幕已锁定')
export function sheetTiming(rows:SheetRow[],id:string,start:number,len:number){
 assert(Number.isInteger(start)&&start>=0&&Number.isInteger(len)&&len>0&&start+len<=1e9,'字幕起点不能为负，至少保留一帧')
 return ordered(rows.map(c=>{
   if(c.id!==id)return c
   unlocked(c)
   const delta=start-c.start
   return {...c,start,len,typeTime:c.cues?.length||c.typeTime?{duration:c.typeTime?.duration||c.len,offset:(c.typeTime?.offset||0)+delta}:undefined}
 }))
}
export function splitCaption(rows:SheetRow[],id:string,caret:number){
 const i=rows.findIndex(c=>c.id===id)
 assert(i>=0,'请选择一条字幕')
 const c=rows[i],text=c.text||''
 unlocked(c)
 const left=text.slice(0,caret).trimEnd(),right=text.slice(caret).trimStart()
 assert(left&&right&&c.len>=2&&!/[\ud800-\udbff]$/.test(left)&&!/^[\udc00-\udfff]/.test(right),'请把光标放在两段文字之间，并保证字幕至少有两帧')
 const after=text.length-right.length,offset=c.typeTime?.offset||0
 const bound=clipCues(c).find(x=>x.from>=after)
 const cut=clamp(bound?bound.at-offset:Math.round(left.length/text.length*c.len),1,c.len-1)
 function range<T extends RunMark>(marks:T[]|undefined,start:number,len:number){
    return marks?.filter(x=>x.to>start&&x.from<start+len).map(x=>({...x,from:Math.max(0,x.from-start),to:Math.min(len,x.to-start)}))
 }
 const a={...c,len:cut,text:left,marks:range(c.marks,0,left.length),cues:range(c.cues,0,left.length),fadeOut:0}
 const b={...c,id:uid(),sourceId:c.sourceId||c.id,start:c.start+cut,len:c.len-cut,text:right,marks:range(c.marks,after,right.length),cues:range(c.cues,after,right.length)?.map(x=>({...x,at:x.at-cut,end:x.end-cut})),fadeIn:0}
 return {rows:ordered([...rows.slice(0,i),a,b,...rows.slice(i+1)]),next:b.id}
}
export function mergeCaption(rows:SheetRow[],id:string){
 const i=rows.findIndex(c=>c.id===id)
 const a=rows[i],b=rows[i+1]
 assert(a&&b,'没有可合并的下一条字幕')
 unlocked(a);unlocked(b)
 const glue=/[a-zA-Z0-9.,!?]$/.test(a.text||'')&&/^[A-Za-z0-9]/.test(b.text||'')?' ':''
 const off=a.text!.length+glue.length,text=a.text+glue+b.text
 assert(text.length<=6000,'合并后的单条字幕超过 6000 字')
 const marks=[...a.marks||[],...b.marks?.map(x=>({...x,from:x.from+off,to:x.to+off}))||[]]
 const join=(c:Clip,from:number)=>clipCues(c).map(x=>{
   const d=c.start-a.start-(c.typeTime?.offset||0)
   return {...x,at:x.at+d,end:x.end+d,from:x.from+from,to:x.to+from}
 })
 let last=-1e9
 const cues=[...join(a,0),...join(b,off)].map(x=>{
    last=Math.max(x.at,last)
    return {...x,at:last,end:Math.max(x.end,last+1)}
 })
 const result={...a,len:Math.max(end(a),end(b))-a.start,text,cues,marks,typeTime:undefined,fadeOut:b.fadeOut}
 return [...rows.slice(0,i),result,...rows.slice(i+2)]
}
export function batchSheet(rows:SheetRow[],search:string,action:'replace'|'shift'|'overlap',value:string|number){
 if(action==='replace')assert(search,'请输入要查找的文字')
 let changed=0,skipped=0
 const result=rows.map((c,i)=>{
   if(search&&!c.text?.includes(search))return c
   if(c.locked){skipped++;return c}
   if(action==='replace'){
     const text=(c.text||'').split(search).join(String(value))
     assert(text.trim()&&text.length<=6000,'替换会使一条字幕变空或超出字数，请检查')
     if(text===c.text)return c
     changed++
     return {...c,...remapText(c,text)}
   }
   if(action==='shift'){
     const start=c.start+Number(value)
     assert(Number.isInteger(start)&&start>=0&&start+c.len<=1e9,'偏移会越过时间线边界，本次未调整')
     changed++
     return {...c,start}
   }
   const next=rows[i+1]
   if(!next||end(c)<=next.start)return c
   if(next.start===c.start){skipped++;return c}
   changed++
   return {...c,len:next.start-c.start}
 })
 return {changed,skipped,rows:ordered(result)}
}
export function commitSheet(t:Track,rows:SheetRow[]){
 assert(t.type==='text'&&!t.locked&&Array.isArray(rows)&&rows.length<=100000,'字幕轨道不可编辑或条数超出范围')
 const old=new Map(sheetRows(t).map(x=>[x.id,x]))
 const next:Clip[]=t.clips.filter(x=>!x.caption)
 const used=new Set<string>()
 for(const row of rows){
   assert(!used.has(row.id)&&row.caption===true&&row.type==='text','请检查重复字幕')
   used.add(row.id)
   const prior=old.get(row.id),source=prior||old.get(row.sourceId!)
   if(prior?.locked){next.push(prior);continue}
   assert(source&&!source.locked&&row.text?.trim()&&row.len>=1&&row.start>=0,'字幕来源无效、文字为空或位置不正确')
   const c=structuredClone(source)
   c.text=row.text;c.id=row.id;c.start=row.start;c.len=row.len
   c.marks=row.marks;c.cues=row.cues;c.typeTime=row.typeTime
   c.fadeIn=Math.min(row.fadeIn,c.len);c.fadeOut=Math.min(row.fadeOut,c.len)
   c.keys=c.keys.filter(k=>k.f<c.len)
   if(c.audioIn)c.audioIn=Math.min(c.audioIn,c.len)
   if(c.audioOut)c.audioOut=Math.min(c.audioOut,c.len)
   if(!prior)c.group=undefined
   next.push(c)
 }
 for(const c of old.values())if(c.locked)assert(used.has(c.id),'锁定行不能被移除')
 t.clips=next.sort((a,b)=>a.start-b.start)
}
