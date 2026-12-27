import {active,assert,end,type Project,type Asset} from './model'
import {mix0,mixOf} from './sound'
import type {Op} from './edit'

export type Song={id:string;title:string;group:string;ext:string;added:number;star:boolean;seconds?:number}
export type MusicList={songs:Song[];skipped:number;duplicate:number;added?:number}
export type MusicAction={id:string;project:string;sequence:string;revision:number;start:number;offset:number;whole:boolean;material:boolean}

/** Project media import and placement commit together, so undo leaves no orphan references. */
export function planMusic(p:Project,source:Asset,x:MusicAction){
  const s=active(p)
  assert(p.id===x.project&&s.id===x.sequence&&p.revision===x.revision,'工程已切换或修改，请重新选择配乐')
  assert(source.kind==='audio'&&source.audio&&source.duration>0,'请选择有效的音频文件')
  const existing=p.media.find(a=>a.path.toLowerCase()===source.path.toLowerCase())
  assert(!existing||(!existing.offline&&!existing.changed&&existing.hash===source.hash),'已引用的音频发生变化，请先在素材页重新链接')
  const a=existing||source
  const ops:Op[]=existing?[]:[{op:'import',media:[a]}]
  const {start,offset}=x
  if(x.material)return {ops,asset:a.id,len:0,track:'',created:false}
  assert(Number.isSafeInteger(start)&&start>=0&&Number.isFinite(offset)&&offset>=0&&offset<a.duration,'请选择有效的播放头和音乐起点')
  const full=Math.max(1,Math.round((a.duration-offset)*s.fps))
  let limit=0
  for(const lane of s.tracks)if(lane.type==='video'&&!lane.hidden){
    for(const c of lane.clips)if(!c.hidden&&!c.adjustment)limit=Math.max(limit,end(c))
  }
  if(s.out!=null&&s.out>start&&start>=(s.in??0))limit=limit>start?Math.min(limit,s.out):s.out
  const len=!x.whole&&limit>start?Math.min(full,limit-start):full
  const music=s.tracks.filter(t=>t.type==='audio'&&mixOf(t).role==='music')
  const target=music.find(t=>!t.locked&&!t.muted&&!t.hidden&&!t.clips.some(c=>c.start<start+len&&end(c)>start))
  let name=target?.name||'配乐'
  if(!target){
    assert(s.tracks.length<128,'配乐轨道已满，请先留出空位')
    for(let n=2;s.tracks.some(t=>t.name===name);n++)name='配乐 '+n
    ops.push({op:'newTrack',type:'audio',name},{op:'track',id:'$last',patch:{mix:{...mix0,role:'music'}}})
  }
  const fadeIn=Math.min(Math.floor(len/4),Math.round(s.fps*.4))
  const fadeOut=Math.min(Math.floor(len/3),Math.round(s.fps))
  ops.push({op:'add',asset:a.id,track:target?.id||'$last',start,offset,len,patch:{db:-16,fadeIn,fadeOut}})
  return {ops,asset:a.id,len,track:name,created:!target}
}
