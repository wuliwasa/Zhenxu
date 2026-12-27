
import React,{useState,useEffect,useRef,useMemo} from 'react'
import {RotateCcw,Eye,EyeOff,Plus,Minus,Pipette,Blend,Sun,Save,ChevronDown,Check} from 'lucide-react'
import {type Project,type Clip,type Track,clamp,tc,findClip,active,mediaBy} from '../core/model'
import {type RGB,type Secondary,type KeyBand,type Wheel,baseBands,newBand,bandNames,baseWheels,wheelNames,hsl} from '../core/grading'
import {previewKey,flat} from '../core/looks'
import {balance} from '../core/profile'
import {Icon,Button,Modal,Switch,drag,Select,Tabs} from './common'
import {Slide,Fold} from './inspector'
import {useProject,run,call,setDraft,edit,close,popup,toast,url,use,running,fail} from './store'
import {clock} from './clock'
const gradeWith=(c:Clip,s:Secondary)=>({...flat,...c.grade,secondary:{...c.grade?.secondary,...s}})
const preview=(c:Clip,s:Secondary)=>setDraft({...c,grade:gradeWith(c,s)})
const change=(c:Clip,s:Secondary,label:string)=>edit(label,{op:'set',id:c.id,patch:{grade:gradeWith(c,s)}})
const srcFrame=(c:Clip)=>clock.frame>=c.start&&clock.frame<c.start+c.len?clock.frame:c.start+Math.floor(c.len/2)
export function SampleColor({id,gray,i}:{id:string;gray?:boolean;i?:number}){
 const p=useProject(),s=active(p),c=findClip(s,id)?.c
 const [at]=useState(()=>c?srcFrame(c):0)
 const canvas=useRef<HTMLCanvasElement>(null)
 const [status,D]=useState('读取原片…'),[rgb,V]=useState<RGB>(),[mark,M]=useState<number[]>(),[over,O]=useState<RGB>()
 useEffect(()=>{
   let stale=false
   call<string>('color-frame',{clip:id,frame:at}).then(src=>{
     const img=new Image()
     img.onload=()=>{
       const cv=canvas.current
       if(stale||!cv)return
       cv.width=img.naturalWidth;cv.height=img.naturalHeight
       cv.getContext('2d',{willReadFrequently:true})!.drawImage(img,0,0)
       D('')
     }
     img.onerror=()=>D('无法读取取样画面')
     img.src=src
   }).catch(e=>D(e.message))
   return ()=>{stale=true}
 },[id,at])
 const sample=(e:React.PointerEvent,commit=false)=>{
   const cv=canvas.current
   if(!cv||status)return
   const rect=cv.getBoundingClientRect()
   const x=clamp(Math.floor((e.clientX-rect.left)*cv.width/rect.width),0,cv.width-1),y=clamp(Math.floor((e.clientY-rect.top)*cv.height/rect.height),0,cv.height-1)
   const data=cv.getContext('2d')!.getImageData(x-2,y-2,5,5).data
   const values:RGB=[0,0,0]
   let total=0
   for(let j=0;j<data.length;j+=4)if(data[j+3]>100){total++;for(let k=0;k<3;k++)values[k]+=data[j+k]}
   if(!total){O(undefined);return}
   const row=values.map(x=>Math.round(x/total)) as RGB
   O(row)
   if(commit){V(row);M([(x+.5)/cv.width,(y+.5)/cv.height])}
 }
 const accept=async()=>{
   if(!c||!rgb)return
   const [r,g,b]=rgb.map(x=>x/255)
   try{
     if(gray){
       const settings=balance([r,g,b])
       if(await edit('吸管校正白平衡',{op:'set',id,patch:{grade:{...flat,...c.grade,...settings}}}))close()
     }else{
       const [h,s,l]=hsl(r,g,b),bands=structuredClone(c.grade?.secondary?.bands||baseBands())
       const index=i??bands.length
       if(index>=16)throw Error('自定色范围已满，请选择一个自定范围重新取样')
       bands[index]={...newBand(h,s<.08?180:36),low:Math.max(0,s-.32),high:Math.min(1,s+.32),dark:Math.max(0,l-.3),light:Math.min(1,l+.3),rotate:bands[index]?.rotate||0,saturation:bands[index]?.saturation||0,lift:bands[index]?.lift||0}
       if(await change(c,{bands},'从原片采样色域'))close()
     }
   }catch(e){fail(e)}
 }
 const look=over||rgb
 return <Modal title={gray?'取样校正白平衡':'在原片上选取颜色'} heading={<small className="tc">{tc(at,s.fps)}</small>} wide="sample-color"
  footer={<><div className="row grow">{look?<><span className="sample-patch" style={{background:'rgb('+look.join(',')+')'}}/><span className="tc">RGB {look.join(' · ')}</span></>:<span className="subtle">单击画面取样 · 5 × 5 均值</span>}</div><Button onClick={close}>取消</Button><Button disabled={!rgb} className="primary" onClick={accept} icon={Check}>{gray?'校正白平衡':'应用取色'}</Button></>}>
 <div className="sample-inner"><div className="sample-stage">{status&&<span>{status}</span>}<canvas width={640} height={360} ref={canvas} aria-label="原片取色画面" style={{display:status?'none':'block'}} onPointerDown={e=>sample(e,true)} onPointerMove={e=>sample(e)} onPointerLeave={()=>O(undefined)}/>{mark&&<span style={{top:(mark[1]*100)+'%',left:(mark[0]*100)+'%'}}/>}</div></div>
 <p className="subtle">{gray?'点选应呈中性灰或白色的区域，避开过曝的高光。':'依据原片选取色相、饱和度和明度范围，应用后可以继续细调。'}</p></Modal>
}
export function Wheels({c}:{c:Clip}){
 const rings=c.grade?.secondary?.wheels||baseWheels()
 const [j,J]=useState(1),[temp,T]=useState<Wheel[]>()
 const value=(temp||rings)[j]
 const set=(i:number,w:Wheel)=>{
   const wheels=[...rings];wheels[i]=w
   return {wheels}
 }
 const down=(e:React.PointerEvent,i:number)=>{
   if(e.button!==0)return
   J(i)
   const rect=e.currentTarget.getBoundingClientRect()
   let active=rings
   const move=(ev:React.PointerEvent|PointerEvent)=>{
     const x=((ev.clientX-rect.left)/rect.width-.5)*2,y=(.5-(ev.clientY-rect.top)/rect.height)*2
     const scale=Math.max(1,Math.hypot(x,y))
     const next=set(i,[x/scale,y/scale,rings[i][2]])
     active=next.wheels;T(active);preview(c,next)
   }
   move(e)
   drag(e,move,async(_,cancel)=>{
     if(!cancel)await change(c,{wheels:active},wheelNames[i]+'色轮')
     T(undefined);setDraft()
   },'crosshair')
 }
 return <Fold title="分区调色" extra={<Icon icon={RotateCcw} title="重置全部色轮" size={13} onClick={()=>change(c,{wheels:undefined},'重置色轮')}/>}>
  <div className="zx-wheels">{(temp||rings).map(([x,y,l],i)=><div key={i} className={i===j?'picked':''}>
    <button type="button" aria-label={wheelNames[i]+'色轮'} onPointerDown={e=>down(e,i)} onClick={()=>J(i)} title="拖动偏移颜色，双击重置" onDoubleClick={()=>change(c,set(i,[0,0,0]),'重置'+wheelNames[i]+'色轮')}>
     <span style={{left:(x*.5+.5)*100+'%',top:(.5-y*.5)*100+'%'}}/>
    </button>
    <button type="button" onClick={()=>J(i)}>{wheelNames[i]}{x||y||l?<i/>:null}</button>
  </div>)}</div>
  <div className="between"><strong>{wheelNames[j]}</strong><small className="tc">偏移 {Math.round(Math.hypot(value[0],value[1])*100)}%</small>
  <Icon title="重置当前色轮" icon={RotateCcw} size={13} onClick={()=>change(c,set(j,[0,0,0]),'重置'+wheelNames[j]+'色轮')}/></div>
  {['水平','垂直','明度'].map((label,i)=>{
   const patch=(v:number)=>{
     const row:Wheel=[...value];row[i]=v
     if(i<2){const length=Math.sqrt(Math.max(0,1-v*v));row[1-i]=clamp(row[1-i],-length,length)}
     return set(j,row)
   }
   return <Slide key={i+'-'+j} label={label} v={value[i]} min={-100} max={100} scale={100} step={1} preview={v=>preview(c,patch(v))} on={v=>change(c,patch(v),wheelNames[j]+'色轮')}/>
  })}
 </Fold>
}
export function Selective({c}:{c:Clip}){
 const list=c.grade?.secondary?.bands||baseBands()
 const [idx,I]=useState(0)
 const i=Math.min(idx,list.length-1)
 const selected=list[i]
 const label=(j:number)=>j<8?bandNames[j]+'色':'自定 '+(j-7)
 const updated=(a:Partial<KeyBand>)=>({bands:list.map((k,n)=>n===i?{...k,...a}:k)})
 const slider=(key:Exclude<keyof KeyBand,'invert'|'off'>,name:string,min:number,max:number,angle=false)=>{
   const patch=(v:number)=>{
     const k={...selected,[key]:v}
     if(key==='low'&&v>k.high)k.high=v
     if(key==='high'&&v<k.low)k.low=v
     if(key==='dark'&&v>k.light)k.light=v
     if(key==='light'&&v<k.dark)k.dark=v
     return updated(k)
   }
   return <Slide key={key+i} label={name} v={selected[key]} min={min} max={max} scale={angle?1:100} unit={angle?'°':''} preview={v=>preview(c,patch(v))} on={v=>change(c,patch(v),label(i)+' · '+name)}/>
 }
 const remove=async()=>{if(i<8)return;const res=await change(c,{bands:list.filter((_,n)=>n!==i)},'删除自定色域');if(res)I(i-1)}
 const pick=()=>{if(i<8)I(list.length);popup('sample',{id:c.id,i:i>=8?i:undefined})}
 const hold=(e:React.PointerEvent)=>{
   e.currentTarget.setPointerCapture(e.pointerId)
   const temp={...c,grade:gradeWith(c,{bands:list}),[previewKey]:i}
   setDraft(temp)
 }
 return <>
 <Fold title="HSL 色域" extra={<><Icon title="从原片取色" icon={Pipette} disabled={c.adjustment||list.length===16&&i<8} size={14} onClick={pick}/>
  <Icon title="重置全部色域" icon={RotateCcw} size={13} onClick={()=>{I(0);void change(c,{bands:undefined},'重置 HSL')}}/></>}>
   <div className="band-points">{list.map((k,j)=><button key={j} title={label(j)} aria-label={label(j)+'范围'} className={i===j?'chosen':''} onClick={()=>I(j)} style={{'--point':'hsl('+k.hue+' 80% 62%)'} as React.CSSProperties}><i className={k.off?'off':''}/>{k.rotate||k.saturation||k.lift?<em/>:null}</button>)}</div>
   <div className="between">
     <strong>{label(i)}</strong>
     <button className="link" onPointerDown={hold} onLostPointerCapture={()=>setDraft()}>按住看选区</button>
     <div className="row"><Icon title={selected.off?'启用色域':'旁通色域'} icon={selected.off?EyeOff:Eye} size={14} onClick={()=>change(c,updated({off:!selected.off}),'切换色域')}/>
     <Icon title="重置此色域" icon={RotateCcw} size={13} onClick={()=>change(c,updated(i<8?{...baseBands()[i],off:false,invert:false}:{rotate:0,saturation:0,lift:0,off:false,invert:false}),'重置色域调整')}/>
     {i>=8&&<Icon title="删除自定色域" icon={Minus} size={14} onClick={remove}/>}</div>
   </div>
   {slider('rotate','色相',-180,180,true)}{slider('saturation','饱和度',-100,200)}{slider('lift','明度',-100,100)}
 </Fold>
 <Fold title="选区范围" extra={<Switch checked={selected.invert} onChange={invert=>change(c,updated({invert}),'反选颜色')}>反选</Switch>}>
  <div className="band-spectrum" style={{background:'linear-gradient(90deg,'+Array.from({length:13},(_,i)=>'hsl('+(selected.hue-180+i*30)+' 78% 59%)').join(',')+')'}}><span style={{width:selected.width/180*100+'%'}}/></div>
  {slider('hue','中心色',0,360,true)}{slider('width','半径',1,180,true)}{slider('soft','柔和',0,100)}
  {slider('low','最低饱和',0,100)}{slider('high','最高饱和',0,100)}
  {slider('dark','最暗',0,100)}{slider('light','最亮',0,100)}
  <Button icon={Plus} disabled={list.length>=16} onClick={async()=>{if(await change(c,{bands:[...list,newBand(200)]},'添加自定色域'))I(list.length)}}>添加自定色域</Button>
 </Fold></>
}

