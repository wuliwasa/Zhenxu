import React,{useEffect,useMemo,useRef,useState,useLayoutEffect} from 'react'
import {Download,Upload,ScanLine,LocateFixed,ArrowLeft,ArrowRight,ArrowDown,ArrowUp,Plus,Minus,Eye,EyeOff,RotateCcw,RotateCw,Play,Pause,Trash2,CopyPlus,Check,Layers,Type,Diamond,Bookmark,StepForward,StepBack,Bold,Sparkles,Undo2,Redo2} from 'lucide-react'
import {type Sequence,type Clip,type Track,active,makeClip,defaultStyle,atKey,tc,clamp,findClip} from '../core/model'
import {fontChoices} from '../core/fonts'
import {titlePoster,type Kinetic,type KineticLayer,type Driver,type Ramp,type Indexing,type Order,type WeightKey,type InkType,weight,newLayer,emptyInk,validKinetic,usesKinetic,scaleInk,levelAt,rampLabels,unitLabels,orderLabels,textureLabels,timingLabels} from '../core/kinetic'
import {type LookName,presetInk,letterNames,letterLooks} from '../core/letter-presets'
import {type Typeset,typeset} from '../core/stage-text'
import {letters,remapText} from '../core/typography'
import {layoutText} from '../core/caption'
import {controlledKey} from '../core/control'
import {useProject,close,toast,edit,call,fail,gotoFrame} from './store'
import {Modal,Button,Icon,NumberBox,Select,Footer,Tabs,Switch,useResize,drag} from './common'
import {clock} from './clock'
import {drawText} from './compositor'
import './letters.css'

