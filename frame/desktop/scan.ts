
import {patterns} from '../core/reveal'
import {type Clip,type QC,type Sequence,clamp,end} from '../core/model'

const pixels=96*54
type Plane={level:number;black:boolean;white:boolean;buf:Buffer;i:number}
const distance=(x:Plane,y:Plane)=>{
 let v=0
 for(let i=0;i<pixels;i+=2)v+=Math.abs(x.buf[i]-y.buf[i])
 return v/(pixels/2)
}
function measure(input:Buffer,i:number):Plane{
 let black=0,white=0,sum=0
 for(let i=0;i<pixels;i+=2){
   const y=input[i]
   if(y<13)black++
   if(y>247)white++
   sum+=y
 }
 return {level:sum/(pixels/2),black:black>=pixels*.491,white:white>=pixels*.491,buf:input,i}
}
function intent(s:Sequence,from:number,to:number){
 const mark=s.marks.find(m=>m.frame>=from-1&&m.frame<=to&&(m.kind==='ok'||/保留|刻意|故意|设计|有意/.test(m.text))&&/黑场|黑帧|黑闪|闪黑|白闪|闪白|留黑|淡入|淡出|过渡|闪光/.test(m.text))
 if(mark)return '标记“'+mark.text.slice(0,70)+'”'
 for(const t of s.tracks){
  if(t.type!=='video'||t.hidden)continue
  for(const c of t.clips){
   if(c.hidden||c.start>=to||end(c)<=from)continue
   if(c.fadeIn&&c.inFx!=='none'&&from>=c.start-1&&to<=c.start+c.fadeIn+1)return '片头'+({...patterns,fade:'淡入',slide:'滑入',wipe:'擦入',zoom:'缩放',circle:'圆形展开',diagonal:'斜向擦除',open:'中间展开'}[c.inFx])
   if(c.fadeOut&&c.outFx!=='none'&&from>=end(c)-c.fadeOut-1&&to<=end(c)+1)return '片尾'+({...patterns,fade:'淡出',slide:'滑出',wipe:'擦出',zoom:'缩放',circle:'圆形缩小',diagonal:'斜向擦除',open:'中间收起'}[c.outFx])
   if(c.keys.some(k=>k.opacity<=.015&&c.start+k.f>=from-1&&c.start+k.f<=to))return '透明度关键帧'
  }
 }
 return ''
}
/** Stream the full decoded delivery. Retain only two neighboring grayscale frames. */
export class PictureScan{
 count=0
 issues:QC[]=[]
 private carry:Buffer=Buffer.alloc(0)
 private last?:Plane
 private before?:Plane
 private start=-1
 private white=false
 private old?:Plane
 private skipped=0
 constructor(private s:Sequence,private offset:number){}
 private push(issue:QC){
   if(this.issues.length<500)this.issues.push(issue)
   else this.skipped++
 }
 private close(next?:Plane){
   if(this.start<0)return
   const i=this.offset+this.start,stop=this.offset+(next?.i??this.count),frames=stop-i
   const sec=Math.round(frames/this.s.fps*1000)/1000
   const pure=this.white?'白':'黑'
   const why=intent(this.s,i,stop)
   const tail=this.old
   const uniform=!!(tail&&next&&distance(tail,next)<11&&Math.abs(tail.level-next.level)<8&&tail.level>22&&tail.level<232)
   const impact=tail&&this.last?Math.abs(tail.level-this.last.level):0
   const safe=frames<=2&&uniform&&impact>25&&!why
   const flash=sec<.12
   if(why)this.push({kind:'info',name:'已标注或预设过渡',f:i,end:stop,detail:why+'，对应 '+frames+' 帧'+pure+'场，已保留'})
   else this.push({kind:'warn',name:flash?'疑似'+pure+'闪':pure+'画面',f:i,end:stop,detail:'成片连续 '+frames+' 帧'+pure+'场，约 '+sec+' 秒。'+(safe?'前后画面一致，可复查后修复。':'请核对是否刻意保留。'),fix:safe?'flash':undefined})
   this.start=-1
 }
 private frame(buf:Buffer){
   const plane=measure(buf,this.count)
   if(this.start!==-1&&!(this.white?plane.white:plane.black))this.close(plane)
   if((plane.black||plane.white)&&this.start<0){
     this.start=plane.i;this.white=plane.white;this.old=this.last
   }
   if(this.last&&!this.last.black&&!this.last.white&&this.before&&!plane.black&&!plane.white&&Math.abs(this.last.level-plane.level)>64&&Math.abs(this.before.level-this.last.level)>64&&distance(this.before,plane)<9){
     const f=this.offset+this.last.i
     if(!intent(this.s,f,f+1))this.push({kind:'warn',name:'亮度突变',f,end:f+1,detail:'相邻画面相似，中间一帧出现较大亮度变化。请确认是否为闪光或闪切。'})
   }
   this.before=this.last;this.last=plane;this.count++
 }
 write=(buf:Buffer)=>{
   const all=this.carry.length?Buffer.concat([this.carry,buf]):buf
   let i=0
   for(;i+pixels<=all.length;i+=pixels)this.frame(all.subarray(i,i+pixels))
   this.carry=Buffer.from(all.subarray(i))
 }
 finish(){
   this.close()
   if(this.carry.length)throw Error('成片复检收到了不完整的视频帧')
   if(this.skipped)this.issues.push({kind:'warn',name:'密集异常',f:this.offset,detail:'另有 '+this.skipped+' 项异常，请按时间段检查'})
   return this.issues
 }
}
