
import {Clip,Sequence,atKey,clamp,end,fades,pad} from '../core/model'
import {controlledKey,running} from '../core/control'
import {lineRuns,type Run,clipCues} from '../core/typography'
import {layoutText,revealText} from '../core/caption'
export function stamp(frame:number,fps:number){
  const cs=Math.max(0,Math.floor(frame*100/fps+1e-5))
  return Math.floor(cs/360000)+':'+pad(cs/6000%60)+':'+pad(cs/100%60)+'.'+pad(cs%100)
}
function hex(c:string){return c.slice(5,7)+c.slice(3,5)+c.slice(1,3)}
const alpha=(v:number)=>Math.round(clamp(1-v,0,1)*255).toString(16).padStart(2,'0')
export function subtitles(s:Sequence,clips:Clip[],lo:number,hi:number,w:number,h:number){
  const styles:string[]=[],events:string[]=[]
  for(const [i,c] of clips.entries()){
    const st=c.style!
    const {size,lines}=layoutText(c,w,h)
    const style='ZX'+i
    const escape=(s:string)=>s.replace(/\\/g,'＼').replaceAll('{','｛').replaceAll('}','｝').replaceAll(/[\r\n\u2028\u2029]/g,' ')
    const ink=(k:Run)=>`{\\1c&H${hex(k.fill)}&\\b${+k.bold}\\i${+k.italic}\\u${+k.underline}}`+escape(k.text)
    const formatText=(lines:string[],f:number)=>lineRuns(c,lines,f).map(row=>row.map(ink).join('')).join('\\N')
    const stroke=Math.max(0,st.stroke*size)
    const primary='&H00'+hex(st.fill)
    const outline='&H00'+hex(st.outline)
    const shade=st.box?0:(st.shade||0)*size
    const bg='&H'+alpha(shade?.68:st.box)+hex(st.bg)
    const common=`${st.font},${(size*1.19).toFixed(2)},${primary},${primary},${outline},${bg},${st.bold?-1:0},${st.italic?-1:0},${st.underline?-1:0},0,100,100,${((st.spacing||0)*size).toFixed(2)},0,${st.box?4:1},${stroke.toFixed(2)},${shade.toFixed(2)},5,0,0,0,1`
    styles.push('Style: '+style+','+common)
    const a=Math.max(c.start,lo),b=Math.min(end(c),hi)
    const dynamic=running(c)||!!c.reveal||c.keys.length>0||c.fadeIn>0||c.fadeOut>0
    const offset=c.typeTime?.offset||0
    const sync=st.light&&st.light!=='none'&&!dynamic
    const stops=sync?Array.from(new Set(clipCues(c).flatMap(x=>[x.at,x.end]).map(x=>x+c.start-offset).filter(x=>x>a&&x<b))).sort((x,y)=>x-y):[]
    let next=0
    for(let t=a;t<b;){
      const stopAt=dynamic?t+1:stops[next++]??b
      const f=t-c.start,key=controlledKey(s,c,f),fade=fades(c,f)
      const start=stamp(t-lo,100),stop=stamp(stopAt-lo,100)
      t=stopAt
      if(start===stop)continue
      const x=Math.round((key.x+fade.slide)*w),y=Math.round(key.y*h)
      const text=formatText(revealText(lines,c.reveal,f+offset),f)
      const a=key.opacity*fade.alpha,scale=(key.scale*fade.zoom*100).toFixed(2)
      const align=st.align==='left'?4:st.align==='right'?6:5
      const clip=fade.wipe<1?`\\clip(0,0,${Math.round(w*fade.wipe)},${h})`:''
      const tags=`{\\an${align}\\pos(${x},${y})\\fscx${scale}\\fscy${scale}\\frz${-key.rotation}\\alpha&H${alpha(a)}&\\4a&H${alpha((shade?.68:st.box)*a)}&${clip}}`
      events.push(`Dialogue: ${i},${start},${stop},${style},,0,0,0,,${tags}${text}`)
    }
  }
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
ScaledBorderAndShadow: yes
WrapStyle: 2
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styles.join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`
}