const key='zx/letter-rigs/1'
import {type UserPack,adaptRig,limitInk,readInk} from '../core/letter-packet'
function library(){
 try{
   const list=JSON.parse(localStorage.getItem(key)||'[]') as UserPack[]
   return list.filter(x=>x&&validKinetic(x.rig)&&typeof x.name==='string'&&Number.isInteger(x.len)&&x.len>0).slice(0,48)
 }catch{return []}
}
const fmt=(n:number)=>String(n).padStart(2,'0')
const fresh=(s:Sequence)=>makeClip(undefined,clock.frame,s.fps,{text:'光影之间',len:Math.round(s.fps*3),kinetic:presetInk('glide',Math.round(s.fps*3),s.fps)})
type StyleTab='time'|'position'|'paint'
export function LettersDialog({id}:{id?:string}){
 const s=active(useProject()),hit=id?findClip(s,id):undefined
 const [c]=useState(()=>hit?.c||fresh(s))
 if(id&&(!hit||hit.c.type!=='text'))return <Modal title="逐字动效">请重新选择一个文字片段。</Modal>
 return <Editor initial={c} track={hit?.track} s={s}/>
}
function paintCanvas(canvas:HTMLCanvasElement,c:Clip,f:number,s?:Sequence){
 const {width:w,height:h}=canvas,ctx=canvas.getContext('2d')!
 ctx.clearRect(0,0,w,h)
 if(c.text)drawText(ctx,c,w,h,controlledKey({w,h},c,f,atKey(c,f)),f,s)
}
const Sample=React.memo(function Sample({id,chosen,select}:{id:LookName;chosen:boolean;select:(id:LookName)=>void}){
 const box=useRef<HTMLCanvasElement>(null)
 const [hover,H]=useState(false)
 const c=useMemo(()=>makeClip(undefined,0,30,{text:'光影',len:62,style:{...defaultStyle(false),size:.47,stroke:.015},kinetic:presetInk(id,62,30)}),[id])
 useEffect(()=>{
   const poster:Partial<Record<LookName,number>>={glide:20,rise:18,fall:9,expand:9,wipe:6,card:26,swing:24,focus:15,flash:25,type:29,sweep:33,glass:23,stamp:20,neon:40,poster:16,ripple:12,signal:6}
   let t=hover?2:(poster[id]??25),raf=0
   const start=performance.now(),draw=()=>{if(box.current)paintCanvas(box.current,c,t)}
   draw()
   const off=clock.onPaint(draw)
   if(hover){
     const update=(now:number)=>{
       const n=Math.floor((now-start)/1000*30)%c.len
       if(n!==t){t=n;draw()}
       raf=requestAnimationFrame(update)
     }
     raf=requestAnimationFrame(update)
   }
   return ()=>{off();cancelAnimationFrame(raf)}
 },[hover,c,id])
 const o=letterLooks[id]
 return <button type="button" title={o.intro} aria-pressed={chosen} className="lt-sample" onPointerEnter={()=>H(true)} onPointerLeave={()=>H(false)} onClick={()=>select(id)}>
    <canvas width="216" height="112" ref={box}/><span>{o.name}</span>{chosen&&<Check size={12}/>}
 </button>
})
function Rigs({choose,active,k,n,assign}:{choose:(id:LookName)=>void;active?:LookName;k:Kinetic; n:number;assign:(k:Kinetic)=>void}){
 const [mode,M]=useState('全部'),[title,T]=useState(''),[user,L]=useState<UserPack[]>(library)
 const file=useRef<HTMLInputElement>(null)
 const store=(list:UserPack[])=>{
   try{localStorage.setItem(key,JSON.stringify(list));L(list);return true}catch{toast('无法保存动效，请检查本机存储空间。',true);return false}
 }
 const save=()=>{
    if(!title.trim())return
    const named=title.trim(),prev=user.find(u=>u.name===named)
    if(prev){toast('名称已被占用，请换一个名称。',true);return}
    if(user.length>=48){toast('已保存 48 组动效，请先移除不再使用的。',true);return}
    if(store([{name:named,len:n,rig:k},...user])){M('自存');T('')}
 }
 const load=async(f:File)=>{
   try{
      if(f.size>limitInk)throw Error('请选择 256 KB 以内的逐字动效文件。')
      const pack=readInk(await f.text()),value=adaptRig(pack,n)
      assign(value);T(pack.name)
      toast('已试用「'+pack.name+'」。需要保留时请点保存文字动效。')
   }catch(e){fail(e)}
 }
 const share=async()=>{
   try{
      const saved=await call<string|undefined>('save-ink',{name:title.trim()||(active?letterLooks[active].name:'自定义动效'),len:n,rig:k})
      if(saved)toast('已导出 '+saved+'，仅包含动效名称、时长和动画参数。')
   }catch(e){fail(e)}
 }
 return <aside className="lt-rigs">
   <input aria-label="导入文字动效文件" type="file" hidden accept=".zxink" ref={file} onChange={e=>{const f=e.currentTarget.files?.[0];if(f)void load(f);e.target.value=''}}/>
   <div className="lt-h"><strong>动效库</strong>
     <Icon title="导入文字动效" size={14} icon={Upload} onClick={()=>file.current?.click()}/>
     <Icon title="导出文字动效" size={14} icon={Download} onClick={share}/>
     <Select label="动效分类" value={mode} items={['全部','标题','质感','字幕','循环','自存']} onChange={M}/></div>
   <div className="lt-collection scroll">
     {mode==='自存'?<>{user.length?user.map((x,i)=><div className="lt-user" key={x.name}>
       <button onClick={()=>{try{assign(adaptRig(x,n))}catch(e){fail(e)}}}><span className="ellipsis">{x.name}</span><small>{x.rig.stack.length} 层</small></button>
       <Icon icon={Trash2} title={'移除 '+x.name} onClick={()=>store(user.filter((_,j)=>j!==i))}/>
     </div>):<p>给下方的动效起名保存，可复用到其他文字。字体和文字内容不会保存在这里。</p>}</>:<>
     {['标题','质感','字幕','循环'].filter(m=>mode==='全部'||mode===m).map(m=><div className="lt-group" key={m}>
       <h4>{m}</h4><div>{letterNames.filter(id=>letterLooks[id].group===m).map(id=><Sample key={id} id={id} chosen={id===active} select={choose}/>)}</div>
     </div>)}</>}
   </div>
   <div className="lt-save"><input value={title} aria-label="动效名称" onChange={e=>T(e.target.value)} placeholder="保存我的动效" maxLength={30} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)save()}}/>
     <Icon icon={Bookmark} title="保存文字动效" onClick={save} disabled={!title.trim()}/></div>
 </aside>
}
function WeightChart({data,c,a,current,seek}:{data:Typeset;c:Clip;a:KineticLayer;current:number;seek:(f:number)=>void}){
 const root=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null)
 const {w,h}=useResize(root)
 const offset=c.typeTime?.offset||0,n=c.typeTime?.duration||c.len
 useLayoutEffect(()=>{
    const cv=canvas.current
    if(!cv||w<=0||h<=0)return
    const d=devicePixelRatio
    cv.width=w*d;cv.height=h*d
    const g=cv.getContext('2d')!
    g.scale(d,d)
    const text=data.data.flat().filter(x=>!x.empty)
    const amount=a.unit==='all'?1:a.unit==='letter'?data.letters:a.unit==='word'?data.words:data.lines
    const rows=clamp(amount,1,Math.max(1,Math.min(22,Math.floor(h/4)))),cols=Math.max(1,Math.min(640,w,c.len))
    const cues=new Map<number,[number,number]>()
    for(const t of text)if(t.light){
      const k=a.unit==='all'?0:a.unit==='letter'?t.glyph:a.unit==='word'?t.word:t.line
      if(!cues.has(k))cues.set(k,t.light)
    }
    for(let j=0;j<rows;j++){
      const index=Math.round(j*(amount-1)/Math.max(1,rows-1))
      for(let i=0;i<cols;i++){
         const t=offset+Math.round(i*(c.len-1)/Math.max(1,cols-1))
         const value=weight(a,t,n,index,amount,cues.get(index))
         g.fillStyle=value<0?'#f6b369':'#67e1bf'
         g.globalAlpha=.045+Math.min(1,Math.abs(value))*.84
         g.fillRect(i*w/cols,j*h/rows,w/cols+.25,h/rows-1)
      }
    }
    g.globalAlpha=1
    if(a.driver==='manual')for(const q of a.times||[]){
       const x=(q.at+a.start-offset)*w/Math.max(1,c.len-1)
       g.fillStyle='#fee692';g.save();g.translate(x,h/2);g.rotate(Math.PI/4);g.fillRect(-4,-4,8,8);g.restore()
    }
 },[a,w,h,n,offset,data,c.len])
 return <div ref={root} className="lt-chart" role="slider" tabIndex={0} title="色块亮度表示各字词受动效影响的程度，黄点为手动关键帧" aria-label="逐字动画位置" aria-valuenow={current} aria-valuemax={c.len-1} aria-valuemin={0}
  onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();seek(current+(e.key==='ArrowRight'?1:-1))}}}
  onPointerDown={e=>{if(e.button)return;const b=root.current!.getBoundingClientRect();const move=(p:{clientX:number})=>seek(Math.round((c.len-1)*(p.clientX-b.left)/b.width));move(e);drag(e,move)}}>
  <canvas ref={canvas}/><i style={{left:clamp(current/Math.max(1,c.len-1)*100,0,100)+'%'}}/>
 </div>
}

