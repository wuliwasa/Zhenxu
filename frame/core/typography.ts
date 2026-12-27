import {type Kinetic,validKinetic,scaleInk} from './kinetic'
import {type Style,type Clip,type Word,clamp} from './model'
export type RunMark={from:number;to:number;fill?:string;bold?:boolean;italic?:boolean;underline?:boolean}
export type Cue={from:number;to:number;at:number;end:number}
export type TypeFeatures={light?:'moving'|'sweep'|'none';accent?:string;spacing?:number;italic?:boolean;underline?:boolean;shade?:number}
export type TypeClip={kinetic?:Kinetic;marks?:RunMark[];cues?:Cue[];typeTime?:{offset:number;duration:number}}
export const lightLabels={none:'关闭',moving:'逐词点亮',sweep:'累积点亮'}
export const usualAccent='#ffdc56'
const color=(v:any)=>v==null||typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)
const span=(v:any,n:number)=>Number.isSafeInteger(v?.from)&&Number.isSafeInteger(v?.to)&&v.from>=0&&v.to>v.from&&v.to<=n
const point=(v:number)=>Number.isInteger(v)&&Math.abs(v)<=1e9
const flag=(v:any)=>['bold','italic','underline'].every(k=>v[k]==null||typeof v[k]==='boolean')
export function validType(c:Clip){
 const s=c.style!,n=c.text?.length||0
 if(c.kinetic!=null&&!validKinetic(c.kinetic))return false
 if(s.light!=null&&!Object.hasOwn(lightLabels,s.light)||!flag(s)||!color(s.accent))return false
 if(s.spacing!=null&&(!Number.isFinite(s.spacing)||s.spacing<-.15||s.spacing>.8)||s.shade!=null&&(!Number.isFinite(s.shade)||s.shade<0||s.shade>.5))return false
 if(c.typeTime&&(!point(c.typeTime.offset)||!point(c.typeTime.duration)||c.typeTime.duration<1))return false
 if(c.marks&&!(Array.isArray(c.marks)&&c.marks.length<=6000&&c.marks.every((x,i)=>span(x,n)&&color(x.fill)&&flag(x)&&(!i||x.from>=c.marks![i-1].to))))return false
 if(c.cues&&!(Array.isArray(c.cues)&&c.cues.length<=6000&&c.cues.every((x,i)=>span(x,n)&&point(x.at)&&point(x.end)&&x.end>x.at&&(!i||x.from>=c.cues![i-1].to&&x.at>=c.cues![i-1].at))))return false
 return true
}
export function addMark(marks:RunMark[]|undefined,from:number,to:number,ink?:Omit<RunMark,'from'|'to'>){
 const next:RunMark[]=[]
 for(const m of marks||[]){
  if(m.to<=from||m.from>=to)next.push({...m})
  else{
   if(m.from<from)next.push({...m,to:from})
   if(m.to>to)next.push({...m,from:to})
  }
 }
 if(ink&&to>from)next.push({from,to,...ink})
 return next.sort((a,b)=>a.from-b.from)
}
const wordSegmenter=new Intl.Segmenter('zh-CN',{granularity:'word'})
const letterSegmenter=new Intl.Segmenter('zh-CN',{granularity:'grapheme'})
export const letters=(t:string)=>Array.from(letterSegmenter.segment(t),x=>x.segment)
export function evenCues(text:string,len:number,byChar=false):Cue[]{
 const units=Array.from((byChar?letterSegmenter:wordSegmenter).segment(text)).filter(x=>x.segment.trim())
 let parts=byChar?units:units.filter(x=>x.isWordLike||/[\p{Emoji_Presentation}]/u.test(x.segment))
 if(!parts.length)parts=units
 const weights=parts.map(x=>byChar?1:Math.sqrt(letters(x.segment).length)),total=weights.reduce((a,b)=>a+b,0)
 let cursor=0
 return parts.map(({segment,index},i)=>{
   const at=Math.min(len-1,Math.round(cursor/total*len))
   cursor+=weights[i]
   return {from:index,to:index+segment.length,at,end:Math.max(at+1,Math.round(cursor/total*len))}
 })
}
export function speechCues(text:string,row:Word[],start:number,len:number,fps:number){
 let pos=0,last=0
 const out:Cue[]=[]
 for(const w of row){
  const token=w.t.trim()
  if(!token)continue
  const index=text.indexOf(token,pos)
  if(index<0)continue
  const at=clamp(Math.round(w.s*fps)-start,last,len-1)
  out.push({from:index,to:index+token.length,at,end:clamp(Math.round(w.e*fps)-start,at+1,len)})
  pos=index+token.length;last=at
 }
 return out
}
const memo=new WeakMap<Clip,{text:string;len:number;cues:Cue[]}>()
export function clipCues(c:Clip){
 if(c.cues?.length)return c.cues
 const text=c.text||'',len=c.typeTime?.duration||c.len,known=memo.get(c)
 if(known?.text===text&&known.len===len)return known.cues
 const cues=evenCues(text,len)
 memo.set(c,{text,len,cues})
 return cues
}
export function scaleType(c:Clip,r:number){
 if(c.kinetic)c.kinetic=scaleInk(c.kinetic,r)
 if(c.cues)c.cues=c.cues.map(k=>{const at=Math.round(k.at*r);return {...k,at,end:Math.max(at+1,Math.round(k.end*r))}})
 if(c.typeTime)c.typeTime={offset:Math.round(c.typeTime.offset*r),duration:Math.max(1,Math.round(c.typeTime.duration*r))}
}
// Plain text edits preserve unaffected word timings and highlighted spans.
export function remapText(c:Clip,text:string){
 const old=c.text||'',delta=text.length-old.length
 let left=0,right=0
 while(left<Math.min(text.length,old.length)&&old[left]===text[left])left++
 while(right<Math.min(text.length,old.length)-left&&old.at(-right-1)===text.at(-right-1))right++
 const end=old.length-right
 const map=<T extends RunMark>(x:T):T=>{
    if(x.to<=left)return x
    if(x.from>=end)return {...x,from:x.from+delta,to:x.to+delta}
    const shift=(n:number)=>left+Math.round((n-left)*(end-left+delta)/Math.max(1,end-left))
    const from=x.from<=left?x.from:shift(x.from)
    const to=x.to>=end?x.to+delta:shift(x.to)
    return {...x,from,to}
 }
 const adjust=<T extends RunMark>(m:T[])=>m.map(x=>map(x)).filter(x=>x.to>x.from)
 const replaceAll=!left&&!right
 return {text,marks:replaceAll?undefined:c.marks&&adjust(c.marks),cues:replaceAll?undefined:c.cues&&adjust(c.cues)}
}
type Ink={fill:string;bold:boolean;italic:boolean;underline:boolean}
export type Run=Ink&{text:string}
export const baseInk=(s:Style):Ink=>({fill:s.fill,bold:s.bold,italic:!!s.italic,underline:!!s.underline})
export function activeCue(c:Clip,f:number){
 const words=clipCues(c),time=f+(c.typeTime?.offset||0)
 let i=0,j=words.length
 while(i<j){const mid=(i+j)>>1;if(words[mid].at<=time)i=mid+1;else j=mid}
 const cue=words[i-1]
 return cue&&(time<cue.end||c.style?.light==='sweep')?cue:undefined
}
export function lineRuns(c:Clip,lines:string[],f:number):Run[][]{
 const text=c.text||'',s=c.style!,light=s.light&&s.light!=='none'&&activeCue(c,f),def=baseInk(s)
 const marks=c.marks||[]
 let pos=0,mi=0
 return lines.map(line=>{
   const start=Math.max(pos,text.indexOf(line,pos))
   pos=start+line.length
   if(!marks.length&&!light)return [{text:line,...def}]
   const out:Run[]=[]
   for(let at=start;at<pos;){
    while(mi<marks.length&&marks[mi].to<=at)mi++
    const m=marks[mi],active=m&&m.from<=at
    let next=m?Math.min(pos,active?m.to:m.from):pos
    let lit=false
    if(light){
      const lo=s.light==='sweep'?0:light.from
      if(at<lo)next=Math.min(next,lo)
      else if(at<light.to){lit=true;next=Math.min(next,light.to)}
    }
    const x=active?m:undefined
    out.push({text:line.slice(at-start,next-start),fill:lit?(s.accent||usualAccent):x?.fill||def.fill,bold:x?.bold??def.bold,italic:x?.italic??def.italic,underline:x?.underline??def.underline})
    at=next
   }
   return out
 })
}
