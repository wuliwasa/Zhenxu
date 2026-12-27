import {snapStamp} from '../core/pts'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {type Asset,type Clip,type Project,assert,active,findClip,clamp,mediaBy} from '../core/model'
import {type SceneFeature,type SceneIndex,type Boundary,sceneNames} from '../core/scenes'
import {atomic,cfg,mediaDir,shortHash} from './system'
import {inputArgs,ingestColor} from './media'
import {framePipe} from './frame-pipe'
import {checkAssets} from './projects'
import type {Job} from './jobs'
type Reporter=Pick<Job,'signal'|'update'|'check'>
type Data={n:number;t:number;profile:SceneFeature[];changes:[number,number,Boundary['kind'],number,number,number][];done?:boolean}
export function region(a:Asset,c?:Clip,fps=1,pace=false){
 const all=!c||a.duration<300||c.len*c.speed/fps>a.duration*.7
 const start=all?0:Math.max(0,Math.floor(c.offset-1))
 const stop=all?a.duration:Math.min(a.duration,Math.ceil(c.offset+c.len*c.speed/fps+1))
 const key=shortHash(JSON.stringify([pace?'movement1':'scene8',a.hash,start,stop]))
 return {start,stop,key}
}
const fileFor=(a:Asset,key:string)=>path.join(mediaDir(a.hash),'shots-'+key+'.json')
function valid(x:SceneIndex,a:Asset,start:number,stop:number,pace=false){
 const look=(d:SceneFeature)=>!pace?d.length===5:d.length===6&&Array.isArray(d[5])&&d[5].length===15&&d[5].every((k,i)=>Number.isFinite(k)&&(i>=4&&i<=6?k>=-3&&k<=3:k>=0&&k<=1))
 return !!x&&Array.isArray(x.profile)&&x.profile.length>0&&x.profile.length<=26000&&x.profile.every(d=>Array.isArray(d)&&look(d)&&Number.isFinite(d[0])&&d[1]>=0&&d[1]<=1&&typeof d[2]==='string'&&/^[a-f0-9]{24}$/.test(d[2])&&Number.isFinite(d[3])&&typeof d[4]==='boolean')&&x.start===start&&x.stop===stop&&Number.isSafeInteger(x.frames)&&x.frames>0&&Array.isArray(x.rows)&&x.rows.length<=150000&&x.rows.every((r,i)=>r&&r.sec>=start&&r.sec<=a.duration&&(!i||r.sec>=x.rows[i-1].sec)&&r.score>=0&&r.score<=1&&r.n>=0&&r.n<x.frames&&Number.isSafeInteger(r.n)&&Object.hasOwn(sceneNames,r.kind)&&r.from>=0&&r.from<=r.sec+.00001&&r.to>=r.sec-.00001)
}
export async function savedScenes(a:Asset,c?:Clip,fps=1,pace=false):Promise<SceneIndex|undefined>{
 const {start,stop,key}=region(a,c,fps,pace)
 if(c&&(start>0||stop<a.duration)){const old=await savedScenes(a,undefined,1,pace);if(old)return old}
 try{
   const file=fileFor(a,key)
   if((await fs.stat(file)).size>32*1024**2)return
   const data=JSON.parse(await fs.readFile(file,'utf8'))
   if(valid(data,a,start,stop,pace))return data as SceneIndex
 }catch{}
}
export async function detectScenes(a:Asset,j:Reporter,c?:Clip,fps=1,pace=false){
 j.check()
 assert(a.kind==='video'&&!a.changed&&!a.offline&&a.duration>0,'场景检测需要在线的视频原片。')
 const {start,stop,key}=region(a,c,fps,pace)
 const old=await savedScenes(a,c,fps,pace)
 if(old)return old
 const vf=[...ingestColor(a),'scale=128:72:flags=area','format=bgr24','settb=AVTB'].join(',')
 const scan=['-hide_banner','-nostdin','-v','error','-nostats',...(start?['-ss',String(start)]:[]),'-t',(stop-start+.02).toFixed(7),...inputArgs(a.path,a),'-map','0:V:0','-an','-vf',vf,'-c:v','rawvideo','-pix_fmt','bgr24','-threads','1','-fps_mode','passthrough','-enc_time_base','1:1000000','-f','nut','pipe:1']
 const step=Math.max(.18,(stop-start)/24000)
 const analyse=['-I','-B','-X','utf8',path.join(cfg.speech,'scenes.py'),JSON.stringify({start,step,pace,rate:clamp(a.fps||30,2,125)})]
 const rows:Boundary[]=[],profile:SceneFeature[]=[]
 let frames=0
 j.update(.01,'逐帧分析 · '+a.name)
 await framePipe<Data>(cfg.speech,[{bin:cfg.ff,args:scan,name:'读取原片'},{bin:path.join(cfg.speech,'python.exe'),args:analyse,name:'逐帧检测切点'}],1,j.signal,v=>{
   for(const [n,sec,kind,score,from,to] of v.changes){
      if(sec<=start||sec>=stop)continue
      const time=snapStamp(a,sec)
      if(time>start&&time<stop)rows.push({n,sec:time,kind,score,from:snapStamp(a,from),to:snapStamp(a,to)})
   }
   assert(rows.length<=150000,'切点过多，请选择较短的时间线片段。')
   profile.push(...v.profile)
   if(v.done)frames=v.n
   j.update(.02+.96*clamp((v.t-start)/(stop-start),0,1),'已扫描 '+v.n+' 帧 · '+rows.length+' 个候选点')
 })
 j.check()
 rows.sort((a,b)=>a.sec-b.sec||b.score-a.score)
 const clean:Boundary[]=[]
 for(const row of rows){
    const prev=clean.at(-1)
    if(prev?.sec===row.sec&&prev.kind===row.kind){
       prev.from=Math.min(prev.from,row.from);prev.to=Math.max(prev.to,row.to)
    }else clean.push(row)
 }
 const result={frames,profile,step,rows:clean,start,stop}
 assert(valid(result,a,start,stop,pace),'视频帧时间信息不完整，请检查原片。')
 await atomic(fileFor(a,key),JSON.stringify(result))
 return result
}
function lookup(p:Project,id:string){
 const s=active(p),hit=findClip(s,id),a=mediaBy(p,hit?.c.asset)
 assert(hit&&a&&hit.c.type==='video'&&!hit.c.freeze&&hit.c.len>=2,'请选择动态视频片段。')
 return {c:hit.c,s,a}
}
export async function analyzeScenes(p:Project,id:string,j:Job){
 const {s,c,a}=lookup(p,id),item={...a}
 await checkAssets([item])
 const result=await detectScenes(item,j,c,s.fps)
 return {key:region(a,c,s.fps).key,message:'已检查 '+result.frames+' 帧，共 '+result.rows.length+' 个候选点'}
}
export async function readSceneJob(p:Project,id:string,key:string){
 const {s,c,a}=lookup(p,id)
 assert(region(a,c,s.fps).key===key,'素材或范围已改变，请重新检测。')
 const result=await savedScenes(a,c,s.fps)
 assert(result,'请重新检测镜头。')
 return result
}
