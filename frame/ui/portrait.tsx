import React,{useState,useEffect} from 'react'
import {RotateCcw,LoaderCircle,ScanFace,TriangleAlert} from 'lucide-react'
import {type Asset,type Clip,active,findClip,mediaBy,clamp,sizeLabel,tc} from '../core/model'
import {type PortraitOptions,defaultPortrait,maskSize} from '../core/portrait'
import {Modal,Button,Tabs,Field,Select,Footer,Switch} from './common'
import {Slide} from './inspector'
import {call,useProject,run,popup} from './store'
import {clock} from './clock'
import './portrait.css'
type Preview={url:string;area:number;estimate:number;short:boolean}
export function PortraitDialog({id}:{id:string}){
 const p=useProject(),s=active(p),c=findClip(s,id)?.c,a=mediaBy(p,c?.asset)
 const source=a?.portrait?mediaBy(p,a.portrait.source):a
 if(!a||!c||!source||c.type!=='video')return <Modal title="人像抠像">请先选择一个视频或图片片段。</Modal>
 return <Editor key={id+'-'+a.id} a={a} source={source} c={c}/>
}
function Editor({a,source,c}:{a:Asset;source:Asset;c:Clip}){
 const p=useProject(),s=active(p)
 const [initial]=useState(p.revision),[o,O]=useState<PortraitOptions>(a.portrait&&!a.portrait.subject?a.portrait:defaultPortrait)
 const [bg,B]=useState('grid'),[pos,P]=useState(clamp(clock.frame-c.start,0,c.len-1)),[busy,V]=useState(false)
 const [img,S]=useState<Preview>(),[loading,L]=useState(true),[error,E]=useState('')
 const stale=initial!==p.revision,still=source.kind==='image'||c.freeze
 const patch=(x:Partial<PortraitOptions>)=>O({...o,...x})
 const {w,h}=maskSize(source,o)
 const params={project:p.id,revision:initial,clip:c.id,position:pos,options:o}
 useEffect(()=>{
    if(stale)return
    let ignore=false
    L(true);E('')
    const timer=setTimeout(()=>{
      void call<Preview>('portrait-preview',params).then(x=>{if(!ignore)S(x)}).catch(e=>{if(!ignore)E(String(e.message||e).replace(/^.*?Error: /,''))}).finally(()=>{if(!ignore)L(false)})
    },140)
    return ()=>{ignore=true;clearTimeout(timer);void call('portrait-cancel').catch(()=>{})}
 },[stale,o.quality,o.feather,o.margin,o.invert,pos])
 const apply=async(reset=false)=>{
   V(true)
   const id=await run<string>('portrait',{...params,reset})
   if(id)popup('tasks',{id})
   else V(false)
 }
 return <Modal title="人像抠像" wide="portrait-modal" heading={<span className="cut-name">{source.name}</span>} footer={<Footer busy={busy} disabled={stale||loading||!!error||!img} ok={a.portrait?'更新抠像':'应用抠像'} onOK={()=>apply()} left={a.portrait?<Button icon={RotateCcw} onClick={()=>apply(true)} disabled={busy||stale}>恢复原片</Button>:<small>在工程中保存无损透明副本，{img?'预计占用 '+sizeLabel(img.estimate):'保留完整原片'}</small>}/>}>
 <div className="portrait-grid">
   <section>
    <div className={'portrait-view '+bg}>
     {img&&<img width={source.w} height={source.h} alt="人物透明度预览" src={img.url}/>}
     {loading&&<span role="status"><LoaderCircle className="spin" size={15}/>分析当前帧</span>}
    </div>
    {!still&&<div className="row"><input type="range" aria-label="人像预览位置" min={0} max={c.len-1} value={pos} className="grow" onChange={e=>P(+e.target.value)}/><span className="mono">{tc(c.start+pos,s.fps)}</span></div>}
    <div className="row"><small>检查边缘</small><Tabs small value={bg} onChange={B} items={[[ 'grid','透明'],['black','黑底'],['white','白底'],['green','绿底']]}/><span className="grow"/>{img&&<small>人物占比 {Math.round(img.area*100)}%</small>}</div>
   </section>
   <aside>
    <div className="row"><ScanFace size={17} color="var(--mint)"/><b>本机人物分割</b><span className="grow"/><small>{w} × {h}</small></div>
    <Field label="识别精度"><Select label="识别精度" items={[[256,'快速'],[384,'均衡'],[512,'精细']]} value={o.quality} onChange={v=>patch({quality:+v as PortraitOptions['quality']})}/></Field>
    <Slide label="扩边" v={o.margin} unit=" px" on={margin=>patch({margin})} min={-5} max={5}/>
    <Slide label="羽化" v={o.feather} unit=" px" on={feather=>patch({feather})} min={0} max={8} step={.1}/>
    {!still&&<Slide label="防闪烁" v={o.smooth} scale={100} unit="%" on={smooth=>patch({smooth})} min={0} max={100}/>}
    <Switch checked={o.invert} onChange={invert=>patch({invert})}>反向保留背景</Switch>
    <small>扩边与羽化按识别图尺寸计算。{still?'':'防闪烁在连续帧处理时生效。'}原片与声音保持不变。</small>
    <Button className="smol" icon={RotateCcw} onClick={()=>O(defaultPortrait)}>重置参数</Button>
    {stale||error||img?.short?<div className="portrait-alert" role="alert"><TriangleAlert size={15}/>{stale?'工程已变化，请重新选择。':error||'本帧没有清晰的人物边缘，请换一帧检查，或改用手绘蒙版。'}</div>:null}
   </aside>
 </div>
 </Modal>
}
