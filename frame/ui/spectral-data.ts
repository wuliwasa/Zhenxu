import {useEffect,useRef,useState} from 'react'
import {type Span,type Channel,type Spectrum,sampleRate as sr} from '../core/spectral'
import {type Signal,section,windowSize} from '../core/frequency'
import {type Sheet,type Plot} from '../core/spectrum-plot'
import {call} from './store'
type Scope={project:string;revision:number;id:string}
function reason(e:unknown){return String((e as Error).message||e).replace(/^.*?Error: /,'')}
export function useSpectrum(scope:Scope,range:Span,view:Span,log:boolean,side:Channel,plan:Spectrum){
 const [sheet,publish]=useState<Sheet>(),[loading,L]=useState(true),[error,E]=useState('')
 const head=useRef(0),busy=useRef(false),desired=useRef<()=>void>(undefined),worker=useRef<Worker|undefined>(undefined)
 const prior=useRef({image:'',noise:''})
 const src=useRef<{key:string;value:Signal}|undefined>(undefined)
 const noise=useRef<{key:string;value:Signal}|undefined>(undefined)
 useEffect(()=>{
   const w=worker.current=new Worker('./spectrum-worker.js',{type:'module',name:'频谱修音'})
   w.onmessage=({data})=>{
     busy.current=false
     if(data.version===head.current){
       if(data.error)E(data.error);else {E('');publish(data.sheet)}
       L(false)
     }
     desired.current?.()
   }
   w.onerror=()=>{E('本机频谱分析中断，请重新打开修音');L(false);busy.current=false}
   return ()=>{head.current++;desired.current=undefined;w.terminate();worker.current=undefined;void call('spectrum-stop').catch(()=>{})}
 },[])
 useEffect(()=>{
   const version=++head.current
   L(true)
   const drain=()=>desired.current?.()
   const request=async()=>{
      desired.current=undefined
      if(version!==head.current)return
      busy.current=true
      try{
        // Read overlap outside the visible time window for zero-phase edits.
        const guard=Math.min(7*sr,Math.max(2*sr,plan.zones.reduce((n,z)=>z.off||!z.db?n:n+windowSize(plan.size,z),plan.size as number)))
        const span={a:Math.max(range.a,view.a-guard),b:Math.min(range.b,view.b+guard)}
        let loaded=src.current
        if(!loaded||loaded.value.a>span.a||loaded.value.b<span.b){
           const value=await call<Signal>('spectrum',{...scope,span})
           if(!value||version!==head.current)return
           src.current=loaded={key:[span.a,span.b].join('/'),value}
        }
        const {print}=plan
        const noiseKey=print?[print.a,print.b,print.auto].join('/'):''
        if(print&&noise.current?.key!==noiseKey){
           const value=print.a>=loaded.value.a&&print.b<=loaded.value.b?section(loaded.value,print):await call<Signal>('spectrum',{...scope,span:print,profile:true})
           if(!value||version!==head.current)return
           noise.current={key:noiseKey,value}
        }
        const x:Plot={version,view,log,side,plan}
        if(loaded.key!==prior.current.image)x.input=loaded.value
        if(noiseKey!==prior.current.noise)x.source=print?noise.current?.value:null
        worker.current?.postMessage(x)
        prior.current={image:loaded.key,noise:noiseKey}
      }catch(e){
        if(version===head.current){E(reason(e));L(false)}
        busy.current=false
      }finally{
        if(version!==head.current){
          busy.current=false;drain()
        }
      }
   }
   const timer=window.setTimeout(()=>{if(busy.current)desired.current=request;else void request()},45)
   return ()=>{window.clearTimeout(timer);desired.current=undefined;head.current++}
 },[view,side,log,plan])
 return {sheet,loading,error}
}
