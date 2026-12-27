import path from 'node:path'
import {assert,findClip,makeClip,mediaBy,frameAt,type Project,type Sequence} from '../core/model'
import {surface} from '../core/layers'
import {trackingOutput} from '../core/plane'
import {frameBias} from '../core/pts'
import {validPins,type Quad} from '../core/pin'
import type {Job} from './jobs'
import {checkAssets} from './projects'
import {ingestColor,inputArgs} from './media'
import {cfg} from './system'
import {framePipe} from './frame-pipe'
export type Recognition={q:Quad;confidence:number;features:number}
export async function locateRect(p:Project,s:Sequence,id:string,local:number,j:Job){
 const hit=findClip(s,id),c=hit?.c,a=mediaBy(p,c?.asset)
 assert(hit&&c&&a&&a.kind!=='audio'&&!c.hidden&&!hit.track.hidden,'请选择可见的视频或图片。')
 assert(Number.isInteger(local)&&local>=0&&local<c.len&&(!c.rig||c.rig.off)&&!c.steady,'请先关闭运镜或稳像并检查取帧位置。')
 const entry={...a};await checkAssets([entry]);assert(!entry.offline&&!entry.changed,'原片已改变或失联。')
 const scale=Math.min(1,1280/Math.max(a.w,a.h)),w=Math.max(32,Math.round(a.w*scale)),h=Math.max(32,Math.round(a.h*scale))
 const frame=c.start+local,at=frameAt(c,frame,s.fps),seek=Math.floor(Math.max(0,at-.25)*4)/4
 const select=a.kind==='image'?[]:['settb=1/1000000','setpts=PTS-'+Math.round(1e6*(at-seek))+'-'+frameBias(a),'fps='+(s.fps/c.speed).toFixed(8)+':round=up:start_time=0']
 const vf=[...select,...ingestColor(a),'scale='+w+':'+h+':flags=bicubic','format=gray'].join(',')
 const decoder=[...(seek?['-ss',seek.toFixed(6)]:[]),...inputArgs(a.path,a),'-an','-map','0:V:0','-vf',vf,'-frames:v','1','-threads','2','-pix_fmt','gray','-f','rawvideo','pipe:1']
 const worker=['-I','-B','-X','utf8',path.join(cfg.speech,'rectify.py'),String(w),String(h)]
 const found:Recognition[]=[]
 j.say('在本机查找矩形轮廓 · '+(local+1)+' 帧')
 await framePipe<{found:Recognition[]}>(cfg.speech,[{bin:cfg.ff,args:decoder,name:'读取目标帧'},{bin:path.join(cfg.speech,'python.exe'),args:worker,name:'识别参考面'}],1,j.signal,result=>{
    if(Array.isArray(result.found)&&result.found.length<=8)found.push(...result.found)
 },25000)
 j.check()
 const screen=surface(s.w,s.h),virtual=makeClip(screen,c.start,s.fps,{len:c.len,fit:'stretch'})
 const proposals=found.flatMap(item=>{
    if(!validPins([{f:0,q:item.q}],1)||!Number.isFinite(item.confidence)||!Number.isInteger(item.features))return []
    const q=trackingOutput(s,virtual,screen,c,a,frame,item.q)
    if(!validPins([{f:0,q}],1))return []
    return [{...item,q}]
 })
 return {proposals,frame:local,source:id,revision:p.revision,sequence:s.id,message:proposals.length?'找到 '+proposals.length+' 个候选矩形':'没有找到完整矩形，可调整时间或手动标记。'}
}