function execute(p:Project,targets:string[],auto:boolean,source?:string,protect=true,amount=.8){
 const s=active(p)
 clock.stop()
 return run('match-color',{id:p.id,sequence:s.id,revision:p.revision,targets,source,protect,amount,auto})
}
export function WhiteBalance({c}:{c:Clip}){
 const p=useProject(),busy=use('tasks').some(x=>x.kind==='match'&&running(x))
 if(!c.asset)return null
 return <div className="row"><Button className="grow" disabled={busy} icon={Sun} onClick={()=>execute(p,[c.id],true)}>自动校正</Button><Button className="grow" icon={Pipette} onClick={()=>popup('sample',{id:c.id,gray:true})}>取中性灰</Button></div>
}
export function ShotMatch({targets,track}:{targets:Clip[];track?:Track}){
 const p=useProject(),s=active(p)
 const busy=use('tasks').some(x=>x.kind==='match'&&running(x))
 const shots=useMemo(()=>s.tracks.filter(t=>t.type==='video'&&!t.hidden).flatMap(t=>t.clips.filter(c=>c.asset&&!c.hidden).map(c=>({c,t}))).sort((a,b)=>a.c.start-b.c.start),[s])
 const [src,S]=useState(''),[all,A]=useState(false),[protect,P]=useState(true),[amt,L]=useState(.8)
 const c=targets[0]
 const hits=all&&track?track.clips.filter(z=>z.asset&&!z.locked&&!z.hidden):targets.filter(z=>z.asset)
 const ref=shots.find(x=>x.c.id===src)?.c||shots.find(x=>x.c.id!==c.id)?.c
 const match=c.grade?.secondary?.match
 const current=(amount:number,protect:boolean)=>({match:{...match!,amount,protect}})
 const list=hits.filter(z=>z!==ref)
 const unit=targets.length===1
 const a=ref&&mediaBy(p,ref.asset),info=use('info')
 if(!c.asset)return null
 return <Fold title="镜头匹配" open={!!match||!unit}>
   {unit&&match&&<>
     <span className="mint ellipsis" title={match.name}>已匹配 · {match.name}</span>
     <Slide label="匹配量" min={0} max={100} scale={100} unit="%" v={match.amount} preview={v=>preview(c,current(v,match.protect))} on={v=>change(c,current(v,match.protect),'镜头匹配量')}/>
     <div className="between"><Switch checked={match.protect} onChange={v=>change(c,current(match.amount,v),'保护肤色范围')}>保护肤色范围</Switch>
     <button className="link" onClick={()=>change(c,{match:undefined},'移除镜头匹配')}>移除匹配</button></div>
   </>}
   {ref?<>
    <div className="match-src">{a&&info[a.hash]?.thumb?<img src={url(a,'thumb')} width={66} height={41} alt="参考素材缩略图"/>:<Blend size={18}/>}<div><small>参考镜头 · {tc(ref.start,s.fps)}</small><strong className="ellipsis">{ref.name}</strong></div></div>
    <Select label="选择参考镜头" value={ref.id} items={shots.map(({c:x,t},i)=>[x.id,(i+1)+'　'+t.name+' · '+x.name.slice(0,28)])} onChange={S}/>
    {track&&<Switch checked={all} onChange={A}>应用到同轨可见、未锁定片段</Switch>}
    <div className="between"><Switch checked={protect} onChange={P}>保护肤色范围</Switch><Select label="目标匹配量" value={amt} onChange={v=>L(+v)} items={[[.35,'35%'],[.55,'55%'],[.8,'80%'],[1,'100%']]}/></div>
    <Button className="sub" disabled={!list.length||busy} icon={Blend} onClick={()=>execute(p,list.map(z=>z.id),false,ref.id,protect,amt)}>匹配 {list.length} 段颜色</Button>
    <small className="subtle">比较镜头内的亮度分布和色偏，保留参考镜头、特效和上层合成。颜色取样不含遮罩与叠加。</small>
   </>:<small className="subtle">添加另一个镜头即可选作参考。</small>}
   {!unit&&<Button disabled={busy} icon={Sun} onClick={()=>execute(p,hits.map(z=>z.id),true)}>批量白平衡</Button>}
 </Fold>
}
export function ExportLook({c}:{c:Clip}){
 const save=async()=>{
   const file=await run('save-cube',{clip:c.id})
   if(file)toast('已保存 33 阶 CUBE 到工程的调色表文件夹',false,()=>run('reveal',{file}),'查看')
 }
 return <Button icon={Save} className="full" onClick={save} title="包含曲线、色轮、HSL、镜头匹配和 LUT，不含特效">导出当前调色 .cube</Button>
}