type Tune={k:Kinetic;layer?:KineticLayer;frame:number;duration:number;clip:Clip;cursor:number;seek:(f:number)=>void;change:(data:Partial<KineticLayer>)=>void;paint:(data:Partial<Kinetic>)=>void;points:Typeset}
const Row=({label,children}:{label:string;children:React.ReactNode})=><div className="lt-row"><span>{label}</span>{children}</div>
const Int=({v,title,min,max=1e6,unit='帧',on}:{v:number;title:string;min:number;max?:number;unit?:string;on:(v:number)=>void})=><NumberBox value={v} min={min} max={max} digits={0} unit={unit} label={title} onChange={on}/>
function Knob({v,title,min,max,step=1,scale=1,unit='',on}:{v:number;title:string;min:number;max:number;step?:number;scale?:number;unit?:string;on:(v:number)=>void}){
 return <Row label={title}><input type="range" min={min} max={max} step={step} aria-label={title+'滑杆'} value={v*scale} onChange={e=>on(+e.target.value/scale)}/>
   <NumberBox min={min} max={max} step={step} digits={step>=1?0:2} label={title} unit={unit} value={v*scale} onChange={n=>on(n/scale)}/></Row>
}
function Timing({layer:a,clip,frame,duration,change,seek,points}:Tune){
 if(!a)return <p>先添加一个动画层。</p>
 const count=Math.max(1,a.unit==='letter'?points.letters:a.unit==='word'?points.words:a.unit==='line'?points.lines:1)
 const first=Math.floor(a.range[0]*count/100)+1,last=Math.ceil(a.range[1]*count/100)
 const keys=a.times||[],offset=clip.typeTime?.offset||0
 const at=frame+offset-a.start
 const sel=keys.find(q=>q.at===at)
 const store=(times:WeightKey[])=>change({times:times.sort((a,b)=>a.at-b.at)})
 const set=(value:number,ease:Ramp=sel?.ease||'soft')=>store([...keys.filter(q=>q.at!==at),{at,value,ease}])
 const go=(driver:Driver)=>change({driver,...(driver==='manual'&&!keys.length?{times:[{at:0,value:100,ease:'easeOut'},{at:Math.max(1,Math.min(a.length,duration-1)),value:0,ease:'soft'}]}:{})})
 const start=(i:number)=>Math.round((i-1)*1000000/count)/10000+.0000001
 const stop=(i:number)=>Math.round(i*1000000/count)/10000-.0000001
 const oldStart=keys.filter(q=>q.at<at).at(-1),next=keys.find(q=>q.at>at)
 const span=a.start+a.length+(a.unit==='all'?0:a.delay)
 return <div className="lt-props">
  <Row label="驱动方式"><Select label="驱动方式" value={a.driver} items={Object.entries(timingLabels)} onChange={v=>go(v as Driver)}/></Row>
  <Row label="划分"><Select label="动画单元" value={a.unit} items={Object.entries(unitLabels)} onChange={v=>change({unit:v as Indexing})}/>
    <Select label="出现顺序" value={a.order} disabled={a.driver==='spoken'||a.unit==='all'} items={Object.entries(orderLabels)} onChange={v=>change({order:v as Order})}/></Row>
  {a.unit!=='all'&&<Row label="作用范围">
    <Int min={1} max={last} title="首个单位" unit="" v={first} on={v=>change({range:[v===1?0:Math.max(0,start(v)+.0001),a.range[1]]})}/>
    <small>至</small>
    <Int min={first} max={count} title="最后单位" unit={' / '+count} v={last} on={v=>change({range:[a.range[0],v===count?100:stop(v)-.0001]})}/>
  </Row>}
  {a.order==='shuffle'&&a.unit!=='all'&&<Row label="随机种子"><Int title="随机种子" unit="" min={0} v={a.seed} on={seed=>change({seed})}/></Row>}
  {a.driver!=='manual'&&a.driver!=='wave'&&<Row label="运动曲线"><Select label="运动曲线" value={a.ramp} items={Object.entries(rampLabels)} onChange={v=>change({ramp:v as Ramp})}/></Row>}
  <Row label={a.driver==='leave'?'距结尾':'时间偏移'}><Int title="动画偏移" v={a.start} min={-1e6} on={start=>change({start})}/></Row>
  {a.driver!=='manual'&&<Row label={a.driver==='wave'?'循环周期':a.driver==='spoken'?'强调时间':'单次时长'}><Int title="单次动画时长" v={a.length} min={1} on={length=>change({length})}/></Row>}
  {a.unit!=='all'&&a.driver!=='spoken'&&<Row label="首尾错开"><Int title="首尾错开" v={a.delay} min={0} on={delay=>change({delay})}/></Row>}
  <Knob v={a.amount} min={0} max={200} unit="%" title="层强度" on={amount=>change({amount})}/>
  {a.driver==='manual'&&<>
    <div className="lt-keyline">
      <Icon icon={StepBack} title="上一个强度关键帧" disabled={!oldStart} onClick={()=>oldStart&&seek(oldStart.at+a.start-offset)}/>
      <span>权重键　{sel?'◆':'◇'}</span>
      <NumberBox value={levelAt(keys,at)} min={-200} max={200} disabled={at<0} label="关键帧权重" unit="%" digits={1} onChange={v=>set(v)}/>
      <Icon icon={Diamond} title={sel?'删除强度关键帧':'添加强度关键帧'} active={!!sel} disabled={at<0||(sel?keys.length===1:keys.length>=256)} onClick={()=>sel?store(keys.filter(x=>x!==sel)):set(levelAt(keys,at))}/>
      <Icon icon={StepForward} title="下一个强度关键帧" disabled={!next} onClick={()=>next&&seek(next.at+a.start-offset)}/>
    </div>
    <Row label="离开曲线"><Select label="离开曲线" value={sel?.ease||'soft'} items={Object.entries(rampLabels)} disabled={!sel} onChange={ease=>sel&&set(sel.value,ease as Ramp)}/></Row>
    <p>在下方时间图定位，添加关键帧并设置动画影响程度。0% 使用原始排版，100% 完全应用变换。每个单位都按首尾错开值平移。</p>
  </>}
  {a.driver==='spoken'?<p>{clip.cues?.length?'沿用词级时码，可到精修文字里校准。':'暂无词级时间，当前按字词长度估算。'}选择「变换」可改高亮颜色、缩放和上移距离。</p>:
   a.driver!=='manual'&&a.driver!=='wave'&&<p className={span>=duration?'lt-attention':''}>{span>=duration?'动画比片段长，部分动作可能没有结束。':'单次时长控制各字动作。首尾错开指最后一个字比第一个字晚多少帧。'}</p>}
 </div>
}
function Transform({layer:a,change}:Tune){
 if(!a)return <p>先添加一个动画层。</p>
 return <div className="lt-props">
  <Row label="偏移"><NumberBox label="文字水平偏移" value={a.dx} min={-25} max={25} step={.05} unit="字宽" onChange={dx=>change({dx})}/>
    <NumberBox label="文字垂直偏移" value={a.dy} min={-25} max={25} step={.05} unit="字高" onChange={dy=>change({dy})}/></Row>
  <Row label="缩放"><NumberBox label="文字横向缩放" value={a.sx} min={-500} max={600} unit="%" onChange={sx=>change({sx})}/>
    <NumberBox label="文字纵向缩放" value={a.sy} min={-500} max={600} unit="%" onChange={sy=>change({sy})}/></Row>
  <Row label="轴心"><NumberBox label="文字轴心水平" value={a.origin[0]} min={-200} max={300} unit="%" onChange={x=>change({origin:[x,a.origin[1]]})}/>
    <NumberBox label="文字轴心垂直" value={a.origin[1]} min={-200} max={300} unit="%" onChange={y=>change({origin:[a.origin[0],y]})}/></Row>
  <Knob v={a.turn} min={-2880} max={2880} title="旋转" unit="°" on={turn=>change({turn})}/>
  <Knob v={a.pitch} min={-1080} max={1080} title="上下翻" unit="°" on={pitch=>change({pitch})}/>
  <Knob v={a.yaw} min={-1080} max={1080} title="左右翻" unit="°" on={yaw=>change({yaw})}/>
  <Knob v={a.skew} min={-80} max={80} title="倾斜" unit="°" on={skew=>change({skew})}/>
  <Knob v={a.tracking} min={-200} max={800} title="字距" scale={100} unit="%" on={tracking=>change({tracking})}/>
  <Knob v={a.opacity} min={0} max={100} title="不透明度" unit="%" on={opacity=>change({opacity})}/>
  <Knob v={a.blur} min={0} max={100} title="虚焦" scale={100} unit="%" on={blur=>change({blur})}/>
  <Row label="强调色"><input type="color" value={a.color} aria-label="动效强调色" onChange={e=>change({color:e.target.value,mix:a.mix||100})}/>
    <NumberBox label="强调色混合量" value={a.mix} min={0} max={100} unit="%" onChange={mix=>change({mix})}/></Row>
  <p>设置动画作用最强时的画面。入场从这里恢复到原样，出场由原样变化到这里。轴心按当前字、词、行或整段计算。</p>
 </div>
}

