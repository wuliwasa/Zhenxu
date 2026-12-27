
import React,{useEffect,useState,useSyncExternalStore} from 'react'
import {Check,Monitor,MonitorPlay,ScreenShare,ScreenShareOff} from 'lucide-react'
import {clamp,tc} from '../core/model'
import {clock} from './clock'
import {mirrorOutput} from './compositor'
import {Button,Modal,Switch} from './common'
import {state,call,close,run,toast,fail,use} from './store'
import {lookup} from './short-map'
import {fromEvent} from '../core/shortcuts'
import './program-output.css'

type Options={screens:{id:number;name:string;w:number;h:number;source:boolean}[];active?:number;full:boolean;pinned:boolean}
let viewer:Window|undefined,detach:(()=>void)|undefined
const listeners=new Set<()=>void>()
const change=()=>listeners.forEach(f=>f())
const listen=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}}
const attached=()=>!!viewer&&!viewer.closed
export const useOutput=()=>useSyncExternalStore(listen,attached)
function disconnect(){
 detach?.();detach=undefined
 viewer=undefined
 change()
}
function finish(){
 disconnect()
 void run('program-close')
}
export function useOutputLifetime(){
 const snap=use('snap')
 useEffect(()=>()=>{if(viewer)finish()},[snap?.project.id])
 useEffect(()=>window.zx.on((event,v:Options)=>{if(event==='program'&&v.active==null&&viewer?.closed)disconnect()}),[])
}
function keyHandler(e:KeyboardEvent){
 if(e.key==='Escape'){e.preventDefault();finish();return}
 if(state.modal||!state.snap||e.repeat)return
 const action=lookup(fromEvent(e))
 if(!action)return
 if(action==='play'){clock.toggle()}
 else if(action==='stop'){clock.stop()}
 else if(action==='prev'||action==='next'){clock.step(action==='prev'?-1:1)}
 else if(action==='bigger'||action==='display'){void run('program-flip')}
 else return
 e.preventDefault()
}
async function start(screen:number,full:boolean,stay:boolean,info:boolean){
 const id=state.snap?.project.id
 disconnect()
 const key=await call('program-start',{screen,full,stay})
 if(!id||state.snap?.project.id!==id){finish();return}
 const win=window.open('about:blank',key,'popup')
 if(!win){finish();throw Error('独立监看窗口没有打开')}
 try{
   const doc=win.document
   doc.title='帧序 · 独立监看'
   const canvas=doc.createElement('canvas')
   canvas.style.cssText='width:100vw;height:100vh;object-fit:contain;display:block'
   doc.body.style.cssText='background:#000;overflow:hidden;margin:0;user-select:none'
   doc.body.replaceChildren(canvas)
   const ctx=canvas.getContext('2d',{alpha:false,desynchronized:true})
   if(!ctx)throw Error('无法建立监看画布')
   viewer=win
   const mirror=(source:HTMLCanvasElement)=>{
     if(win.closed){if(viewer===win)disconnect();return}
     if(canvas.width!==source.width||canvas.height!==source.height){canvas.width=source.width;canvas.height=source.height}
     ctx.drawImage(source,0,0)
     if(info){
       const size=clamp(Math.round(source.height*.032),15,48),x=size,y=source.height-size
       ctx.font='500 '+size+'px Consolas,monospace';ctx.fillStyle='#080909c9'
       const text=tc(clock.frame,clock.fps)
       ctx.fillRect(x*.6,y-size*1.25,ctx.measureText(text).width+x*.8,size*1.65)
       ctx.fillStyle='#fff';ctx.fillText(text,x,y)
     }
   }
   const unsubscribe=mirrorOutput(mirror)
   const ended=()=>{if(viewer===win)disconnect()}
   const dbl=()=>void run('program-flip')
   const drop=(e:Event)=>e.preventDefault()
   win.addEventListener('keydown',keyHandler)
   win.addEventListener('pagehide',ended)
   win.addEventListener('dblclick',dbl)
   win.addEventListener('dragover',drop)
   win.addEventListener('drop',drop)
   win.addEventListener('contextmenu',drop)
   detach=()=>{
    unsubscribe()
    if(!win.closed){
      win.removeEventListener('keydown',keyHandler)
      win.removeEventListener('pagehide',ended)
      win.removeEventListener('dblclick',dbl)
    }
   }
   change()
   close()
   clock.paint()
   toast('独立监看已打开。双击画面全屏，按 Esc 关闭。')
 }catch(e){finish();throw e}
}

export function DisplayDialog(){
 const [data,D]=useState<Options>(),[screen,S]=useState<number>(),[full,F]=useState(false),[stay,P]=useState(false),[info,I]=useState(localStorage['zx-burnin']==='yes'),[busy,B]=useState(false)
 const active=useOutput()
 useEffect(()=>{
  let dead=false
  void run<Options>('program-list').then(d=>{
    if(!d||dead)return
    D(d);S(d.active??d.screens.find(x=>!x.source)?.id??d.screens[0]?.id)
    F(active?d.full:d.screens.length>1);P(active&&d.pinned)
  })
  return ()=>{dead=true}
 },[active])
 async function open(){
  if(screen==null||busy)return
  B(true)
  try{localStorage['zx-burnin']=info?'yes':'no';await start(screen,full,stay,info)}
  catch(e){fail(e)}finally{B(false)}
 }
 return <Modal title="独立监看" wide="medium" footer={<>
  {active&&<Button icon={ScreenShareOff} onClick={()=>{finish();close()}}>关闭监看</Button>}<span className="grow"/>
  <Button onClick={close}>取消</Button><Button icon={ScreenShare} className="primary" disabled={busy||screen==null} onClick={open}>{active?'更新窗口':'打开监看'}</Button>
 </>}>
  <div className="program-displays">
   <p>在指定屏幕查看节目画面，跟随主时间线和预览清晰度。只有主窗口输出声音。</p>
   {data?.screens.map((d,i)=><button key={d.id} aria-pressed={screen===d.id} onClick={()=>{S(d.id);F(!d.source)}}>
    {d.source?<Monitor size={25}/>:<MonitorPlay size={25}/>}
    <span><b>{i+1}　{d.name}</b><small>{d.w} × {d.h}{d.source?'　主窗口所在屏幕':''}{data.active===d.id?'　正在监看':''}</small></span>
    {screen===d.id&&<Check size={16}/>}
   </button>)}
   <div><Switch checked={full} onChange={F}>全屏</Switch><Switch checked={stay} onChange={P}>置顶</Switch><Switch checked={info} onChange={I}>叠加时间码</Switch></div>
   <small>独立窗口内双击切换全屏。按 Esc 关闭独立窗口。只显示实时合成，不显示选框、安全框和参考帧。时间码不会写入导出文件。</small>
  </div>
 </Modal>
}
