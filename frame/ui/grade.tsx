
import {selectedClips} from '../core/timeline-index'
import React,{useState,useEffect,useRef,useMemo} from 'react'
import {SlidersHorizontal,RotateCcw,Palette,Eye,EyeOff,Timer,ScanEye,Wand2,Copy,Check,FolderInput,Sun,Minus,Plus,ChevronRight,Lock,ChartSpline} from 'lucide-react'
import {type Clip,type Project,type Track,active,mediaBy,clamp,tc,makeClip,isCovering} from '../core/model'
import {looks,type Grade,type Point,type Channel,type Curve,type Look,applyLook,flat,curveAt,straight} from '../core/looks'
import {use,state,set,edit,setDraft,focus,pointTo,useSeq,useProject,url,run,toast,popup,getP,getS} from './store'
import {clock} from './clock'
import {Icon,Select,Button,Tabs,drag,Empty} from './common'
import {Selective,Wheels,ShotMatch,WhiteBalance,ExportLook} from './grading'
import {Slide,Fold} from './inspector'
import {shade} from './shader'
import {useEffectTiles,useTilePreview} from './effect-tiles'
import './grade.css'
const colors={master:'#ecf2f5',red:'#fa8589',green:'#70d7ae',blue:'#6eaaff'}
export function Curves({c}:{c:Clip}){
 const g=c.grade||flat
 const [k,K]=useState<Channel>('master'),[pending,P]=useState<Curve>(),[xy,Hover]=useState<Point>()
 const controls=pending||g.curves[k]||straight
 const patch=(curve:Curve)=>({grade:{...g,curves:{...g.curves,[k]:curve}}})
 const change=(v:Curve)=>edit('调整色彩曲线',{op:'set',id:c.id,patch:patch(v)})
 function xy2(ev:React.PointerEvent|PointerEvent,r:DOMRect):Point{return [clamp((ev.clientX-r.left)/r.width,0,1),clamp(1-(ev.clientY-r.top)/r.height,0,1)]}
 const down=(e:React.PointerEvent<SVGSVGElement>)=>{
   const r=e.currentTarget.getBoundingClientRect(),pos=xy2(e,r)
   const n=controls.findIndex(([x,y])=>Math.hypot((x-pos[0])*r.width,(y-pos[1])*r.height)<10)
   if(e.button===2){if(n>0&&n<controls.length-1)void change(controls.filter((_,i)=>i!==n));return}
   if(e.button!==0)return
   if(n<0&&(controls.length>=18||controls.some(v=>Math.abs(v[0]-pos[0])<.008)))return
   const points=n<0?[...controls,pos].sort((a,b)=>a[0]-b[0]):controls.slice()
   const i=n<0?points.indexOf(pos):n
   const move=(v:PointerEvent|React.PointerEvent)=>{
     const [x,y]=xy2(v,r),nx=i===0?0:i===points.length-1?1:clamp(x,points[i-1][0]+.004,points[i+1][0]-.004)
     points[i]=[nx,y];P(points.slice());Hover([nx,y]);setDraft({...c,...patch(points)})
   }
   move(e);drag(e,move,async(_,cancel)=>{if(!cancel)await change(points);P(undefined);setDraft();Hover(undefined)},'crosshair')
 }
 const list=controls.map(([x,y])=>x*100+','+(1-y)*100).join(' ')
 const gradId='curve-'+c.id
 return <div className="curves">
   <div className="between"><div className="curve-choices">{(Object.keys(colors) as Channel[]).map((ch,i)=><button key={ch} title={['主曲线','红色通道','绿色通道','蓝色通道'][i]} className={ch===k?'active':''} onClick={()=>K(ch)} style={{'--ink':colors[ch]} as React.CSSProperties}>{['RGB','R','G','B'][i]}</button>)}</div>
    <Icon icon={RotateCcw} title="重置当前曲线" size={13} onClick={()=>change(straight)}/></div>
    <div className="curve-surface">
     <svg aria-label="颜色曲线" viewBox="0 0 100 100" preserveAspectRatio="none" onPointerDown={down} onPointerLeave={()=>{if(!pending)Hover(undefined)}} onPointerMove={e=>{if(!pending)Hover(xy2(e,e.currentTarget.getBoundingClientRect()))}}>
      <defs><linearGradient id={gradId} x1="0" y1="1" x2="1" y2="0"><stop stopColor="#101216"/><stop offset="1" stopColor="#353b42"/></linearGradient></defs>
      <rect x="0" y="0" width="100" height="100" fill={'url(#'+gradId+')'}/>
      {[20,40,60,80].map(n=><path key={n} d={`M${n} 0V100 M0 ${n}H100`} fill="none" stroke="#424950" vectorEffect="non-scaling-stroke" strokeWidth=".7"/>)}
      <path d="M0 100L100 0" stroke="#b9cbda66" strokeDasharray="2 2" vectorEffect="non-scaling-stroke"/>
      {(Object.keys(colors) as Channel[]).filter(ch=>ch!==k&&g.curves[ch]).map(ch=><polyline key={ch} points={g.curves[ch]!.map(([x,y])=>x*100+','+(1-y)*100).join(' ')} fill="none" vectorEffect="non-scaling-stroke" stroke={colors[ch]} opacity=".4"/>)}
      <polyline points={list} fill="none" stroke={colors[k]} vectorEffect="non-scaling-stroke" strokeWidth="1.7"/>
     </svg>
     {controls.map(([x,y],i)=><span className="curve-node" key={i} style={{bottom:y*100+'%',left:x*100+'%',background:colors[k]}}/>)}
    </div>
    <div className="between subtle">{xy?<span className="tc">输入 {Math.round(xy[0]*255)}　输出 {Math.round(curveAt(controls,xy[0])*255)}</span>:'单击添加 · 拖动调整 · 右键删除'}</div>
 </div>
}
function Scope(){
 const ref=useRef<HTMLCanvasElement>(null)
 const [mode,M]=useState('wave')
 useEffect(()=>{
   const canvas=ref.current!,g=canvas.getContext('2d')!
   const copy=document.createElement('canvas');copy.width=256;copy.height=144
   const cg=copy.getContext('2d',{willReadFrequently:true})!
   let last=0,timer=0,raf=0,stale=true
   const draw=(tm:number)=>{
     raf=requestAnimationFrame(draw)
     if(tm-last<140||!canvas.clientWidth||!stale&&tm-last<1200)return
     const image=document.querySelector('.output-canvas') as HTMLCanvasElement
     if(!image||!image.width)return
     last=tm;stale=false
     cg.drawImage(image,0,0,256,144)
     const {data}=cg.getImageData(0,0,256,144)
     const w=canvas.width,h=canvas.height,iw=w-50,ih=h-24
     g.clearRect(0,0,w,h)
     g.lineWidth=1;g.font='16px Consolas';g.fillStyle='#80939d';g.strokeStyle='#26323c'
     if(mode==='vector'){
        g.save();g.translate(w/2,h/2)
        for(let i=1;i<=4;i++){g.beginPath();g.arc(0,0,i*ih/8,0,Math.PI*2);g.stroke()}
        for(let i=0;i<6;i++){const a=i*Math.PI/3;g.beginPath();g.moveTo(0,0);g.lineTo(Math.sin(a)*ih*.56,Math.cos(a)*ih*.56);g.stroke()}
        g.globalCompositeOperation='lighter';g.fillStyle='rgba(110,235,193,.26)'
        for(let i=0;i<data.length;i+=4){
          const r=data[i],b=data[i+2],l=r*.2126+data[i+1]*.7152+b*.0722
          g.fillRect((b-l)/1.8556*ih/255,-(r-l)/1.5748*ih/255,2,2)
        }
        g.globalCompositeOperation='source-over'
        for(const [name,hex,r,b,l] of [['R','#f57b80',1,0,.2126],['G','#67d591',0,0,.7152],['B','#72b0ff',0,1,.0722],['Y','#ffdc7a',1,0,.9278],['M','#ed90db',1,1,.2848],['C','#81d8df',0,1,.7874]] as const){
           const x=(b-l)/1.8556*ih,y=-(r-l)/1.5748*ih
           g.fillStyle=hex;g.fillText(name,x+(x<0?-18:8),clamp(y+5,-ih/2+7,ih/2));g.strokeStyle=hex;g.strokeRect(x-5,y-5,10,10)
        }
        g.restore();return
     }
     g.save();g.translate(42,12)
     for(let i=0;i<=4;i++){
       const y=ih*i*.25;g.textAlign='right';g.fillText(String(Math.round((1-i*.25)*255)),-8,y+5)
       g.beginPath();g.moveTo(0,y);g.lineTo(iw,y);g.stroke()
     }
     g.globalCompositeOperation='lighter'
     for(let chan=0;chan<(mode==='wave'?1:3);chan++){
       const color=mode==='wave'?'112,221,186':['255,75,77','73,226,119','59,145,247'][chan]
       const histogram=new Uint32Array(256)
       if(mode==='hist'){
         for(let i=chan;i<data.length;i+=4)histogram[data[i]]++
         const max=Math.max(1,...histogram.slice(1,255))
         g.fillStyle='rgba('+color+',.57)'
         for(let i=0;i<256;i++){const a=Math.min(1,Math.sqrt(histogram[i]/max));g.fillRect(i*iw/256,(1-a)*ih,iw/256,a*ih)}
       }else{
         g.fillStyle='rgba('+color+','+(mode==='wave'?'.14':'.09')+')'
         const n=mode==='wave'?1:3
         for(let i=0;i<data.length;i+=4){
           const x=(((i>>2)%256)/256+chan)*iw/n
           const y=mode==='wave'?data[i]*.2126+data[i+1]*.7152+data[i+2]*.0722:data[i+chan]
           g.fillRect(x,ih*(1-y/255),mode==='wave'?2.4:1.5,2)
         }
       }
     }
     g.restore()
   }
   const mark=()=>{stale=true}
   const off=clock.onPaint(mark)
   raf=requestAnimationFrame(draw)
   return ()=>{off();cancelAnimationFrame(raf)}
 },[mode])
 return <div className="scopes"><div className="between"><strong>示波器</strong><Select label="示波器" items={[[ 'wave','亮度波形'],['rgb','RGB 分量'],['hist','RGB 直方图'],['vector','矢量图']]} value={mode} onChange={M}/></div>
 <canvas aria-label="实时画面示波器" ref={ref} width={600} height={300}/></div>
}
export function GradePanel(){
 const p=useProject(),ids=use('focus'),info=use('info'),s=active(p)
 const targets=useMemo(()=>selectedClips(s,ids).filter(x=>x.c.type==='video'&&!x.track.locked&&!x.c.locked).map(x=>x.c),[s,ids])
 const c=targets[0],a=c&&mediaBy(p,c.asset),src=a&&info[a.hash]?.thumb?url(a,'thumb'):undefined
 const [tab,T]=useState('presets')
 const preview=useTilePreview(tab==='presets'?c?.id:undefined)
 const grid=useEffectTiles({key:tab==='presets'&&c?p.id:null,source:src,fallback:b=>{
   const grad=b.createLinearGradient(0,125,220,0)
   for(const [i,value] of ['#07151e','#406377','#bb9369','#fae9cb'].entries())grad.addColorStop(i/3,value)
   b.fillStyle=grad;b.fillRect(0,0,222,128)
 },draw:(plate,i)=>shade(plate,makeClip(a,0,30,applyLook(looks[i])),p,222,128,128,0)})
 const apply=(look:Look)=>edit('风格 · '+look.name,{op:'set',ids:targets.map(z=>z.id),patch:applyLook(look)})
 const luts=Object.entries(p.luts||{})
 return <aside className="panel grade-panel">
 <div className="grade-top"><Tabs small items={[[ 'presets','色彩风格'],['lut','调色表']]} value={tab} onChange={T}/></div>
 <div className="scroll grade-scroll">
  <Scope/>{targets.length>1&&<ShotMatch targets={targets}/>}
  {!c?<Empty icon={Palette} title="选择一个画面片段">在时间线上点选视频或图片。</Empty>:tab==='presets'?<>
   <div className="between look-count"><strong>风格</strong><small>{targets.length>1?'应用到 '+targets.length+' 段':'悬停试色 · 点击应用'}</small></div>
   <div className="look-grid" ref={grid}>{looks.map(look=><button key={look.name} onPointerEnter={e=>{if(!e.buttons&&!clock.playing)preview.show({...c,...applyLook(look)})}} onPointerLeave={preview.leave} onClick={()=>apply(look)}>
     <canvas width={222} height={128}/><span>{look.name}</span></button>)}</div></>:<>
    <Button className="full" icon={FolderInput} onClick={()=>run('import-cube',{clip:c.id})}>导入 .cube</Button><div style={{height:7}}/><ExportLook c={c}/>
    <p className="subtle">调色表随工程保存。支持 2 到 129 阶 3D CUBE，载入时最多保留 33 阶，实时预览与渲染对外部调色表和二级调色共用 33 阶网格。</p>
    <div className="lut-list"><button className={!c.grade?.lut?'chosen':''} onClick={()=>edit('关闭调色表',{op:'set',id:c.id,patch:{grade:{...flat,...c.grade,lut:undefined}}})}>无调色表</button>
    {luts.map(([key,x])=><button key={key} className={c.grade?.lut===key?'chosen':''} onClick={()=>edit('使用调色表',{op:'set',id:c.id,patch:{grade:{...flat,...c.grade,lut:key}}})}><span className="ellipsis">{x.name}</span><small>{x.size}³</small></button>)}</div>
   </>}
 </div></aside>
}

