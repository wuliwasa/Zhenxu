import {type Project,type Sequence,type Clip,type Track,type Report,type QC,tc,end} from '../core/model'
import {optical,type Optic,lensAt,hasOptics} from '../core/optics'
import {instructions,type Goal} from './intents'
import {opticHint} from './optic-command'
import {reviewRounds} from './review-guard'
import {captureLights,type LightSample} from '../desktop/light-check'
import {log,reportError} from '../desktop/system'
import {type Job} from '../desktop/jobs'

type Exposure={above:number;mean:number;contrast:number}
export function lightStats({planes,w,h}:LightSample):Exposure{
 let high=0,value=0,square=0
 const n=w*h
 for(let i=0;i<n;i++){
    const u=(planes[i]-64)/876
    value+=u;square+=u*u
    if(u>.982)high++
 }
 const mean=value/n
 return {above:high/n,mean,contrast:Math.sqrt(Math.max(0,square/n-mean*mean))}
}
export function loss(a:Exposure,b:Exposure){
 const white=b.above-a.above
 const faded=(a.contrast-b.contrast)/Math.max(.04,a.contrast)
 const lift=b.mean-a.mean
 return Math.max(0,(white-.082)*2.6,lift-.265,Math.min(lift-.115,faded-.44))
}
const pc=(m:number)=>(100*m).toFixed(1)+'%'
const isLight=(e:Optic)=>!e.off&&optical[e.kind].group==='光线'
const caution=/(?:强度|浓度|混合|亮度|设为|维持|锁定|控制在)\D{0,5}\d|[0-9]\s*%|过曝|冲白|高调|刺眼|爆闪|炫目|白场|白光|闪白|强烈|梦幻|不(?:要|用)?(?:自动)?(?:变|改|调|处理|动|降低|减弱)(?:画面|光|效果|参数|强度|亮度|特效)|保持原|保持参数|不要返工|按原值/
function damp(x:Optic,factor:number){
 const v=x.v.slice();v[0]*=factor
 const a:Optic={...x,v}
 if(x.keys?.[0])a.keys={...x.keys,0:x.keys[0].map(k=>({...k,v:k.v*factor}))}
 return a
}
export function lightSamplePoints(c:Clip,list:Optic[]){
 const len=c.len-1
 const points=new Set<number>([.17,.5,.83].map(v=>Math.round(len*v)))
 for(const e of list)for(const i of [0,3])for(const key of e.keys?.[i]||[])points.add(key.f)
 const weight=(f:number)=>list.reduce((a,x)=>a+lensAt(x,0,f)*Math.max(.01,lensAt(x,3,f)),0)
 const best=[...points].reduce((hi,f)=>weight(f)>weight(hi)?f:hi,Math.round(len*.5))
 return [...new Set([best,Math.round(len*.17),Math.round(len*.83)])].map(f=>c.start+f)
}
function copyWith(s:Sequence,t:Track,c:Clip,optics:Optic[]){
 const clip={...c,optics}
 const track={...t,clips:t.clips.map(x=>x===c?clip:x)}
 return {...s,tracks:s.tracks.map(x=>x===t?track:x)}
}
function note(a:Exposure,b:Exposure){
 return '高亮像素 '+pc(a.above)+' → '+pc(b.above)+'，平均亮度 '+pc(a.mean)+' → '+pc(b.mean)
}
type Grade={at:number;base:Exposure;result:Exposure;risk:number}
/** Compare against the same composite with only this layer's light passes off.
 * Avoid changing an existing hand-adjusted effect or an explicit strength.
 * Every accepted retry gets a full recheck over exactly the same sample frames.
 */
