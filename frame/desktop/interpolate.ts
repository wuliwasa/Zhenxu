import path from 'node:path'
import {type Asset,fpsRate,assert} from '../core/model'
import {type Warp,interpolation} from '../core/retime'
import type {Job} from './jobs'
import {cfg} from './system'
import {framePipe} from './frame-pipe'
import {inputArgs,ingestColor} from './media'
type Work=Pick<Job,'check'|'signal'|'update'>
export type FlowStats={frame:number;cuts:number;interpolated:number;duplicates:number;reversing:boolean}
const fmt=(x:number)=>x.toFixed(9)
export async function motionVideo(a:Asset,w:Warp,dir:string,j:Work){
  j.check()
  const count=Math.round(w.fps*w.seconds),rate=fpsRate(w.fps)
  const fps=rate.a+'/'+rate.b
  const seek=Math.max(0,w.first-Math.max(.55,3/(a.fps||24)))
  const begin=w.first-seek
  const {reverse,curve,span,method}=w
  const {alpha,width,height}={alpha:!!a.alpha,width:a.w,height:a.h}
  const format=alpha?'bgra':'bgr24'
  assert(width*height<=36e6&&Math.max(width,height)<32760,'光流补帧支持 3600 万像素以内的画面，请缩小原片。')
  const params=JSON.stringify({alpha,w:width,h:height,rate:a.fps,count,begin,reverse,curve,span,method})
  const title=interpolation[method!]
  const head=['-hide_banner','-v','error','-nostdin','-nostats','-n']
  const filters=[...ingestColor(a),'scale=iw:ih:flags=bicubic','format='+format,'settb=AVTB'].join(',')
  const input=['-ss',fmt(seek),'-t',fmt(span+begin+.56),...inputArgs(a.path,a)]
  const decoder=[...head,...input,'-map','0:V:0','-an','-vf',filters,'-c:v','rawvideo','-pix_fmt',format,'-threads','1','-fps_mode','passthrough','-enc_time_base','1:1000000','-f','nut','pipe:1']
  const worker=['-I','-B','-X','utf8',path.join(cfg.speech,'interpolate.py'),params]
  const encoder=[...head,'-f','rawvideo','-pix_fmt',format,'-s',width+'x'+height,'-framerate',fps,'-i','pipe:0','-an','-c:v','ffv1','-pix_fmt',alpha?'bgra':'bgr0','-threads','6','-level','3','-g','1','-slicecrc','1','-fps_mode','passthrough','flow.nut']
  const last={} as FlowStats
  await framePipe<FlowStats>(dir,[{name:'读取帧时间戳',bin:cfg.ff,args:decoder},{name:title,bin:path.join(cfg.speech,'python.exe'),args:worker},{name:'补帧编码',bin:cfg.ff,args:encoder}],1,j.signal,record=>{
    if(Number.isSafeInteger(record.frame)){
      Object.assign(last,record)
      const ratio=record.frame/count
      const progress=reverse?(record.reversing?.74+.26*ratio:.74*ratio):ratio
      j.update(.01+.58*progress,(record.reversing?'反向排列':title)+' · '+record.frame+' / '+count+' 帧'+(record.cuts?' · 保护 '+record.cuts+' 处切镜':''))
    }
  })
  assert(last.frame===count&&last.interpolated+last.duplicates===count&&!!last.reversing===!!w.reverse,'补帧数量复检未通过')
  return last
}
