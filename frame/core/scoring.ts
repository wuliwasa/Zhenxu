import {spokenCues} from './story-pass'
import {active,assert,clamp,end,makeClip,newKey,type Asset,type Project,type Word} from './model'
import {mixOf,speakRanges,type Interval} from './sound'
import {isSong,pictureEnd,usableSong} from './direct-review'
import {planMusic,type Song} from './music'

// Labels are hints, never proof of what a recording contains.
const moods=[
 /紧张|悬疑|压迫|危机|危险|追逐|恐怖|谜|惊悚|倒计时|tension|suspense/i,
 /动作|追逐|战斗|热血|震撼|爆发|运动|卡点|燃|逆袭|战场|激昂|史诗|action|epic/i,
 /轻松|搞笑|日常|欢快|快乐|活泼|喜剧|可爱|趣味|happy|funny/i,
 /思念|伤感|遗憾|悲|孤独|离别|伤心|催泪|sad/i,
 /温暖|温馨|钢琴|抒情|温柔|爱情|回忆|浪漫|治愈|piano|warm/i,
 /科普|知识|科幻|科技|未来|探索|讲解|纪录|访谈|口播|介绍|轻音乐|氛围|背景|ambient/i,
 /古风|古代|历史|中国|长安|仙侠|江湖|国风|水墨|古琴|传统|武侠/
]
const clean=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s_.·\-]/g,'')
export function rankSongs(list:Song[],hint:string,query='',duration=0){
 const q=clean(query),text=clean(hint),want=moods.filter(m=>m.test(hint))
 const matches=[]
 for(const song of list){
   const key=clean(song.group+' '+song.title)
   if(q&&!key.includes(q))continue
   const title=clean(song.title)
   const score=(title.length>=2&&text.includes(title)?100:0)+want.filter(m=>m.test(key)).length*10+
      (song.star?2:0)+(duration&&song.seconds?(song.seconds>=duration?1:song.seconds<duration*.2?-4:0):0)
   matches.push({score,song})
 }
 return matches.sort((a,b)=>b.score-a.score).map(x=>x.song)
}

export type Score={op:'score';asset?:string;musicId?:string;start?:number;end?:number;offset?:number;db?:number}
export function checkScore(x:Score){
 assert(x?.op==='score'&&Object.keys(x).every(k=>['op','asset','musicId','start','end','offset','db'].includes(k)),'score 只接受 asset 或 musicId、start、end、offset、db')
 assert(!(x.asset&&x.musicId)&&[x.asset,x.musicId].every(id=>id===undefined||typeof id==='string'&&!!id&&id.length<=128),'配乐只选一个素材或曲库编号')
 assert([x.start,x.end].every(n=>n===undefined||Number.isSafeInteger(n)&&n>=0),'配乐起止点请使用时间线整数帧')
 assert(x.offset===undefined||Number.isFinite(x.offset)&&x.offset>=0,'配乐源偏移请使用非负秒数')
 assert(x.db===undefined||Number.isFinite(x.db)&&x.db>=-48&&x.db<=0,'请将配乐音量设为 -48 到 0 dB')
}
export function scorePlan(p:Project,a:Asset,x:Score,words?:ReadonlyMap<string,readonly Word[]>){
 checkScore(x)
 const s=active(p),limit=pictureEnd(s),start=x.start??0,stop=x.end??limit,offset=x.offset??0,db=x.db??-18
 assert(usableSong(a),'请选择可用的配乐音频')
 assert(limit>0&&start<stop&&stop<=limit,'请先剪好画面，配乐起止帧须落在画面时长内')
 assert(offset<a.duration,'配乐起点超过曲长')
 const len=Math.min(stop-start,Math.round((a.duration-offset)*s.fps))
 assert(len>0,'剩余音乐不足一帧，请调整偏移')
 // A separate call may score a later scene, but retries cannot double the same bed.
 const marked=new Set(p.media.filter(isSong).map(a=>a.id))
 assert(!s.tracks.some(t=>t.type==='audio'&&!t.hidden&&!t.muted&&
   t.clips.some(c=>!c.hidden&&!c.muted&&(mixOf(t).role==='music'||marked.has(c.asset!))&&c.start<start+len&&end(c)>start)),'该区间已有配乐。请保留现有配乐，或先在副本上调整区间，避免重复叠音。')
 const plan=planMusic(p,a,{project:p.id,sequence:s.id,revision:p.revision,id:'',material:false,start,offset,whole:true})
 const op=plan.ops.at(-1)!
 assert(op.op==='add','无法创建配乐片段')
 const lane=s.tracks.find(t=>t.id===op.track)
 assert(!lane||lane.db>-60,'配乐轨音量已调至静音，请先核对混音')
 const fadeIn=Math.min(Math.floor(len/4),Math.round(s.fps*.38))
 const fadeOut=Math.min(Math.floor(len/3),Math.round(s.fps*.9))
 const c=makeClip(a,start,s.fps,{len,offset,db})
 // Merge nearby speech to avoid pumping. A pre-existing track sidechain already ducks voice tracks.
 const bus=speakRanges(p,s)
 const auto=!!(lane&&mixOf(lane).duck)
 const ranges:Interval[]=auto?[]:bus.slice()
 // A voice sidechain cannot hear dialogue embedded in the picture track.
 const add=(l:number,r:number)=>{
   if(auto){
     let i=0,j=bus.length
     while(i<j){const mid=(i+j)>>>1;if(bus[mid][1]<=l)i=mid+1;else j=mid}
     for(;i<bus.length&&bus[i][0]<r;i++){
       if(bus[i][0]>l)ranges.push([l,bus[i][0]])
       l=Math.max(l,bus[i][1])
     }
   }
   if(r>l)ranges.push([l,r])
 }
 for(const t of s.tracks)if(t.type==='text'&&!t.hidden)
    for(const cap of t.clips)if(cap.caption&&!cap.hidden)add(cap.start,end(cap))
 if(words?.size)for(const cue of spokenCues(s,words))add(cue.frame,cue.stop)
 const windows:Interval[]=[]
 for(const [from,to] of ranges.sort((a,b)=>a[0]-b[0])){
   const l=Math.max(0,Math.round(from-start)),r=Math.min(len-1,Math.round(to-start))
   if(l>=r)continue
   const prev=windows.at(-1)
   if(prev&&l-prev[1]<s.fps*.75)prev[1]=Math.max(prev[1],r)
   else windows.push([l,r])
 }
 const keys=new Map<number,number>()
 const low=Math.max(-54,db-6)
 if(windows.length>240){keys.set(0,low);keys.set(len-1,low)}
 else for(const [l,r] of windows){
   if(l>0)keys.set(clamp(l-Math.ceil(s.fps*.14),0,len-1),db)
   keys.set(l,low);keys.set(r,low)
   if(r<len-1)keys.set(clamp(r+Math.ceil(s.fps*.34),0,len-1),db)
 }
 op.len=len
 op.patch={db,fadeIn,fadeOut,keys:[...keys].sort((a,b)=>a[0]-b[0]).map(([f,db])=>({...newKey(c,f),db}))}
 return {...plan,len,summary:{asset:plan.asset,track:plan.track,start,end:start+len,offset,db,fadeIn,fadeOut,ducked:windows.length,remaining:stop-start-len}}
}
