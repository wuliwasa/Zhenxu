
import {useSyncExternalStore} from 'react'
import {dueFrame,trackRefresh} from '../core/transport'
import {clamp,type Sequence,lengthOf} from '../core/model'

/** Playback, seek and warm-up run outside React's component tree. */
class Transport {
  frame=0
  fps=30
  length=0
  left=0
  right=0
  rate=0
  repeat=false
  session=0
  jog=0
  jogAt=-1
  jogTime=0
  private sampleClock?:{ctx:AudioContext;zero:number}
  private waitUntil=0
  get first(){return this.anchor}
  get elapsed(){return Math.max(0,(performance.now()-this.time)/1000)}
  prime(){
    if(!this.waitUntil)this.waitUntil=performance.now()+235
    return this.waitUntil>performance.now()
  }
  sync(ctx:AudioContext){
    if(this.sampleClock)return this.sampleClock.zero
    const zero=ctx.currentTime+(this.waitUntil||this.frame===this.first ? .006 : -this.elapsed)
    this.sampleClock={ctx,zero}
    this.time=performance.now()+(zero-ctx.currentTime)*1000
    this.waitUntil=0
    return zero
  }
  private restart(){
    this.jogAt=-1;this.session++;this.timestamp=0;this.sampleClock=undefined;this.waitUntil=0
  }
  private raf=0
  private refresh=1/60
  private timestamp=0
  private anchor=0
  private time=0
  private cursor=new Set<()=>void>()
  private status=new Set<()=>void>()
  private repaint=new Set<()=>void>()
  private selection=new Set<()=>void>()
  select=()=>this.selection.forEach(f=>f())
  onSelection=(fn:()=>void)=>{this.selection.add(fn);return ()=>{this.selection.delete(fn)}}
  private clear=new Set<()=>void>()
  get playing(){return !!this.rate}
  setSequence(seq?:Sequence,reset=false) {
    if(reset)this.halt()
    this.fps=seq?.fps||30
    this.length=seq?lengthOf(seq):0
    this.left=seq?.in??0
    this.right=Math.min(this.length,seq?.out??this.length)
    if(this.left>=this.right){this.left=0;this.right=this.length}
    if(reset){this.frame=0;this.clear.forEach(f=>f())}
    this.touch()
  }
  private tick=(now:number)=>{
    if(!this.rate)return
    // First vsync timestamp can precede the input event by one refresh cycle.
    if(this.waitUntil){
      this.paint()
      if(this.waitUntil&&performance.now()>=this.waitUntil){this.time=performance.now();this.waitUntil=0}
      if(this.rate)this.raf=requestAnimationFrame(this.tick)
      return
    }
    const clock=this.sampleClock
    const dt=clock?.ctx.state==='running'?clock.ctx.currentTime-clock.zero:(now-this.time)/1000
    if(this.timestamp)this.refresh=trackRefresh(this.refresh,(now-this.timestamp)*.001)
    this.timestamp=now
    const f=dueFrame(this.anchor,this.frame,this.fps,this.rate,dt,this.refresh)
    if(f>=this.right||f<this.left){
      if(!this.repeat||!this.length){
        this.frame=clamp(f,this.left,Math.max(0,this.right-1));this.stop();this.touch();return
      }
      this.restart();this.anchor=this.rate>0?this.left:this.right-1;this.time=now;this.frame=this.anchor;this.touch()
    }else if(f!==this.frame){this.frame=f;this.touch()}
    this.raf=requestAnimationFrame(this.tick)
  }
  seek=(frame:number,pause=true)=>{
    if(!Number.isFinite(frame))return
    if(pause)this.halt()
    this.frame=clamp(Math.round(frame),0,Math.max(this.length*2,this.fps*36000))
    if(this.playing){this.restart();this.anchor=this.frame;this.time=performance.now()}
    this.touch()
  }
  scrub=(f:number)=>{
    if(!Number.isFinite(f))return
    this.halt()
    if(this.jogAt!==Math.round(f)||performance.now()-this.jogTime>125)this.jog++
    this.jogAt=Math.round(f);this.jogTime=performance.now()
    this.seek(f)
  }
  step=(steps:number)=>this.scrub(this.frame+steps)
  private halt(){
    if(!this.playing)return false
    this.restart();this.rate=0;cancelAnimationFrame(this.raf);this.status.forEach(f=>f())
    return true
  }
  stop=()=>{if(this.halt())this.paint()}
  play=(speed=1)=>{
    if(!this.length)return
    cancelAnimationFrame(this.raf)
    if(this.frame<this.left||this.frame>=this.right-1&&speed>0||speed<0&&this.frame<=this.left||this.frame>=this.right)this.frame=speed>0?this.left:this.right-1
    this.restart();this.rate=speed;this.anchor=this.frame;this.time=performance.now()
    this.status.forEach(f=>f());this.touch();this.raf=requestAnimationFrame(this.tick)
  }
  toggle=()=>this.playing?this.stop():this.play()
  touch=()=>{this.cursor.forEach(f=>f());this.paint()}
  paint=()=>this.repaint.forEach(f=>f())
  on=(fn:()=>void)=>{this.cursor.add(fn);return ()=>{this.cursor.delete(fn)}}
  onChange=(fn:()=>void)=>{this.status.add(fn);return ()=>{this.status.delete(fn)}}
  onPaint=(fn:()=>void)=>{this.repaint.add(fn);return ()=>{this.repaint.delete(fn)}}
  onClear=(fn:()=>void)=>{this.clear.add(fn);return ()=>{this.clear.delete(fn)}}
}
export const clock=new Transport()
export const useFrame=()=>useSyncExternalStore(clock.on,()=>clock.frame)
export const useSpeed=()=>useSyncExternalStore(clock.onChange,()=>clock.rate)