function Surface({k,paint}:Tune){
 return <div className="lt-props">
   <Row label="填充方式"><Select label="文字填充方式" value={k.paint} items={Object.entries(textureLabels)} onChange={v=>paint({paint:v as InkType})}/></Row>
   {(k.paint==='gradient'||k.paint==='shine')&&<>
     <Row label="起止颜色"><input aria-label="起始颜色" type="color" value={k.top} onChange={e=>paint({top:e.target.value})}/><input aria-label="结束颜色" type="color" value={k.bottom} onChange={e=>paint({bottom:e.target.value})}/></Row>
     <Knob title="渐变角度" unit="°" v={k.angle} min={-360} max={360} on={angle=>paint({angle})}/>
     {k.paint==='shine'&&<Row label="扫光周期"><Int title="扫光周期" min={1} v={k.cycle} on={cycle=>paint({cycle})}/></Row>}
   </>}
   <Knob title="发光" unit="%" v={k.glow} min={0} max={100} scale={100} on={glow=>paint({glow})}/>
   <Row label="光晕颜色"><input type="color" aria-label="光晕颜色" value={k.rim} onChange={e=>paint({rim:e.target.value})}/></Row>
   <Knob title="厚度" unit="%" v={k.depth} min={0} max={70} scale={100} on={depth=>paint({depth})}/>
   <Knob title="厚度方向" unit="°" v={k.direction} min={-360} max={360} on={direction=>paint({direction})}/>
   <Row label="侧面颜色"><input aria-label="侧面颜色" type="color" value={k.side} onChange={e=>paint({side:e.target.value})}/></Row>
   <Knob title="阴影距离" unit="%" v={k.shadow} min={0} max={100} scale={100} on={shadow=>paint({shadow})}/>
   <Knob title="行距" unit="%" v={k.line} min={50} max={300} scale={100} on={line=>paint({line})}/>
   <p>材质对整段生效。厚度为平面轮廓延展，独立相机和灯光可用「三维合成」制作。</p>
 </div>
}
function Editor({initial,track,s}:{initial:Clip;track?:Track;s:Sequence}){
 const p=useProject(),[revision]=useState(p.revision)
 const [c,C]=useState(()=>({...initial,kinetic:initial.kinetic||presetInk(initial.caption?'bounce':'glide',initial.len,s.fps)}))
 const [page,T]=useState<StyleTab>('time'),[idx,I]=useState(0)
 const [which,Q]=useState<LookName|undefined>(()=>track&&initial.kinetic?undefined:initial.caption?'bounce':'glide')
 const [playing,D]=useState(!track||!initial.kinetic),[frame,F]=useState(clamp(clock.frame-c.start,0,c.len-1))
 const [guides,R]=useState(false),[moving,V]=useState(false)
 const [all,A]=useState(false),[busy,B]=useState(false),[background,G]=useState('dark'),[still,Z]=useState(''),[show,H]=useState(true)
 const [fonts,L]=useState<string[]>([])
 const [history,U]=useState<{past:typeof c[];next:typeof c[]}>({past:[],next:[]})
 const stamp=useRef({key:'',time:0}),rafTime=useRef(0)
 const canvas=useRef<HTMLCanvasElement>(null),stage=useRef<HTMLDivElement>(null)
 const {w,h}=useResize(stage)
 const k=c.kinetic,style=c.style!,layer=k.stack[idx]
 const duration=c.typeTime?.duration||c.len
 const stale=p.revision!==revision
 const fps=s.fps,box=Math.min((w-8)/s.w,(h-8)/s.h)
 const resolution=Math.min(1,1600/Math.max(s.w,s.h))
 const [cw,ch]=[Math.max(2,Math.round(s.w*resolution)),Math.max(2,Math.round(s.h*resolution))]
 const data=useMemo(()=>typeset(c,layoutText(c,s.w,s.h).lines),[c,s.w,s.h])
 const scope=track?.clips.filter(x=>x.id!==initial.id&&!!x.caption===!!initial.caption&&!x.locked)||[]
 const seek=(n:number)=>{D(false);F(clamp(Math.round(n),0,c.len-1))}
 const patch=(data:Partial<typeof c>,id='')=>{
   const merge=id&&stamp.current.key===id&&performance.now()-stamp.current.time<480
   stamp.current={key:id,time:performance.now()}
   U({past:merge?history.past:[...history.past.slice(-47),c],next:[]})
   C({...c,...data});Q(undefined)
 }
 const undo=(redo=false)=>{
    const {past,next}=history,q=redo?next.at(-1):past.at(-1)
    if(!q)return
    if(frame>=q.len)F(q.len-1)
    D(false);stamp.current={key:'',time:0};C(q);Q(undefined);I(Math.min(idx,Math.max(0,q.kinetic.stack.length-1)))
    U(redo?{past:[...past,c],next:next.slice(0,-1)}:{past:past.slice(0,-1),next:[...next,c]})
 }
 const assign=(rig:Kinetic)=>{patch({kinetic:rig});I(0);T('time');F(0);D(true);rafTime.current=performance.now()}
 const changing=useRef(assign);changing.current=assign
 const choose=useMemo(()=>(id:LookName)=>{changing.current(presetInk(id,duration,fps));Q(id)},[duration,fps])
 const paint=(part:Partial<Kinetic>)=>patch({kinetic:{...k,...part}},'paint-'+Object.keys(part)[0])
 const change=(part:Partial<KineticLayer>)=>patch({kinetic:{...k,stack:k.stack.map((x,j)=>j===idx?{...x,...part}:x)}},idx+'-'+Object.keys(part)[0])
 const act=(cmd:'copy'|'new'|'drop'|'up'|'down')=>{
    const list=k.stack.slice()
    let key=idx
    if(cmd==='drop'){list.splice(idx,1);key=clamp(idx-1,0,Math.max(0,list.length-1))}
    if(cmd==='new'||cmd==='copy'){
       list.push(cmd==='new'?newLayer({opacity:0,dy:.6}):structuredClone(layer))
       key=list.length-1
    }
    if(cmd==='up'||cmd==='down'){
       key=idx+(cmd==='up'?-1:1)
       ;[list[key],list[idx]]=[list[idx],list[key]]
    }
    patch({kinetic:{...k,stack:list}});I(key)
    if(!list.length)T('paint')
    else if(cmd==='new')T('time')
 }
 const save=async(remove=false)=>{
    if(stale||busy||!c.text?.trim())return
    B(true);D(false)
    const kinetic=remove?undefined:c.kinetic
    const opts={kinetic,style,text:c.text,marks:c.marks,cues:c.cues,x:c.x,y:c.y}
    const ops:any[]=track?[{op:'set',id:c.id,patch:remove?{kinetic}:opts}]:[{op:'newTrack',type:'text',name:'动态标题'},{op:'text',track:'$last',text:c.text,patch:opts,len:c.len,start:c.start}]
    if(track&&all)for(const x of scope){
       const adapted=kinetic?scaleInk(kinetic,(x.typeTime?.duration||x.len)/duration):undefined
       ops.push({op:'set',id:x.id,patch:{kinetic:adapted}})
    }
    if(await edit(remove?'移除逐字动效':'设置逐字动效',ops,!track)){
       close()
       if(!track)gotoFrame(titlePoster(c))
    }
    B(false)
 }
 useEffect(()=>{
    clock.stop()
    let live=true
    void call<string[]>('world-fonts').then(list=>{if(live)L(list.filter(x=>/^[\w\u3400-\u9fff .()-]{1,90}$/.test(x)))},()=>{})
    return ()=>{live=false}
 },[])
 useEffect(()=>{
   if(background!=='frame'||still)return
   let live=true
   call<string>('letters-frame',{id:track?c.id:undefined,project:p.id,revision,frame:c.start+frame}).then(url=>{if(live)Z(url)}).catch(e=>{if(live){G('dark');fail(e)}})
   return ()=>{live=false}
 },[background,still])
 useLayoutEffect(()=>{
    if(!canvas.current)return
    const render=()=>{if(canvas.current)paintCanvas(canvas.current,show?c:{...c,kinetic:undefined},frame,s)}
    render()
    return clock.onPaint(render)
 },[c,frame,cw,ch,show])
 useEffect(()=>{
    if(!playing)return
    let r=0,t0=performance.now(),start=frame>=c.len-1?0:frame
    const tick=(now:number)=>{
       if(rafTime.current){t0=rafTime.current;start=0;rafTime.current=0}
       const v=start+Math.floor(Math.max(0,now-t0)*fps/1000)
       F(Math.min(c.len-1,v%(c.len+Math.round(.28*fps))))
       r=requestAnimationFrame(tick)
    }
    r=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(r)
 },[playing,c.len,fps])
 const props:Tune={k,change,paint,layer,frame,clip:c,cursor:idx,duration,seek,points:data}
 const blocked=stale||!!track?.locked||!!initial.locked
 const movable=!blocked&&!initial.keys.length&&!initial.bindings?.length&&!initial.rig
 const relocate=(e:React.PointerEvent<HTMLCanvasElement>)=>{
   if(e.button!==0||!movable)return
   const b=e.currentTarget.getBoundingClientRect(),x=e.clientX,y=e.clientY
   let last=c
   V(true);D(false)
   drag(e,v=>{
     const snap=(q:number,size:number)=>{
       if(!v.altKey)for(const f of [.5,.1,.9])if(Math.abs(q-f)*size<5)return f
       return clamp(q,0,1)
     }
     const dx=v.clientX-x,dy=v.clientY-y
     const nx=v.shiftKey&&Math.abs(dx)<Math.abs(dy)?c.x:snap(c.x+dx/b.width,b.width)
     const ny=v.shiftKey&&Math.abs(dx)>=Math.abs(dy)?c.y:snap(c.y+dy/b.height,b.height)
     last={...c,x:nx,y:ny}
     C(last)
   },(_,cancel)=>{
     V(false)
     if(cancel)C(c)
     else if(last.x!==c.x||last.y!==c.y)patch({x:last.x,y:last.y})
   },'move')
 }
 const changeLength=(len:number)=>{
   const next=scaleInk(k,len/duration)
   if(!validKinetic(next)){toast('关键帧长度超出限制。',true);return}
   seek(0);patch({len,kinetic:next},'len')
 }
 const presets=useMemo(()=>Array.from(new Set([style.font,'Microsoft YaHei','SimHei','KaiTi','SimSun','Arial',...fonts])),[style.font,fonts])
 return <Modal title="逐字动效" wide="lt-modal" heading={<span className="lt-note">{track?.name||'新建标题'}　{tc(c.start,fps)}　·　{c.len} 帧</span>}
   footer={<Footer disabled={blocked||!c.text?.trim()} busy={busy} ok={track?'应用动效':'添加到时间线'} onOK={()=>save()}
     left={<>{track&&initial.kinetic&&<Button disabled={blocked||busy} onClick={()=>save(true)}>移除动效</Button>}{!!scope.length&&<Switch checked={all} onChange={A}>同时应用到本轨其余 {scope.length} 条{c.caption?'字幕':'标题'}</Switch>}
      {stale&&<small className="warn">工程有更新，请重新打开。</small>}</>}/>}>
  <div className="lt-ui">
    <Rigs choose={choose} k={k} n={duration} active={which} assign={assign}/>
    <section className="lt-middle">
      <div className="lt-h">
        <Icon icon={Undo2} disabled={!history.past.length} title="撤销动效修改" onClick={()=>undo()}/><Icon icon={Redo2} title="重做动效修改" disabled={!history.next.length} onClick={()=>undo(true)}/>
        <Select label="动效背景" value={background} items={[[ 'dark','深色背景'],['check','透明网格'],['light','浅色背景'],['frame','工程定帧']]} onChange={v=>{G(v);if(v==='frame')Z('')}}/>
        <Icon title="标题安全框和中心线" icon={ScanLine} active={guides} onClick={()=>R(!guides)}/>
        <Icon title="文字位置居中" icon={LocateFixed} disabled={!movable} onClick={()=>patch({x:.5,y:.5})}/>
        <span className="grow"/>
        {!track&&<label className="lt-duration">时长<Int title="新增标题时长" min={1} max={Math.round(fps*7200)} v={c.len} on={changeLength}/></label>}
        <Switch checked={show} onChange={H}>显示动效</Switch>
      </div>
      <div className="lt-stage" ref={stage}>
        <div className={'lt-screen '+background} style={{width:Math.max(1,box*s.w),height:Math.max(1,box*s.h)}}>
         {background==='frame'&&still&&<img alt="" src={still}/>}
         <canvas width={cw} height={ch} ref={canvas} aria-label="逐字动效预览" className={movable?'lt-move':''} onPointerDown={relocate}
            title={movable?'拖动文字，Shift 限制方向，Alt 暂停吸附':'已有运动路径或锁定，请回到时间线调整位置'}/>
         {(guides||moving)&&<div className="lt-safe"><i/><span/><b/></div>}
         {moving&&<small className="lt-readout">X {Math.round(c.x*s.w)}　Y {Math.round(c.y*s.h)}</small>}
         {background==='frame'&&!still&&<small>正在读取背景…</small>}
        </div>
      </div>

      <div className="lt-transport">
        <Icon icon={playing?Pause:Play} active={playing} title={playing?'暂停动画':'播放动画'} onClick={()=>D(!playing)}/>
        <Icon icon={ArrowLeft} title="上一帧" onClick={()=>seek(frame-1)}/>
        <Icon icon={ArrowRight} title="下一帧" onClick={()=>seek(frame+1)}/>
        <input type="range" aria-label="动效预览位置" min={0} max={c.len-1} value={frame} onChange={e=>seek(+e.target.value)}/>
        <time>{tc(frame,fps)}</time>
      </div>
      <div className="lt-copy">
        <textarea rows={2} value={c.text} maxLength={6000} aria-label="动效内容" onChange={e=>patch(remapText(c,e.target.value),'text')}/>
        <div>
          <Family value={style.font} items={presets} select={font=>patch({style:{...style,font}},'font')}/>
          <Icon icon={Bold} title="动效字体加粗" active={style.bold} onClick={()=>patch({style:{...style,bold:!style.bold}})}/>
          <input type="color" value={style.fill} aria-label="动效文字原色" onChange={e=>patch({style:{...style,fill:e.target.value}},'fill')}/>
          <NumberBox label="动效字号" value={style.size*Math.min(s.w,s.h)} min={Math.ceil(Math.min(s.w,s.h)*.009)} max={Math.floor(Math.min(s.w,s.h)*.6)} unit="px" onChange={v=>patch({style:{...style,size:v/Math.min(s.w,s.h)}},'size')}/>
        </div>
      </div>
      <div className="lt-head"><span>{layer?unitLabels[layer.unit]+' · '+timingLabels[layer.driver]:'动画层'}</span><small>{frame+1} / {c.len} 帧</small><span className="grow"/><small>{c.typeTime?'沿用裁切前的时间位置':data.letters+' 个字形'}</small></div>
      {layer?<WeightChart c={c} a={layer} data={data} current={frame} seek={seek}/>:<p>可添加动画层，或只保留材质。</p>}
      {which&&<span className="lt-explain ellipsis">{letterLooks[which].name}　{letterLooks[which].intro}</span>}
    </section>
    <aside className="lt-edit">
      <div className="lt-h"><strong>动画层</strong><span className="lt-note">{k.stack.length} / 6</span><span className="grow"/>
       <Icon icon={Plus} title="新增动画层" disabled={k.stack.length>=6} onClick={()=>act('new')}/>
       <Icon icon={CopyPlus} title="复制动画层" disabled={!layer||k.stack.length>=6} onClick={()=>act('copy')}/>
       <Icon icon={Trash2} title="删除动画层" disabled={!layer} onClick={()=>act('drop')}/>
      </div>
      <div className="lt-layers">
        {k.stack.map((a,i)=><div key={i} className={idx===i?'chosen':''}>
          <Icon icon={a.off?EyeOff:Eye} size={14} title={(a.off?'启用':'停用')+'第 '+(i+1)+' 层'} onClick={()=>paint({stack:k.stack.map((x,j)=>i===j?{...x,off:!x.off}:x)})}/>
          <button aria-pressed={idx===i} onClick={()=>I(i)}><time>{fmt(i+1)}</time><span>{timingLabels[a.driver]}</span><small>{unitLabels[a.unit]}</small></button>
          {idx===i&&<>
            <Icon icon={ArrowUp} size={13} title="动画层上移" disabled={!i} onClick={()=>act('up')}/>
            <Icon icon={ArrowDown} size={13} title="动画层下移" disabled={i>=k.stack.length-1} onClick={()=>act('down')}/>
          </>}
        </div>)}
      </div>
      <Tabs<StyleTab> small value={page} items={[[ 'time','时序'],['position','变换'],['paint','材质']]} onChange={T}/>
      <div className="lt-scroll">
       {page==='time'?<Timing {...props}/>:page==='position'?<Transform {...props}/>:<Surface {...props}/>}
      </div>
      <div className="lt-bottom"><Switch checked={!k.off} onChange={v=>paint({off:!v})}>启用动效</Switch><button className="link" onClick={()=>assign(emptyInk())}>清空动画和材质</button></div>
    </aside>
  </div>
 </Modal>
}
function Family({value,items,select}:{value:string;items:string[];select:(value:string)=>void}){
 const cb=useRef(select)
 cb.current=select
 return useMemo(()=><Select label="动效字体" items={fontChoices(value,items)} value={value} onChange={v=>cb.current(v)}/>,[value,items])
}
