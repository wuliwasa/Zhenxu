import {active,assert,clamp,lengthOf,end,type Project,type Sequence} from '../core/model'
import {limit,toHex,type Trace,type Filter,validFilter} from '../core/modulate'
import {preRoll} from '../core/rack'
import {audioBuses,audioPass} from './audio-pass'
import {ff,makeTemp,discardTemp,progressArgs} from './system'
import {Job} from './jobs'
import {checkAssets} from './projects'
export type TraceRequest=Filter&{track?:string;from:number;to:number}
export async function traceLevels(p:Project,s:Sequence,opt:TraceRequest,j:Job,progress=(q:number,d:string)=>j.update(q,d)):Promise<Trace>{
 const {from,to,low,high,band,channel}=opt
 const selected=s.tracks.find(t=>t.id===opt.track)
 const fps=s.fps,frames=to-from
 assert(!opt.track||!!selected&&selected.type!=='text'&&!selected.muted,'请启用声音轨道')
 assert(Number.isSafeInteger(from)&&Number.isSafeInteger(to)&&frames>=1&&frames<=limit&&from>-1e8&&to<1e8&&frames/fps<=900,'单次声音分析支持 1 至 16,000 帧，最长 15 分钟，请按段进行')
 assert(validFilter(opt),'频率范围或声道设置无效')
 const first=Math.max(0,from),hi=Math.min(lengthOf(s),to)
 assert(first<hi,'控制范围与时间线没有重叠')
 const tail=Math.max(0,...s.tracks.filter(t=>!t.muted&&(!selected||t.id===selected.id)).map(t=>Math.ceil(preRoll(t.rack)*s.fps)))
 const lo=Math.max(0,first-tail)
 const plan={p,seq:s,w:s.w,h:s.h,video:false,audio:true,subs:false,stemId:opt.track||undefined}
 const sound=audioBuses(plan,lo,hi),buses=sound.buses.filter(({track:t,batches})=>batches.some(batch=>batch.some(c=>end(c)+Math.ceil(preRoll(t.rack)*s.fps)>first)))
 assert(buses.length,'所选范围未找到可分析的声音，请检查轨道、片段和静音状态')
 const sources=new Set(buses.flatMap(x=>x.batches.flat().map(c=>c.asset)))
 const check=p.media.filter(a=>sources.has(a.id)).map(a=>({...a}))
 await checkAssets(check);assert(!check.some(a=>a.offline||a.changed),'有原始声音离线或已被修改，请先重连')
 const dir=await makeTemp()
 try{
  progress(0,'读取混音 · '+(selected?.name||'总线'))
  const file=await audioPass(plan,buses,sound.many||!!tail,lo,hi,dir,j,(q,d)=>progress(q*.65,d),first)
  j.check()
  const chain=['aformat=sample_fmts=flt:channel_layouts=stereo']
  if(low>0)chain.push('highpass=frequency='+low+':poles=2:precision=f64')
  if(high<24000)chain.push('lowpass=frequency='+high+':poles=2:precision=f64')
  let data='00'.repeat(first-from),frame=first,n=0,samples=0,sum=0,carry=Buffer.alloc(0)
  const boundary=(f:number)=>Math.round(f*48000/fps)-Math.round(first*48000/fps)
  let next=boundary(first+1)
  const finish=()=>{
    const db=10*Math.log10(Math.max(1e-12,sum/Math.max(1,samples)))
    data+=toHex(db);sum=0;samples=0;next=boundary(++frame+1)
  }
  await ff(['-i',file,'-af',chain.join(','),'-ac','2','-ar','48000','-c:a','pcm_f32le','-f','f32le','-progress','pipe:2','pipe:1'],{
    cwd:dir,nice:true,signal:j.signal,errLine:progressArgs(v=>progress(.65+.34*v,'提取逐帧能量'),(hi-first)/fps),
    chunk:b=>{
      const buf=carry.length?Buffer.concat([carry,b]):b
      const z=buf.length-buf.length%8
      for(let k=0;k<z&&frame<hi;k+=8){
        const l=buf.readFloatLE(k),r=buf.readFloatLE(k+4)
        const e=channel==='left'?l*l:channel==='right'?r*r:(l*l+r*r)*.5
        sum+=Number.isFinite(e)?e:0;samples++
        if(++n>=next)finish()
      }
      carry=Buffer.from(buf.subarray(z))
    }
  })
  assert(n>=boundary(hi)-2,'声音长度不完整，请检查源文件')
  if(frame<hi)finish()
  data=data.padEnd(frames*2,'0').slice(0,frames*2)
  assert(data.length===frames*2,'帧数对应失败')
  assert(/[1-9a-f]/.test(data),'此范围或声道为静音，请选择其他轨道、频段或时间')
  return {low,high,channel,band,name:(selected?.name||'总混音').slice(0,128),start:from,data,rate:fps}
 }finally{await discardTemp(dir)}
}
