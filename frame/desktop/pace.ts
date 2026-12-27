import {type Project,type Asset,type Sequence,assert,mediaBy,active,makeClip,clamp} from '../core/model'
import {measurePace,newPacePolicy,neutralLook,summarizePace,readPace,updatedChart,type PaceSheet} from '../core/pace'
import {type Policy,type SceneIndex} from '../core/scenes'
import type {MaterialSlice} from '../core/pace-match'
import {colorProbe} from './match'
import {checkAssets} from './projects'
import {detectScenes,savedScenes,region} from './scenes'
import type {Job} from './jobs'

type Progress=Pick<Job,'signal'|'update'|'check'>
function source(p:Project,id:string){
 const a=mediaBy(p,id)
 assert(a&&!a.offline&&!a.changed&&a.kind==='video'&&a.duration>0,'请选择已连接的参考视频')
 return a
}
export async function scanChart(p:Project,id:string,j:Job){
 const a={...source(p,id)}
 await checkAssets([a])
 const raw=await detectScenes(a,j,undefined,active(p).fps,true)
 return {key:region(a,undefined,1,true).key,message:'已扫描参考片 '+raw.frames+' 帧'}
}
export function validPolicy(policy?:Policy):Policy{
 const v=policy||newPacePolicy
 assert(Number.isFinite(v.minimum)&&v.minimum>=0&&v.minimum<=120&&Number.isFinite(v.sensitivity)&&v.sensitivity>=0&&v.sensitivity<=100&&typeof v.gradual==='boolean','切点检测参数无效')
 return {minimum:v.minimum,sensitivity:v.sensitivity,gradual:v.gradual}
}
export async function getChart(p:Project,id:string,key:string,policy?:Policy){
 const a=source(p,id)
 const rate=active(p).fps
 assert(key===region(a,undefined,rate,true).key,'参考片已更换，请重新测量。')
 const data=await savedScenes(a,undefined,rate,true)
 assert(data,'缓存已清理，请重新测量。')
 return measurePace(a,data,rate,validPolicy(policy))
}
export async function refineChart(p:Project,id:string,sheet:PaceSheet){
 const safe=readPace(sheet)
 if(!id)return safe
 const a=source(p,id),data=await savedScenes(a,undefined,active(p).fps,true)
 assert(Math.abs(safe.length/safe.fps-a.duration)<=1/safe.fps+.0001,'参考视频或时长已变化，请重新分析。')
 return data?updatedChart(safe,data):safe
}
export async function chartFor(a:Asset,fps:number,j:Progress,policy?:Policy){
 const x=await detectScenes(a,j,undefined,fps,true)
 return measurePace(a,x,fps,validPolicy(policy))
}
export function sourceSections(a:Asset,index:SceneIndex,fps:number){
 const data=index.profile||[]
 const items:MaterialSlice[]=[]
 let cursor=0,scan=0
 const take=(from:number,to:number)=>{
   if(to-from<1/fps-.000001)return
   while(scan<data.length&&data[scan][0]<from-.000001)scan++
   let l=scan
   while(scan<data.length&&data[scan][0]<to-.000001)scan++
   let r=scan-1
   const low=l,high=r
   while(l<=r&&data[l][4])l++
   while(r>=l&&data[r][4])r--
   if(l>r&&high>=low)return
   if(l>low)from=Math.max(from,data[l][0])
   if(r<high)to=Math.min(to,data[r+1][0])
   if(to-from<1/fps-.000001)return
   const look=summarizePace(data,from,to)
   const mid=(from+to)/2
   let point=mid,best=-1,sig=''
   for(let i=l;i<=r;i++){
     const [t,score,ident,,dark]=data[i]
     if(dark)continue
     const merit=score-.68*Math.abs(t-mid)/(to-from)
     if(merit>best){best=merit;point=t;sig=ident}
   }
   items.push({asset:a.id,in:from,out:to,point,look,still:false,rating:clamp(best,0,1),sig})
 }
 for(const r of index.rows){
    if(r.score<.53)continue
    const hard=r.kind==='cut'
    const lo=hard?r.sec:Math.min(r.from,r.sec)
    const hi=hard?r.sec:Math.max(r.to,r.sec)
    take(cursor,lo)
    cursor=Math.max(cursor,hi)
 }
 take(cursor,a.duration)
 return items
}
export async function measureSource(a:Asset,s:Sequence,j:Progress):Promise<MaterialSlice[]>{
 if(a.kind==='video')return sourceSections(a,await detectScenes(a,j,undefined,s.fps,true),s.fps)
 if(a.kind!=='image')return []
 const buf=await colorProbe(a,makeClip(a,0,s.fps),s,0,j.signal)
 const look=neutralLook()
 let r=0,g=0,b=0,n=0,y=0,sq=0
 const hist=new Uint32Array(256)
 for(let i=0;i<buf.length;i+=4){
   if(buf[i+3]<64)continue
   r+=buf[i];g+=buf[i+1];b+=buf[i+2];n++
   const v=Math.round(.2126*buf[i]+.7152*buf[i+1]+.0722*buf[i+2])
   y+=v;sq+=v*v;hist[v]++
 }
 if(!n)return []
 look.rgb=[r/n/255,g/n/255,b/n/255]
 look.contrast=Math.sqrt(Math.max(0,sq/n-(y/n)**2))/255
 let k=0,sum=0
 look.points=[.035,.13,.29,.5,.71,.87,.965].map(q=>{
    while(k<255&&sum+hist[k]<n*q)sum+=hist[k++]
    return k/255
 })
 return [{asset:a.id,in:0,out:0,still:true,rating:.65,point:0,sig:a.hash,look}]
}