export async function reviewOptics(p:Project,src:Sequence,s:Sequence,goal:Goal,job:Job,report:Report,notes:string[],allowed?:Set<string>){
 const prompt=instructions(goal.prompt)
 const request=opticHint(prompt)
 if(goal.mode==='subtitles'||goal.mode==='edit'&&!request)return
 const shots=s.tracks.filter(t=>!t.hidden&&t.type==='video').flatMap(t=>t.clips.filter(c=>!c.hidden&&hasOptics(c)&&c.optics?.some(isLight)&&(!allowed||allowed.has(c.id))).map(c=>({t,c}))).sort((a,b)=>a.c.start-b.c.start)
 if(!shots.length)return
 const original=src.tracks.flatMap(t=>t.clips.filter(c=>c.optics?.some(isLight)))
 const count=Math.min(8,shots.length)
 const rounds=caution.test(goal.prompt)||goal.mode==='audit'||!request&&goal.mode!=='repair'?0:reviewRounds(goal)
 let frames=0,changed=0,worked=0,bypassed=0
 for(let j=0;j<count;j++){
    const index=Math.round((shots.length-1)*j/Math.max(1,count-1))
    const {c,t}=shots[index],stack=c.optics!
    const prior=original.filter(x=>x.adjustment===c.adjustment&&x.asset===c.asset&&x.start<end(c)&&end(x)>c.start).flatMap(x=>x.optics||[])
    const lights=stack.filter(isLight)
    const fresh=goal.mode==='repair'?lights:lights.filter(x=>!prior.some(e=>e.kind===x.kind))
    const candidates=new Set(fresh)
    const change=rounds&&!c.locked&&!t.locked&&fresh.length>0
    const baseline=copyWith(s,t,c,stack.filter(x=>!isLight(x)))
    const points=lightSamplePoints(c,lights).slice(0,Math.min(3,Math.floor(18/count)))
    const sample=async(seq:Sequence)=>(await captureLights(p,seq,points,job.signal,()=>job.checkpoint())).map(lightStats)
    try{
      job.update(.705,`同帧检查光效 · ${j+1} / ${count}`)
      const refs=await sample(baseline)
      const assess=async(seq:Sequence)=>{
         const list:Grade[]=[],measurements=await sample(seq)
         for(const [i,at] of points.entries()){
            const base=refs[i],result=measurements[i]
            list.push({at,base,result,risk:loss(base,result)})
         }
         return list.sort((a,b)=>b.risk-a.risk)[0]
      }
      const first=await assess(s)
      let check=first,accepted:Optic[]|undefined,factor=1,step=0
      for(let i=0;change&&i<rounds&&check.risk>0;i++){
         const level=i===0?.62:.36
         const next=stack.map(x=>candidates.has(x)?damp(x,level):x)
         const test=await assess(copyWith(s,t,c,next))
         if(test.risk>=check.risk)continue
         check=test;accepted=next;factor=level;step=i+1
      }
      if(accepted){
        c.optics=accepted;changed++
        const reason=tc(first.at,s.fps)+' · '+note(first.base,first.result)+'。第 '+step+' 轮光效复修，把 '+fresh.map(x=>optical[x.kind].label).join('、')+' 的混合量调至原值的 '+Math.round(factor*100)+'%，复查同一组画面'+(check.risk?'仍有提示。':'已通过。')
        notes.push(reason);job.say(reason)
      }
      worked++;frames+=points.length
      if(check.risk>0){
        report.issues.push({name:'光效高亮待复核',clip:c.id,kind:'warn',f:check.at,end:end(c),detail:note(check.base,check.result)+'。对照的是该镜头关闭光效后的画面。请核对高光纹理和光源范围。'})
      }
    }catch(e){
       job.check();log('同帧检查光效',e);bypassed++
       report.issues.push({name:'光效抽检未完成',kind:'warn',clip:c.id,f:c.start,detail:'请在合成工作区核对光效。'+reportError(e).slice(0,130)})
    }
 }
 report.checks.push(`光效同帧抽检 ${worked}/${shots.length} 段 · ${frames} 对画面 · 10 位亮度与高光占比 · 自动调整 ${changed} 段${bypassed?' · 取样异常 '+bypassed+' 段':''}`)
 report.issues.sort((a,b)=>a.f-b.f)
}
