import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,Camera,Diamond,Focus,Move,RotateCcw,StepBack,StepForward,Trash2,Undo,Scan} from 'lucide-react'
import {type Clip,type Sequence,type Asset,active,findClip,mediaBy,tc,clamp} from '../core/model'
import {type Pin,type Quad,quadAt,changePin,validPins} from '../core/pin'
import {type PlaneResult} from '../core/plane'
import {atPose} from '../core/world'
import {matchProject,type MatchSettings,type MatchStats} from '../core/registration'
import {guessLens,matchWorld,type MatchDraft,type ObjectChoice} from '../core/registration-kit'
import {use,useProject,run,call,running,fail,close,set,gotoFrame,popup} from './store'
import {Icon,Button,Modal,Select,Footer,NumberBox,Switch,Text,drag,useResize} from './common'
import {mirrorOutput} from './compositor'
import {clock} from './clock'
import './pin.css'
import './registration.css'
const corners=['左上','右上','右下','左下']
const ratios:[number,string][]=[[16/9,'16 ∶ 9'],[4/3,'4 ∶ 3'],[1,'正方形'],[Math.SQRT2,'横 A4'],[Math.SQRT1_2,'竖 A4'],[9/16,'9 ∶ 16'],[.75,'3 ∶ 4']]
const pos=(x:number)=>Math.round(x*100)/100
function reset(w:number,h:number,a:number){
 const v=Math.min(.57,.74*w/h/a)/2,u=v*a*h/w
 return [.5-u,.5-v,.5+u,.5-v,.5+u,.5+v,.5-u,.5+v]
}
export function RegisterDialog({id,draft}:{id:string;draft?:MatchDraft}){
 const p=useProject(),s=active(p),entry=findClip(s,id),c=entry?.c,a=mediaBy(p,c?.asset)
 const reason=!c||!entry||!a||c.type!=='video'?'请在时间线选择一段视频或图片。':entry.track.hidden||c.hidden?'请先显示画面和所在轨道。':c.len>18000?'请先分割片段。当前每次可解算 18000 帧。':c.rig&&!c.rig.off||c.steady?'请先关闭该层运镜或稳像再对齐画面。':''
 if(!c||!a||reason)return <Modal title="平面相机跟踪">{reason}</Modal>
 return <Register key={id} c={c} s={s} a={a} draft={draft}/>
}
function Register({c,s,a,draft}:{c:Clip;s:Sequence;a:Asset;draft?:MatchDraft}){
 const p=useProject(),[base]=useState(p),[start]=useState(clock.frame)
 const stale=p.revision!==base.revision||p.id!==base.id
 const initial=draft?.f??(start>=c.start&&start<c.start+c.len?start-c.start:0)
 const [f,F]=useState(initial),[idx,I]=useState(0),[grid,G]=useState(true)
 const [o,O]=useState<MatchSettings>(draft?.settings??{w:s.w,h:s.h,len:c.len,aspect:16/9,lens:40,height:600,soft:2})
 const [pins,P]=useState<Pin[]>(()=>draft?.pins??[{f:initial,q:reset(s.w,s.h,o.aspect)}])
 const [shape,S]=useState<ObjectChoice>(draft?.shape||'text'),[word,Y]=useState(draft?.word||'帧序')
 const [history,U]=useState<Pin[][]>([]),[msg,M]=useState(''),[manual,A]=useState(!!draft&&pins.length>1)
 const [solver,Z]=useState<{pins:Pin[];o:MatchSettings;result?:MatchStats;error?:string}>()
 const [job,J]=useState(''),[launching,L]=useState(false)
 const ref=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),area=useResize(ref)
 const tasks=use('tasks'),task=tasks.find(k=>k.id===job),pending=launching||!!task&&running(task)
 const current=solver?.pins===pins&&solver.o===o?solver:undefined,solved=current?.result,plane=task?.result?.plane as PlaneResult|undefined
 const [applied,V]=useState(''),[signature,H]=useState('')
 const guess=useMemo(()=>guessLens(pins,s.w,s.h,o.aspect),[pins,s.w,s.h,o.aspect])
 const warning=Math.max(2,Math.min(s.w,s.h)*.004),tall=solved&&solved.max>warning
 const [ack,B]=useState<MatchStats>()
 const q=quadAt(pins,f),key=pins.find(k=>k.f===f),prev=pins.findLast(k=>k.f<f),next=pins.find(k=>k.f>f)
 const w=Math.max(1,Math.min(area.w-40,(area.h-40)*s.w/s.h)),h=w*s.h/s.w
 const xy=[0,2,4,6].map(i=>[q[i]*w,q[i+1]*h])
 const lens=solved?atPose(solved.camera,f):undefined,pr=lens?matchProject(lens,o):undefined
 const map=([u,v]:number[])=>[u*w,v*h]
 const pts=(...a:number[][])=>a.every(v=>v.every(x=>Number.isFinite(x)&&Math.abs(x)<25))?a.map(v=>map(v).join(',')).join(' '):''
 const cornersAt=(z:number)=>pr?[pr.pt(0,0,z),pr.pt(1,0,z),pr.pt(1,1,z),pr.pt(0,1,z)]:[]
 const face=cornersAt(0),lift=cornersAt(.22)
 const setF=(v:number)=>{F(clamp(Math.round(v),0,c.len-1));M('')}
 useLayoutEffect(()=>{
    set({source:undefined})
    const off=mirrorOutput(src=>{
      const view=canvas.current
      if(!view||!src.width)return
      const scale=Math.min(1,1680/Math.max(src.width,src.height)),x=Math.round(src.width*scale),y=Math.round(src.height*scale)
      if(view.width!==x||view.height!==y){view.width=x;view.height=y}
      view.getContext('2d')!.drawImage(src,0,0,x,y)
    })
    return off
 },[])
 useLayoutEffect(()=>{if(!stale){clock.seek(c.start+f);clock.paint()}},[f,stale])
 useEffect(()=>{
   let left=false
   const delay=window.setTimeout(()=>{
     call<MatchStats>('camera-fit',{pins,o}).then(result=>{if(!left)Z({pins,o,result})}).catch(e=>{if(!left)Z({pins,o,error:String(e.message||e).replace(/^.*?Error: /,'').slice(-160)})})
   },110)
   return ()=>{left=true;window.clearTimeout(delay)}
 },[pins,o])
 const record=()=>U(t=>[...t.slice(-29),pins])
 const update=(t:Pin[],keep=true)=>{
   if(!validPins(t,c.len)){M('四角不能交叉、重叠或翻面。');return}
   if(keep)record()
   P(t);M('')
 }
 const move=(q:Quad,keep=true)=>update(changePin(pins,manual||pins.length>1?f:pins[0].f,q),keep)
 const setVal=(i:number,v:number)=>{const t=q.slice();t[i]=clamp(v,0,1);move(t)}
 const dragPoint=(e:React.PointerEvent,i:number)=>{
   if(e.button!==0||pending)return
   e.currentTarget instanceof HTMLElement&&e.currentTarget.focus()
   I(i);record()
   drag(e,m=>{
      const x=(m.clientX-e.clientX)/w,y=(m.clientY-e.clientY)/h
      const u=q.slice()
      if(m.shiftKey){
        for(let j=0;j<2;j++){
          const list=q.filter((_,idx)=>idx%2===j),d=clamp(j?y:x ,-Math.min(...list),1-Math.max(...list))
          for(let k=j;k<8;k+=2)u[k]=clamp(q[k]+d,0,1)
        }
      }else{u[2*i]=clamp(q[2*i]+x,0,1);u[2*i+1]=clamp(q[2*i+1]+y,0,1)}
      move(u,false)
   },(_,back)=>{if(back)P(pins)},'crosshair')
 }
 const scan=async()=>{
   if(pending||stale)return
   M('');L(true);J('');H(JSON.stringify(pins));V('')
   const id=await run('camera-track',{id:c.id,at:f,quad:q,sequence:s.id,revision:p.revision})
   J(id||'');L(false)
 }
 const found=task?.result?.proposals as {q:number[];features:number}[]|undefined
 const detect=async()=>{
   if(pending||stale)return
   M('');L(true);J('');V('')
   const id=await run('camera-detect',{id:c.id,at:f,sequence:s.id,revision:p.revision})
   J(id||'');L(false)
 }
 const useDetected=(i:number)=>{
   const r=task?.result
   if(!found?.[i]||!r||r.revision!==p.revision||r.source!==c.id||r.sequence!==s.id||r.frame!==f){M('取帧位置已改变，请重新识别。');return}
   move(found[i].q);V(job)
 }
 const load=()=>{
   if(!plane||plane.revision!==p.revision||plane.sequence!==s.id||plane.source!==c.id||signature!==JSON.stringify(pins)){M('标记已改变，请从当前帧重新跟踪。');return}
   update(plane.keys);A(true);V(job);setF(plane.missed[0]??plane.anchor)
 }
 const cancel=()=>{if(job&&pending)void run('task',{id:job,action:'cancel'});if(!stale)gotoFrame(start);close()}
 const apply=()=>{
   if(!solved||stale||pending)return
   try{
      const draft:MatchDraft={id:c.id,shape,word,pins,settings:o,f}
      const doc=matchWorld(draft,solved,s.fps)
      popup('world',{match:{doc,draft,at:c.start}})
   }catch(e){fail(e)}
 }
 const ch=(v:Partial<MatchSettings>)=>{M('');O({...o,...v})}
 const chart=solved?.rows.map(r=>(r.f*100/Math.max(c.len-1,1)).toFixed(3)+','+(24-23*Math.min(1,r.error/(warning*2))).toFixed(2)).join(' ')
 return <Modal title="平面相机跟踪" wide="pin-box wide reg-box" heading={<small className="ellipsis">{c.name}　·　{c.len} 帧</small>} onCancel={cancel} footer={<Footer ok="进入三维合成" disabled={stale||!solved||pending||!!tall&&ack!==solved} onOK={apply} onCancel={cancel} left={<><Icon title="撤销标记" icon={Undo} disabled={pending||!history.length} onClick={()=>{P(history.at(-1)!);U(history.slice(0,-1));M('')}}/><small className={'ellipsis grow '+(stale||msg||current?.error?'warn':'subtle')}>{stale?'工程已更改，请重开。':msg||current?.error||(pending?task?.detail||'正在准备跟踪':!current?'正在解算相机':tall&&ack!==solved?'误差较大，请在右侧复核。':'在原视频上方生成独立透明轨，源画面和声音保留。')}</small></>}/>}>
   <div className="pin-root">
     <div className="pin-left">
       <div className="reg-read row"><Camera size={15}/><small className="grow">{lens?'偏航 '+pos(lens.yaw)+'°　俯仰 '+pos(lens.pitch)+'°　横滚 '+pos(lens.roll)+'°':'正在计算机位'}</small><i/>标记<i/>投影</div>
       <div ref={ref} className="pin-stage">
         <div className="pin-pic" style={{width:w,height:h}}>
            <canvas width="960" height="540" ref={canvas}/>
            <svg className="pin-grid" viewBox={`0 0 ${w} ${h}`} width={w} height={h} fill="none">
              <polygon points={xy.map(x=>x.join(',')).join(' ')} stroke="#5af4c9" strokeWidth={1.7} fill="#70edbf0a"/>
              {pr&&<g stroke="#ffca71" strokeWidth={1.15}>
                <polygon points={pts(...face)} strokeDasharray="5 4"/>
                {grid&&<>
                 <polygon points={pts(...lift)} fill="#feca7108"/>
                 {face.map((a,i)=><polyline key={i} points={pts(a,lift[i])}/>)}
                 {[.25,.5,.75].map(u=><g key={u} opacity={.72} strokeDasharray="2 4"><polyline points={pts(pr.pt(u,0),pr.pt(u,1))}/><polyline points={pts(pr.pt(0,u),pr.pt(1,u))}/></g>)}
                 <polyline points={pts(pr.pt(.5,.5),pr.pt(.5,.5,.36))} stroke="#68b8ff" strokeWidth={2.5}/>
                </>}
              </g>}
            </svg>
            {xy.map(([x,y],i)=><button key={i} title={corners[i]+'定位点'} className={'pin-knob'+(idx===i?' active':'')} style={{left:x,top:y}} onPointerDown={e=>dragPoint(e,i)} onKeyDown={e=>{
               if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key)||pending)return
               e.preventDefault();e.stopPropagation();I(i)
               const hor=e.key==='ArrowLeft'||e.key==='ArrowRight',n=i*2+(hor?0:1)
               setVal(n,q[n]+(e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:1)*(e.shiftKey?10:1)/(hor?s.w:s.h))
            }}>{i+1}</button>)}
         </div>
       </div>
       <div className="pin-play">
          <svg className="reg-plot" viewBox="0 0 100 24" role="img" aria-label="各帧角点误差" preserveAspectRatio="none">
           <path d="M0 12.5H100" stroke="#f4ac5d70" strokeDasharray="2 3" vectorEffect="non-scaling-stroke"/>
           {chart&&<polyline points={chart} fill="none" stroke={tall?'#ffca71':'#61ddc5'} strokeWidth={1.35} vectorEffect="non-scaling-stroke"/>}
           <path d={`M${100*f/Math.max(1,c.len-1)} 0v24`} stroke="#eee" vectorEffect="non-scaling-stroke"/>
          </svg>
          <div className="pin-keys">
            {applied&&plane?.missed.map(x=><i key={x} className="plane-low" style={{left:100*x/Math.max(1,c.len-1)+'%'}}/>)}
            {pins.map(k=><button key={k.f} title={tc(c.start+k.f,s.fps)} className={k.f===f?'selected':''} onClick={()=>setF(k.f)} style={{left:100*k.f/Math.max(1,c.len-1)+'%'}}><Diamond size={11} fill="currentColor"/></button>)}
          </div>
          <input type="range" aria-label="定位相机帧" min={0} max={c.len-1} step={1} value={f} onChange={e=>setF(+e.target.value)}/>
          <div className="row">
            <Icon title="前一个角点标记" icon={StepBack} disabled={!prev} onClick={()=>setF(prev!.f)}/>
            <Icon title="前一相机帧" icon={ArrowLeft} onClick={()=>setF(f-1)}/>
            <time className="tc">{tc(c.start+f,s.fps)}</time>
            <Icon title="后一相机帧" icon={ArrowRight} onClick={()=>setF(f+1)}/>
            <Icon title="后一个角点标记" icon={StepForward} disabled={!next} onClick={()=>setF(next!.f)}/>
            <span className="grow"/>
            <Switch checked={grid} onChange={G}>立体网格</Switch>
          </div>
       </div>
     </div>
     <aside className="pin-side scroll">
        <div className="between"><h3>平面与机位</h3><Select label="常见平面比例" value={ratios.some(([k])=>o.aspect===k)?o.aspect:''} items={[[ '', '自定宽高'],...ratios]} onChange={v=>{if(v!=='')ch({aspect:+v})}}/></div>
        <div className="reg-val">
          <label>实际宽高比<NumberBox digits={4} label="实际宽高比" value={o.aspect} min={.1} max={10} step={.01} onChange={aspect=>ch({aspect})}/></label>
          <label>焦距 · 24 mm 片高<NumberBox label="跟踪焦距" value={o.lens} min={8} max={320} unit="mm" digits={1} onChange={lens=>ch({lens})}/></label>
          <label>场景平面高度<NumberBox label="场景平面高度" value={o.height} min={50} max={5000} step={10} digits={0} onChange={height=>ch({height})}/></label>
          <label>平滑半径<NumberBox label="平滑半径" value={o.soft} min={0} max={12} step={1} digits={0} unit="帧" onChange={soft=>ch({soft})}/></label>
        </div>
        {guess?<button className="link" onClick={()=>ch({lens:guess.value})}>试用估算焦距 {guess.value} mm · {guess.n} 个标记</button>:<p className="hint">先填矩形实物的宽高比。倾斜角度合适时会提示估算焦距。</p>}
        <div className="between"><h3>四角标记 · {pins.length}</h3><button className="link" disabled={pending} onClick={()=>move(reset(s.w,s.h,o.aspect))}>按比例居中</button></div>
        <div className="row">
          <Button icon={Focus} className="smol grow" onClick={detect} disabled={pending||stale}>查找矩形</Button>
          {!!found?.length&&task?.result?.frame===f&&<Select label="候选平面" value="" items={[[ '', '选择矩形'],...found.map((_,i):[number,string]=>[i,'矩形 '+(i+1)])]} onChange={v=>{if(v!=='')useDetected(+v)}}/>}
        </div>
        {found&&task?.result?.frame===f&&(found.length?applied!==job?<button className="link" onClick={()=>useDetected(0)}>采用首选矩形 · {found[0].features} 个纹理点</button>:<small>矩形已标记，可微调后双向跟踪。</small>:<small className="warn">未找到完整的平面，请手动标记或换一帧。</small>)}
        <div className="pin-nums" inert={pending}>
          {corners.map((name,i)=><div key={name} className={'row'+(idx===i?' active':'')}><button onClick={()=>I(i)}>{i+1}　{name}</button>{[0,1].map(j=><NumberBox key={j} label={name+(j?' Y':' X')} value={q[2*i+j]*100} min={0} max={100} unit="%" step={.05} digits={3} onChange={v=>setVal(2*i+j,v/100)}/>)}</div>)}
        </div>
        <p className="hint">将四角对准画面中同一块矩形。Shift 拖动整体，方向键微调一像素。</p>
        <div className="row">
          <Button icon={key&&pins.length>1?Trash2:Diamond} className="smol grow" disabled={pending} onClick={()=>{A(true);update(key&&pins.length>1?pins.filter(k=>k!==key):changePin(pins,f,q))}}>{key&&pins.length>1?'删标记':'逐帧标记'}</Button>
          <Button icon={Scan} className="smol grow" disabled={!!c.freeze||a.kind!=='video'||c.len<2||pending||stale} onClick={scan}>双向跟踪</Button>
        </div>
        {pending&&<div className="row"><progress max={1} value={task?.progress||0} className="grow"/><button className="link" disabled={!job} onClick={()=>void run('task',{id:job,action:'cancel'})}>停止</button></div>}
        {task?.state==='error'&&<small className="warn">{task.detail}</small>}
        {plane&&<div className="reg-analysis">
          <small>{plane.count} 处取样 · 置信度均值 {Math.round(100*plane.mean)}%{plane.step>1?' · 每 '+plane.step+' 帧取样':''}</small>
          {plane.missed.length>0&&<button className="link warn" onClick={()=>setF(plane.missed.find(x=>x>f)??plane.missed[0])}>{plane.missed.length} 处可能偏离 · 定位复查</button>}
          {job!==applied?<Button className="smol" onClick={load}>载入跟踪标记</Button>:<small>已载入，允许逐帧修正。</small>}
        </div>}
        <div className="between"><h3>贴合检查</h3><small>{solved?solved.camera.length+' 个相机帧':'解算中'}</small></div>
        {solved&&<div className="reg-analysis">
           <div className="between"><span>角点平均偏差 {pos(solved.mean)} px</span><button className={'link'+(tall?' warn':'')} onClick={()=>setF(solved.worst)}>最大 {pos(solved.max)} px</button></div>
           {tall&&<Switch checked={ack===solved} onChange={v=>B(v?solved:undefined)}>已查看误差，仍使用此机位</Switch>}
           {solved.extra>1&&<small className="warn">相机关键帧精简额外偏差达 {pos(solved.extra)} px，建议缩短范围或增加平滑。</small>}
           <small>{solved.count} 处对比，逐处取四角中的最大偏差。标记本身漂移需看画面复核。</small>
        </div>}
        <div className="between"><h3>放入场景</h3><Select label="跟随物体" value={shape} items={[['text','立体字'],['torus','圆环'],['brick','圆角方块'],['sphere','球体'],['plane','对位板'],['empty','空节点']]} onChange={v=>S(v as ObjectChoice)}/></div>
        {shape==='text'&&<Text label="跟随文字" value={word} limit={80} onCommit={Y}/>}
        <p className="hint">以平面中心为原点，蓝线方向为正 Z 轴。进入三维合成后可加模型、粒子与灯光。</p>
     </aside>
   </div>
 </Modal>
}
