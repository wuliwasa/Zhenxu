
import {Sequence,Clip,Style,Track,Word,clamp,atKey,end,fades,makeClip,mainTrack,pad} from './model'
import {secondScale} from './nameplate-art'
import {letters,speechCues} from './typography'
export type CaptionLine=Word&{parts?:Word[]}
// Split joined emoji and combining marks by grapheme. Keep the ordinary
// ASCII/CJK path allocation-light on long transcript tracks.
const clusters=/[\p{M}\u200d\u{1f1e6}-\u{1f1ff}\u{1f3fb}-\u{1f3ff}]/u
export function cells(text:string){
  let width=0
  for(const c of (clusters.test(text)?letters(text):text))width+=/[^\u0020-\u007F]/.test(c)?1:/[.,!\s:;'\-il]/.test(c)?.32:/[MW@]/.test(c)?.9:.6
  return width
}
function tokens(line:string){
  if(!clusters.test(line))return line.match(/[A-Za-z0-9'-]{1,20}|./gu)||[]
  const parts:string[]=[]
  for(const t of letters(line)){
    const last=parts.at(-1)
    if(last&&last.length<20&&/^[A-Za-z0-9'-]+$/u.test(last)&&/^[A-Za-z0-9'-]$/u.test(t))parts[parts.length-1]+=t
    else parts.push(t)
  }
  return parts
}
export function wrapText(text:string,max:number,spacing=0){
  const output:string[]=[]
  for(const line of text.split(/\r?\n/)){
    let row='',width=0,n=0
    for(const tok of tokens(line)){
      const delta=cells(tok),nxt=clusters.test(tok)?1:tok.length
      if(row.length&&width+delta+(n+nxt)*spacing>max&& !/^[,，、。？！.!?:：”]/.test(tok)){
        output.push(row.trim());row='';width=0;n=0
      }
      row+=tok;width+=delta;n+=nxt
    }
    output.push(row.trim())
  }
  return output
}
export function textSize(c:Clip,w:number,h:number){
  // Reference on the shorter axis keeps portrait captions inside safe margins.
  return Math.max(6,Math.round((c.style?.size||.048)*Math.min(w,h)))
}
export function layoutText(c:Clip,w:number,h:number){
  const size=textSize(c,w,h)
  if(c.kinetic?.plate&&!c.kinetic.off){
    const lines=(c.text||'').split('\n'),ratio=secondScale(c.kinetic.plate)
    const units=Math.max(.1,...lines.map((line,i)=>(cells(line)+line.length*(c.style?.spacing||0))*(i?ratio:1)))
    const height=c.kinetic.line*(1+ratio*(lines.length-1))
    const fit=Math.min(size,.76*w/units,.55*h/height)
    return {lines,size:fit,w:units*fit,h:height*fit}
  }
  const lines=wrapText(c.text||'',Math.max(3,.91*w/size),c.style?.spacing||0)
  return {lines,size,w:Math.max(...lines.map(x=>(cells(x)+x.length*(c.style?.spacing||0))*size),0),h:lines.length*size*1.32}
}
export function parseSubtitles(body:string):Word[]{
  const rows:Word[]=[]
  const rx=/((?:\d{1,5}:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d{1,5}:)?\d{1,2}:\d{2}[.,]\d{1,3})/
  function at(v:string){return v.replace(',','.').split(':').reduce((x,y)=>x*60+Number(y),0)}
  const parts=body.replace(/^\uFEFF/,'').replace(/\r/g,'').split(/\n[ \t]*\n+/)
  for(const part of parts){
    const ss=part.split('\n')
    const i=ss.findIndex(x=>rx.test(x))
    if(i<0)continue
    const [,a,b]=ss[i].match(rx)!
    const s=at(a),e=at(b),t=ss.slice(i+1).join('\n').replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').trim()
    if(t&&e>s)rows.push({s,e,t})
  }
  if(!rows.length)throw Error('未读到有效字幕，请检查 SRT 或 VTT 时间码')
  return rows.sort((a,b)=>a.s-b.s)
}
export function revealText(lines:string[],duration:number|undefined,frame:number){
 if(!duration||frame>=duration-1)return lines
 const text=letters(lines.join('\n'))
 return text.slice(0,Math.ceil(text.length*(frame+1)/duration)).join('').split('\n')
}
export function speechRows(s:Sequence,rows:CaptionLine[],base=0){
  return rows.filter(x=>x.t.trim()&&x.e>x.s&&x.e>0).map(x=>{
    const start=base+Math.max(0,Math.round(x.s*s.fps)),last=base+Math.round(x.e*s.fps)
    const len=Math.max(1,last-start),cues=x.parts&&speechCues(x.t,x.parts,start-base,len,s.fps)
    return makeClip(undefined,start,s.fps,{text:x.t,caption:true,len,cues})
  })
}
function stamp(seconds:number){
  const ms=Math.round(seconds*1000)
  return pad(ms/3600000)+':'+pad(ms/60000%60)+':'+pad(ms/1000%60)+','+pad(ms%1000,3)
}
export function srt(s:Sequence,lo=0,hi=Infinity){
  const captions=s.tracks.flatMap(t=>t.type==='text'&&!t.hidden?t.clips.filter(c=>c.caption&&!c.hidden&&end(c)>lo&&c.start<hi):[]).sort((a,b)=>a.start-b.start)
  if(!captions.length)return ''
  return '\uFEFF'+captions.map((c,i)=>`${i+1}\r\n${stamp((Math.max(c.start,lo)-lo)/s.fps)} --> ${stamp((Math.min(end(c),hi)-lo)/s.fps)}\r\n${c.text?.trim()}\r\n`).join('\r\n')
}
import {boundaryCost,closing} from './phrasing'
/** Keep the word clock intact. Score possible breaks near a full line using
 * pauses, phrase boundaries and the remaining words before the next stop. */
export function capLines(words:Word[],maxCells=16,maxDuration=4.5,timed=false):CaptionLine[]{
  const out:CaptionLine[]=[]
  for(let i=0;i<words.length;){
    const start=words[i].s
    let j=i,text='',weight=0
    while(j<words.length){
      const item=words[j],total=weight+cells(item.t)
      if(j>i&&(item.s-words[j-1].e>.65||item.e-start>maxDuration||total>maxCells||j-i>=96))break
      text+=item.t;weight=total;j++
      if(closing.test(text)||/[.]$/.test(text)&&weight>maxCells*.48)break
    }
    if(j<words.length&&!closing.test(text)&&words[j].s-words[j-1].e<=.65&&j>i+1&&/[\u3400-\u9fff]/u.test(text)){
      let after='',best=Infinity,boundary=j
      for(let z=j;z<words.length&&z<j+8;z++){
        if(words[z].s-words[z-1].e>.65)break
        after+=words[z].t
        if(closing.test(after)||after.length>=10)break
      }
      let left=text,right=after
      for(let k=j;k>i;k--){
        const extent=cells(left),remain=cells(right)
        const quality=boundaryCost(left,right,words[k].s-words[k-1].e)
          +Math.max(0,weight-extent)*.36+(remain<3?6:0)+(extent<3?9:0)
          +(words[k-1].e-start<.65?3:0)
        if(quality<best){best=quality;boundary=k}
        const t=words[k-1].t
        left=left.slice(0,left.length-t.length);right=t+right
        if(cells(left)<weight*.32)break
      }
      j=boundary;text=words.slice(i,j).map(w=>w.t).join('')
    }
    if(text.trim())out.push({s:start,e:Math.max(start+.08,words[j-1].e),t:text.trim(),...(timed?{parts:words.slice(i,j)}:{})})
    i=j
  }
  for(let i=0;i<out.length;i++){const r=out[i];r.e=Math.min(out[i+1]?.s??Infinity,Math.max(r.s+.65,r.e+.08));if(r.e<=r.s)r.e=r.s+.1}
  return out
}