export function GradeControls({c,t}:{c:Clip;t:Track}){
 const grade=c.grade||flat
 const patch=(x:Partial<Clip>,name:string)=>edit('调色 · '+name,{op:'set',id:c.id,patch:x})
 const controls=(prop:Exclude<keyof Grade,'curves'|'lut'|'secondary'>,label:string,min=-100,max=100,scale=100,step=1,unit='')=><Slide label={label} v={grade[prop]} min={min} max={max} step={step} scale={scale} unit={unit}
 preview={v=>setDraft({...c,grade:{...grade,[prop]:v}})} on={v=>patch({grade:{...grade,[prop]:v}},label)}/>
 const slider=(prop:'contrast'|'saturation'|'brightness'|'hue',label:string,min=0,max=300,scale=100,unit='%')=><Slide label={label} v={c[prop]} min={min} max={max} step={1} scale={scale} unit={unit} preview={v=>setDraft({...c,[prop]:v})} on={v=>patch({[prop]:v},label)}/>
 const reset={...applyLook(looks[0]),grade:undefined}
 const current={grade:c.grade,brightness:c.brightness,saturation:c.saturation,contrast:c.contrast,hue:c.hue}
 const [mode,M]=useState('basic')
 return <div className="properties scroll">
   <div className="prop-head"><span className="ellipsis" title={c.name}>{c.name}</span><button className="link" title="按住查看未调色画面" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setDraft({...c,...reset})}} onLostPointerCapture={()=>setDraft()}>按住对比</button>
   <Icon title="重置调色" icon={RotateCcw} size={14} onClick={()=>patch(reset,'重置')}/></div>
   <div className="prop-tabs grade-tabs"><Tabs small items={[[ 'basic','基础'],['curves','曲线'],['detail','明暗'],['wheels','色轮'],['hsl','HSL']]} value={mode} onChange={M}/></div>
   <Fold title="调色强度">{controls('amount','强度',0,100,100,1,'%')}</Fold>
   {mode==='basic'?<><Fold title="白平衡"><WhiteBalance c={c}/>{controls('warmth','色温')}{controls('tint','色调')}</Fold>
   <Fold title="颜色与曝光">{controls('exposure','曝光',-5,5,1,.05,'EV')}{slider('contrast','对比度')}{slider('brightness','亮度')}{slider('saturation','饱和度',0,400)}{controls('vibrance','自然饱和')}{slider('hue','色相',-180,180,1,'°')}</Fold></>:mode==='curves'?<Fold title="色调曲线"><Curves c={c}/></Fold>:mode==='wheels'?<Wheels c={c}/>:mode==='hsl'?<Selective c={c}/>:<Fold title="明暗分区">{controls('highlights','高光')}{controls('shadows','阴影')}{controls('whites','白色')}{controls('blacks','黑色')}{controls('gamma','伽马',.25,4,1,.01)}{controls('fade','褪色',0,100)}</Fold>}
   <ShotMatch targets={[c]} track={t}/>
   <Fold title="匹配与复查">
    <Button className="sub" icon={Copy} onClick={()=>edit('同轨镜头统一调色',{op:'set',ids:t.clips.filter(x=>!x.locked).map(x=>x.id),patch:current})}>应用到同轨未锁定片段</Button>
    <Button icon={ScanEye} onClick={()=>popup('compare',{clip:c.id})}>对照原片与历史画面</Button>
   </Fold>
 </div>
}
