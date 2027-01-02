
import {type Asset,type Clip,type Track,type Sequence,type Project,type Key,makeClip,active,atKey,clamp,end,frameAt,gain,fades,dimensions,findClip,isCovering,keyProps} from '../core/model'
import {usesOutlines} from '../core/kinetic'
import {paintLetters} from '../core/stage-text'
import {primeLetters} from './letter-cache'
import {lineRuns,type Run} from '../core/typography'
import {layoutText,revealText} from '../core/caption'
import {frameBias} from '../core/pts'
import {clock} from './clock'
import {surface} from '../core/layers'
import {shade,needsShader} from './shader'
import {composite} from '../core/looks'
import {url,variant,state,getP,getS,watch,run} from './store'

import {illustrate} from '../core/illustrate'
import {warmArt} from './font-files'
import {fail} from './store'
import {Scheduler} from './schedule'
import {ExactVideo} from './decoder'
type Media=HTMLVideoElement|HTMLAudioElement
const playbackDrift=(rate:number)=>.115*Math.max(1,rate)
interface Slot extends Signal {
  graphic?:HTMLCanvasElement;graphicAt?:number;exact?:ExactVideo;native?:()=>void
  id:string; hash:string; kind:string; el?:Media; img?:HTMLImageElement; gain?:GainNode; audio?:MediaElementAudioSourceNode; stamp:number; used:number; ready?:boolean; stale?:boolean
  target:number; key:string; busy:boolean; error?:string; seeking?:boolean; lastSeek:number; audioEnabled:boolean; vfc?:number; requestAt:number
}
import type {LayerBox as Box} from '../core/canvas-layout'
export type {LayerBox as Box} from '../core/canvas-layout'
import {type GuideSet,baseGuides,type Indication,drawLayers} from './board-guides'
import {type Row,idx,first} from '../core/timeline-index'
import {route,resetMix,sendAudio,updateMain,type Signal} from './audio'
import {audioFade,speakRanges,type Interval} from '../core/sound'
export {unlockAudio} from './audio'
export function drawText(g:CanvasRenderingContext2D,c:Clip,w:number,h:number,key:Key,delta:number,base?:{w:number;h:number}):Box{
 if(usesOutlines(c)){
   const table=primeLetters(c,base?.w??w,base?.h??h)
   if(table)return paintLetters(g,c,w,h,key,delta,table,base)
 }
 const sty=c.style!,{size,lines:all}=layoutText(c,w,h)
 const lines=revealText(all,c.reveal,delta+(c.typeTime?.offset||0))
 const fade=fades(c,delta)
 const x=(key.x+fade.slide)*w,y=key.y*h
 const r=key.rotation*Math.PI/180
 const pad=size*.2,anchor=sty.align==='center'?.5:sty.align==='right'?1:0
 g.save()
 if(fade.wipe<1){g.beginPath();g.rect(0,0,w*fade.wipe,h);g.clip()}
 g.globalAlpha=key.opacity*fade.alpha
 g.translate(x,y);g.rotate(r);g.scale(key.scale*fade.zoom,key.scale*fade.zoom)
 const font=(k:Run)=>(k.italic?'italic ':'')+(k.bold?'bold ':'')+size+'px "'+sty.font+'","Microsoft YaHei",sans-serif'
 g.letterSpacing=((sty.spacing||0)*size)+'px'
 g.lineJoin='round';g.textAlign='left';g.textBaseline='middle'
 const runs=lineRuns(c,lines,delta)
 const widths=runs.map(row=>row.map(run=>{g.font=font(run);return g.measureText(run.text).width}))
 const totals=widths.map(a=>a.reduce((n,x)=>n+x,0))
 const lineH=size*1.32,bh=lines.length*lineH,bw=Math.max(...totals,1)
 if(sty.box){
  g.fillStyle=sty.bg;g.globalAlpha*=sty.box
  g.fillRect(-bw*anchor-pad,-bh/2-pad*.3,bw+pad*2,bh+pad*.6)
  g.globalAlpha=key.opacity*fade.alpha
 }
 if(sty.shade&&!sty.box){
    g.shadowColor=sty.bg+'b0';g.shadowOffsetX=g.shadowOffsetY=sty.shade*size*key.scale
 }
 g.lineWidth=2*size*sty.stroke;g.strokeStyle=sty.outline
 runs.forEach((row,i)=>{
    const ty=(i+.5)*lineH-bh/2
    let left=-totals[i]*anchor
    for(const [j,k] of row.entries()){
      g.font=font(k)
      if(sty.stroke)g.strokeText(k.text,left,ty)
      g.fillStyle=k.fill;g.fillText(k.text,left,ty)
      if(k.underline)g.fillRect(left,ty+size*.54,widths[i][j],Math.max(1,size*.055))
      left+=widths[i][j]
    }
 })
 g.restore()
 return {cx:x,cy:y,w:(bw+(sty.box?2*pad:0))*key.scale*fade.zoom,h:(bh+(sty.box?pad*.6:0))*key.scale*fade.zoom,r,id:c.id,t:'text',anchor:(bw*anchor+(sty.box?pad:0))/(bw+(sty.box?pad*2:0))}
}
import {maskAt} from '../core/mask'
import {controlledKey,running} from '../core/control'
import {rigFrame,lensView} from '../core/rig'
import {posesAt} from '../core/shutter'
type InputLayer=VideoFrame|HTMLVideoElement|HTMLImageElement|HTMLCanvasElement
type PaintLayer=(g:CanvasRenderingContext2D)=>void
let shutterPlane:HTMLCanvasElement|undefined
function drawImage(g:CanvasRenderingContext2D,c:Clip,a:Asset,source:InputLayer,w:number,h:number,key:Key,d:number){
 if(!c.shutter||c.shutter.off)return drawPose(g,c,a,source,w,h,key,d)
 const times=posesAt(c,d,clock.playing?3:15)
 if(times.length===1)return drawPose(g,c,a,source,w,h,key,d)
 const pad=shutterPlane??=document.createElement('canvas')
 if(pad.width!==w||pad.height!==h){pad.width=w;pad.height=h}
 const ctx=pad.getContext('2d',{alpha:true})!
 ctx.clearRect(0,0,w,h)
 let box:ReturnType<typeof drawPose>
 for(let i=0;i<times.length;i++){
   const t=times[i],k=atKey(c,t)
   const b=drawPose(ctx,c,a,source,w,h,k,t,1/times.length,key.opacity*fades(c,d).alpha)
   if(i===times.length>>1)box=b
 }
 g.save();g.globalCompositeOperation=composite[c.blend||'normal']
 g.drawImage(pad,0,0);g.restore()
 return box
}
function drawPose(g:CanvasRenderingContext2D,c:Clip,a:Asset,source:InputLayer,w:number,h:number,key:Key,d:number,weight=1,alpha?:number){
 if(c.rig&&!c.rig.off||running(c)){
   try{
     const pos=rigFrame({w,h},c,a,d)
     key=pos.k;c=lensView(c,pos)
   }catch{return}
 }
 const dim=dimensions(c,a,w,h)
 const fade=fades(c,d)
 const m=maskAt(c.mask,d),{crop:u}=c,bw=dim.w*key.scale*fade.zoom,bh=dim.h*key.scale*fade.zoom
 const W=source instanceof VideoFrame?source.displayWidth:source instanceof HTMLVideoElement?source.videoWidth:source instanceof HTMLCanvasElement?source.width:source.naturalWidth,H=source instanceof VideoFrame?source.displayHeight:source instanceof HTMLVideoElement?source.videoHeight:source instanceof HTMLCanvasElement?source.height:source.naturalHeight
 if(!W||!H)return
 const processed=shade(source,c,state.audition?.base===getP()?state.audition.project:getP(),bw,bh,h,d)
 const cx=w*(key.x+fade.slide),cy=h*key.y,r=key.rotation*Math.PI/180
 g.save()
 g.translate(cx,cy);g.rotate(r)
 if(weight<1)g.globalCompositeOperation='lighter'
 else if(c.blend)g.globalCompositeOperation=composite[c.blend]
 g.globalAlpha=(alpha??key.opacity*fade.alpha)*weight
 if(!processed||!c.pins){
 if(fade.wipe<1){g.beginPath();g.rect(-bw*.5,-bh*.5,bw*fade.wipe,bh);g.clip()}
 if(fade.open<1){g.beginPath();g.rect(-bw*.5*fade.open,-bh*.5,bw*fade.open,bh);g.clip()}
 if(fade.circle<1){g.beginPath();g.ellipse(0,0,bw*.707107*fade.circle,bh*.707107*fade.circle,0,0,2*Math.PI);g.clip()}
 if(fade.diagonal<1){
   g.beginPath();g.moveTo(-bw*.5,-bh*.5);g.lineTo(bw*(fade.diagonal*2-.5),-bh*.5);g.lineTo(-bw*.5,bh*(fade.diagonal*2-.5));g.closePath();g.clip()
 }
 }
 if(m.shape!=='none'&&!processed){
   const x=(m.x-.5)*bw,y=(m.y-.5)*bh
   g.beginPath()
   if(m.inverse)g.rect(-bw*.5,-bh*.5,bw,bh)
   if(m.shape==='ellipse'){g.moveTo(x+bw*m.w*.5,y);g.ellipse(x,y,bw*m.w*.5,bh*m.h*.5,0,0,Math.PI*2)}
   else if(m.shape==='poly'&&m.points){
     for(const [i,[cx,cy]] of m.points.entries())g[i?'lineTo':'moveTo'](x+(cx-.5)*bw*m.w,y+(cy-.5)*bh*m.h)
     g.closePath()
   }else g.rect(x-bw*m.w*.5,y-bh*m.h*.5,bw*m.w,bh*m.h)
   g.clip('evenodd')
 }
 if(processed){
   if(c.blur)g.filter='blur('+(c.blur*h/1080)+'px)'
   g.drawImage(processed,-bw*.5,-bh*.5,bw,bh)
 }else{
 if(c.flipX||c.flipY)g.scale(c.flipX?-1:1,c.flipY?-1:1)
 if(c.brightness!==1||c.contrast!==1||c.saturation!==1||c.hue||c.blur)g.filter=`brightness(${c.brightness}) contrast(${c.contrast}) saturate(${c.saturation}) hue-rotate(${c.hue}deg) blur(${c.blur*h/1080}px)`
 g.drawImage(source,W*u.l,H*u.t,W*(1-u.l-u.r),H*(1-u.t-u.b),-bw*.5,-bh*.5,bw,bh)
 }
 g.restore()
 return {cx,cy,w:bw,h:bh,r,id:c.id,t:'video' as const,anchor:.5,reduced:!processed&&needsShader(c)}
}
const mirrors=new Set<(surface:HTMLCanvasElement)=>void>()
export function mirrorOutput(fn:(surface:HTMLCanvasElement)=>void){
  mirrors.add(fn)
  return ()=>{mirrors.delete(fn)}
}
const retryProxy=new Set<string>()
import {CachedVideo} from './play-cache'
export class Compositor{
  private pictures=new CachedVideo()
  private g:CanvasRenderingContext2D
  private scheduler=new Scheduler(()=>this.request())
  private cache=new Map<string,Slot>()
  private assets=new Map<string,Asset>()
  private rows:Row[]=[]
  private ranges:Interval[]=[]
  private p?:Project
  private seq?:Sequence
  private tickNo=0
  private raf=0
  private stale=false
  private unsub:(()=>void)[]=[]
  private lastStatus=''
  private lastQuality=-2
  private lastFrame=-10
  private lastUpdate=0
  private hasAdjustment=false
  private width=0
  private height=0
  private waitingSince?:number
  private scrubTarget?:{frame:number;since:number}
  private scrubbing=false
  private slowSince=0
  boxes:Box[]=[]
  board:GuideSet=baseGuides()
  reading?:Indication
  constructor(public canvas:HTMLCanvasElement,public guides:HTMLCanvasElement,private status:(v:string)=>void,private refreshSize:()=>void){
    // Keep the normal composited canvas. A desynchronized front buffer can
    // expose the background or a lower track before the rest of a frame.
    this.g=canvas.getContext('2d',{alpha:false})!
    this.unsub=[clock.onPaint(this.paint),clock.onClear(this.clear),clock.onSelection(()=>{
      if(this.hasAdjustment||this.p!==state.snap?.project||this.lastFrame!==clock.frame)this.paint()
      else this.drawGuide()
    })]
    this.paint()
  }
  destroy(){
    this.stale=true;this.unsub.forEach(fn=>fn());this.clear()
  }
  private clear=()=>{
    cancelAnimationFrame(this.raf);this.raf=0
    this.pictures.clear();this.scheduler.clear();this.cache.forEach(x=>this.release(x));this.cache.clear();resetMix()
    this.boxes=[];this.lastFrame=-10;this.waitingSince=undefined;this.slowSince=0
    this.scrubTarget=undefined;this.scrubbing=false
    // A frame may survive decoder warm-up, never a project/sequence switch.
    if(!this.stale)this.g.clearRect(0,0,this.canvas.width,this.canvas.height)
  }
  private release(x:Slot){
    x.stale=true;x.exact?.close()
    const el=x.el
    if(el){
      el.pause();el.onloadeddata=el.onloadedmetadata=el.onwaiting=el.oncanplay=el.onseeked=el.onerror=null
      el.removeAttribute('src');el.load()
    }
    if(x.img){x.img.onload=x.img.onerror=null;x.img.removeAttribute('src')}
    x.audio?.disconnect();x.nodes?.forEach(n=>n.disconnect())
  }
  request=()=>{
    if(this.stale||this.raf)return
    this.raf=requestAnimationFrame(()=>{this.raf=0;this.paint()})
  }
  private open(c:Clip,a:Asset,t:number,preload=false,matte=false,moving=clock.playing||this.scrubbing){
    const v=variant(a,undefined,moving)
    const single=state.quality===-1&&!moving&&v==='source'&&!!state.info[a.hash]?.proxy&&a.kind==='video'&&a.codec==='h264'&&a.w*a.h>2073600
    const key=(single?'photo:':'')+(matte?'mask:':'')+c.id+':'+a.hash+':'+v
    const hit=this.cache.get(key)
    if(hit){hit.stamp=performance.now();return hit}
    const x:Slot={id:c.id,key,hash:a.hash,kind:a.kind,used:0,stamp:performance.now(),target:t,lastSeek:0,busy:false,audioEnabled:false,requestAt:0}
    this.cache.set(key,x)
    const error=()=>{
      if(x.stale||x.exact)return
      x.error='无法预览 · '+a.name
      if(v==='source'&&!retryProxy.has(a.hash)&&!state.info[a.hash]?.busy){
       retryProxy.add(a.hash);void run('proxy',{ids:[a.id]})
      }
      this.request()
    }
    if(a.art){x.graphic=document.createElement('canvas');x.ready=true;return x}
    if(a.kind==='image'){
      const img=x.img=new Image()
      img.crossOrigin='anonymous';img.decoding='async';img.onload=()=>{x.ready=true;this.request()};img.onerror=error
      img.src=url(a,v);return x
    }
    const file=url(a,v)
    if(a.kind==='video'&&!a.alpha&&(!a.hdr||v==='proxy')&&ExactVideo.supports(file)){
      x.exact=new ExactVideo(file,t,v==='source'&&a.w*a.h>2073600,this.request,()=>{x.exact=undefined;x.native?.();this.request()},(frameBias(a)-1)/1e6,a,v==='proxy'&&state.quality===-1,single)
    }
    x.native=()=>{
    if(x.el||x.stale)return
    const el:Media=a.kind==='audio'?document.createElement('audio'):document.createElement('video')
    if(el instanceof HTMLVideoElement){el.playsInline=true;el.width=720;el.height=405}
    el.preload='auto';el.crossOrigin='anonymous';el.muted=true;el.preservesPitch=true
    x.el=el
    el.onerror=error
    el.onloadedmetadata=()=>{if(x.stale)return;if(x.target>0)this.seek(x,x.target,true)}
    el.onseeked=()=>{x.seeking=false;x.ready=true;if(!x.stale){if(!clock.playing)this.seek(x,x.target,false);this.request()}}
    el.onloadeddata=()=>{if(!x.stale){x.ready=true;this.request()}}
    el.oncanplay=()=>{if(!x.ready){x.ready=true;this.request()}}
    el.src=url(a,v)
    }
    if(a.kind==='video'&&!x.exact||a.audio&&!matte&&!this.scheduler.has(c.id)&&!c.muted&&!c.freeze)x.native()
    return x
  }
  private seek(x:Slot,target:number,force=false){
    const el=x.el!
    if(!el.readyState||!Number.isFinite(el.duration))return
    const at=clamp(target,0,Math.max(0,el.duration-.004))
    if(!force&&(Math.abs(el.currentTime-at)<.002||el.seeking&&performance.now()-x.lastSeek<140))return
    x.lastSeek=performance.now();x.seeking=true
    try{el.currentTime=at}catch{x.seeking=false}
  }
  private mute(x:Slot){
    if(!x.el)return
    if(x.gain)x.gain.gain.value=0
    else x.el.muted=true
    x.audioEnabled=false
  }
  private sync(x:Slot,t:Track,c:Clip,a:Asset,time:number,volume:number){
    x.used=this.tickNo
    if(a.art&&x.graphic){
      const d=a.art,f=clamp(Math.floor(time*d.fps+.00001),0,d.frames-1)
      const k=Math.min(1,this.width/d.w,this.height/d.h)
      const w=Math.max(2,Math.round(d.w*k)),h=Math.max(2,Math.round(d.h*k))
      if(x.graphicAt!==f||x.graphic.width!==w||x.graphic.height!==h){
        if(x.graphic.width!==w||x.graphic.height!==h){x.graphic.width=w;x.graphic.height=h}
        void warmArt(d)?.then(()=>{x.graphicAt=undefined;clock.paint()},fail)
        illustrate(x.graphic.getContext('2d')!,d,f,w,h)
        x.graphicAt=f
      }
      return
    }
    const queued=this.scheduler.has(c.id)
    if(queued)volume=0
    if(!queued&&volume&&!x.el)x.native?.()
    if((x.exact||a.kind==='audio')&&!volume){
      if(x.el&&!x.el.paused)x.el.pause()
      if(x.audioEnabled)this.mute(x)
      return
    }
    if(!x.el)return
    const el=x.el,forward=clock.rate>0&&clock.rate*c.speed>=.0625&&clock.rate*c.speed<=16
    const pass=forward&&!c.freeze&&(!state.source)
    x.target=time+(pass?0:Math.min(.001,.12/(a.fps||30)))
    if(!pass){
      if(!el.paused)el.pause()
      if(x.audioEnabled)this.mute(x)
      x.audioEnabled=false
      if(!x.exact)this.seek(x,x.target);return
    }
    if(x.exact&&!volume&&!x.audioEnabled){if(!el.paused)el.pause();return}
    if(el.playbackRate!==c.speed*clock.rate)el.playbackRate=c.speed*clock.rate
    if(!volume&&x.audioEnabled)this.mute(x)
    if(a.audio&&volume){
      try{
        const bus=route(t,this.seq!,clock.frame,this.ranges)
        sendAudio(x,el,c,bus,volume)
        x.audioEnabled=volume>0
      }catch{el.muted=state.mute||!!state.solo.length&&!state.solo.includes(t.id);el.volume=clamp(volume*gain(t.db)*state.volume,0,1)}
    }
    const drift=Math.abs(el.currentTime-time)
    if(el.readyState>=1&&(el.paused&&drift>.024||drift>playbackDrift(el.playbackRate)&&performance.now()-x.lastSeek>380))this.seek(x,time)
    if(el.paused&&!x.busy&&!x.error&&!el.ended){
      x.busy=true
      void el.play().catch(()=>{}).finally(()=>{x.busy=false})
    }
  }
  private picture(x:Slot,time:number):InputLayer|undefined{
    if(x.graphic)return x.graphic
    if(x.img)return x.img.complete&&x.img.naturalWidth&&x.img.naturalHeight?x.img:undefined
    // A video element can exist solely for audio. Its currentTime and pixels
    // are unrelated to the WebCodecs seek, even when readyState is high.
    if(x.exact)return x.exact.at(time,clock.rate>0&&clock.rate<=2,clock.playing||this.scrubbing?0:state.quality<0&&x.key.endsWith(':source')?145:54)
    const el=x.el
    if(!(el instanceof HTMLVideoElement)||x.seeking||el.seeking||el.readyState<2||!el.videoWidth||!el.videoHeight)return
    const target=clamp(x.target,0,Math.max(0,el.duration-.004))
    const tolerance=clock.playing&&(!el.paused||el.ended)?playbackDrift(el.playbackRate):.002
    if(Math.abs(el.currentTime-target)<=tolerance)return el
  }
  private stencil?:CanvasRenderingContext2D
  private fg?:CanvasRenderingContext2D
  private readonly mono=makeClip(undefined,0,30)
  private buffer(old?:CanvasRenderingContext2D){
    const g=old||document.createElement('canvas').getContext('2d',{alpha:true})!
    const {width:w,height:h}=this.canvas
    if(g.canvas.width!==w||g.canvas.height!==h){g.canvas.width=w;g.canvas.height=h}
    else g.clearRect(0,0,w,h)
    return g
  }
  private prepareMatte(t:Track,w:number,h:number,f:number){
    const row=this.rows.find(r=>r.t.id===t.matte!.source)
    const layers:PaintLayer[]=[]
    let waiting=false
    if(!row)return layers
    for(let i=first(row,f);i<row.clips.length;i++){
      const orig=row.clips[i]
      if(orig.start>f)break
      const c=state.draft?.id===orig.id?state.draft:state.layers?.get(orig.id)??orig
      if(c.hidden||end(c)<=f)continue
      const at=f-c.start
      const k=atKey(c,at)
      if(c.type==='text'){if(c.text)layers.push(g=>drawText(g,c,w,h,controlledKey({w,h},c,at,k),at,this.seq));continue}
      const a=this.assets.get(c.asset!)
      if(!a||a.offline||a.changed)continue
      const time=frameAt(c,f,this.seq!.fps)
      const x=this.open(c,a,time,false,true)
      this.sync(x,row.t,c,a,time,0)
      if(x.error)continue
      const src=this.picture(x,time)
      if(src)layers.push(g=>drawImage(g,c,a,src,w,h,k,at))
      else waiting=true
    }
    return waiting?undefined:layers
  }
  private drawMatte(t:Track,w:number,h:number,f:number,layers:PaintLayer[]){
    const g=this.stencil=this.buffer(this.stencil)
    for(const draw of layers)draw(g)
    if(t.matte!.mode.startsWith('luma')){
      const pixels=shade(g.canvas,this.mono,this.p!,w,h,h,f,true)
      if(pixels){
        g.clearRect(0,0,w,h);g.drawImage(pixels,0,0,w,h)
      }else{
        const data=g.getImageData(0,0,w,h),a=data.data
        for(let i=0;i<a.length;i+=4)a[i+3]=a[i+3]*(a[i]*.2126+a[i+1]*.7152+a[i+2]*.0722)/255
        g.putImageData(data,0,0)
      }
    }
    return g.canvas
  }
  private image(g:CanvasRenderingContext2D,t:Track,c:Clip,a:Asset,src:InputLayer,w:number,h:number,k:Key,d:number,mask?:PaintLayer[]){
    if(!t.matte||!mask)return drawImage(g,c,a,src,w,h,k,d)
    const base=this.fg=this.buffer(this.fg)
    const box=drawImage(base,{...c,blend:'normal'},a,src,w,h,k,d)
    const matte=this.drawMatte(t,w,h,c.start+d,mask)
    base.save()
    base.globalCompositeOperation=t.matte.mode.endsWith('Inv')?'destination-out':'destination-in'
    base.drawImage(matte,0,0)
    base.restore()
    g.save();g.globalCompositeOperation=composite[c.blend||'normal'];g.drawImage(base.canvas,0,0);g.restore()
    return box
  }
  paint=()=>{
    if(this.stale)return
    const base=state.snap?.project
    if(!base)return
    const p=state.audition?.base===base?state.audition.project:base
    const quality=state.quality===-1?(clock.playing?1080:0):state.quality
    const projectChanged=this.p!==p
    const changed=projectChanged||this.lastQuality!==quality
    if(projectChanged){
      this.p=p;this.seq=active(p);this.rows=[...this.seq.tracks].reverse().map(idx)
      this.assets=new Map(p.media.map(a=>[a.id,a]))
      this.ranges=speakRanges(p,this.seq)
      resetMix(new Set(this.seq.tracks.map(t=>t.id)))
    }
    if(changed){
      this.lastQuality=quality
      const seq=this.seq!
      const shorter=Math.min(seq.w,seq.h),scale=Math.min(1,(quality||shorter)/shorter)
      this.width=Math.round(seq.w*scale/2)*2
      this.height=Math.round(seq.h*scale/2)*2
    }
    const now=performance.now()
    if(!changed&&!clock.playing&&now-this.lastUpdate<9&&this.lastFrame!==clock.frame){this.request();return}
    // Fast scrubs can otherwise cancel every decode before any layer lands.
    // Finish one sample at a time, dropping intervening pointer positions.
    // The clock, timecode and audio scheduler continue at the live cursor.
    this.scrubbing=!clock.playing&&clock.jogAt===clock.frame&&now-clock.jogTime<38&&!state.draft&&!state.layers&&!state.audition
    if(changed||!this.scrubbing||this.scrubTarget&&now-this.scrubTarget.since>=220)this.scrubTarget=undefined
    const g=this.g,w=this.width,h=this.height,s=this.seq!,frame=this.scrubTarget?.frame??clock.frame
    // A synchronous seek or a saved edit already consumes any pending redraw.
    if(this.raf){cancelAnimationFrame(this.raf);this.raf=0}
    this.lastUpdate=now;this.tickNo++;this.boxes=[]
    this.hasAdjustment=false
    const preload:number=clock.playing?Math.ceil(s.fps*1.1):Math.ceil(s.fps*.4)
    let warm=0,notice='',audioCount=0,waiting=false
    this.scheduler.update(s,this.rows,this.assets,this.ranges)
    const cached=!state.audition&&this.pictures.at(p,frame,this.request)
    // Borrow each surface only for this synchronous pass. Keep requesting
    // every reader and scheduling audio even if an earlier layer is late.
    const layers:PaintLayer[]=[]
    const addImage=(t:Track,c:Clip,a:Asset,src:InputLayer|undefined,key:Key,f:number)=>{
      const mask=t.matte&&this.prepareMatte(t,w,h,frame)
      if(!src||t.matte&&!mask){waiting=true;return}
      layers.push(g=>{
        const box=this.image(g,t,c,a,src,w,h,key,f,mask)
        if(!box)return
        if(box.reduced)notice='简化预览 · 请使用成片帧复核效果'
        if(c.adjustment)this.hasAdjustment=true
        if(!c.adjustment||state.focus.includes(c.id))this.boxes.push(box)
      })
    }
    for(const row of this.rows){
      const t=row.t
      if(t.type==='text'&&t.hidden||t.muted&&(t.type==='audio'||t.hidden))continue
      for(let i=first(row,frame);i<row.clips.length;i++){
        const orig=row.clips[i]
        if(orig.start>frame+preload)break
        if(end(orig)<=frame)continue
        const c=state.draft?.id===orig.id?state.draft:state.layers?.get(orig.id)??orig
        const active=c.start<=frame
        if(c.type==='text'){
          if(!active&&!cached&&!c.hidden&&usesOutlines(c))primeLetters(c,s.w,s.h)
          if(!cached&&active&&!c.hidden&&c.text)layers.push(g=>this.boxes.push(drawText(g,c,w,h,controlledKey({w,h},c,frame-c.start),frame-c.start,s)))
          continue
        }
        if(c.adjustment){
          if(!cached&&active&&!c.hidden&&!t.hidden){
            const f=frame-c.start
            addImage(t,c,surface(w,h),this.canvas,atKey(c,f),f)
          }
          continue
        }
        const a=this.assets.get(c.asset!)
        if(!a||a.changed||a.offline){if(active)notice='素材离线，请重新链接';continue}
        const show=!cached&&c.type==='video'&&!c.hidden&&!t.hidden
        const play=!!a.audio&&!c.muted&&!c.freeze&&!t.muted
        if(!show&&!play)continue
        if(!show&&this.scheduler.has(c.id)){if(active)audioCount++;continue}
        if(!active){
          if(warm++<3)this.open(c,a,c.offset,true)
          continue
        }
        const time=frameAt(c,frame,s.fps),x=this.open(c,a,time)
        const f=frame-c.start,position=atKey(c,f)
        const volume=play?gain(position.db)*audioFade(c,f):0
        this.sync(x,t,c,a,time,volume)
        if(play)audioCount++
        if(x.error){notice=state.info[a.hash]?.busy?'正在准备预览代理':x.error;continue}
        if(show){
          let src=this.picture(x,time)
          // Paused smart mode keeps a small ready-to-play cursor. When the
          // user stops, hold a matching proxy until the source is available.
          if(state.quality<0&&a.kind==='video'&&state.info[a.hash]?.proxy&&!clock.playing&&x.key.endsWith(':source')){
            const other=this.open(c,a,time,true,false,true)
            if(other.exact){
              const pic=other.exact.peek(time)
              if(pic&&!src){src=pic;notice='正在恢复原画…'}
              if(!pic)other.exact.at(time,false,27)
            }
          }
          if(!src&&state.info[a.hash]?.busy)notice='正在准备预览代理'
          addImage(t,c,a,src,position,f)
        }
      }
    }
    if(waiting){
      this.waitingSince??=now
      if(this.scrubbing)this.scrubTarget??={frame,since:now}
      if(!clock.playing&&!this.scrubbing||this.lastFrame<0)notice||='载入画面…'
      else if(now-this.waitingSince>180)this.slowSince=now
    }else{
      this.waitingSince=undefined;this.scrubTarget=undefined
      // Resizing also clears the canvas. Defer it with the background, the
      // layers and captions, including when switching source/proxy on pause.
      if(this.canvas.width!==w||this.canvas.height!==h){
        this.canvas.width=w;this.canvas.height=h
        this.refreshSize()
      }
      g.fillStyle=s.bg;g.fillRect(0,0,w,h)
      if(cached)g.drawImage(cached,0,0,w,h)
      else for(const draw of layers)draw(g)
      if(this.canvas.dataset.cached!==(cached?'1':'0'))this.canvas.dataset.cached=cached?'1':'0'
      this.lastFrame=frame
    }
    // Revisit the latest cursor even if the final pointer event was already
    // consumed. Smart quality can then restore the original at rest.
    if(this.scrubbing)this.request()
    if(frame!==clock.frame)this.boxes=[]
    updateMain(s)
    // Recheck only unused readers on a changed project. Avoid materializing
    // every clip for each slot, including during quality changes.
    let detached:Set<string>|undefined
    if(projectChanged){
      for(const x of this.cache.values())if(x.used!==this.tickNo)(detached??=new Set()).add(x.id)
      if(detached)check:for(const row of this.rows)for(const c of row.clips){
        if(detached.has(c.id)&&c.asset&&this.assets.has(c.asset))detached.delete(c.id)
        if(!detached.size)break check
      }
    }
    for(const [key,x] of this.cache){
      if(x.used===this.tickNo)continue
      if(x.el&&!x.el.paused)x.el.pause()
      if(x.audioEnabled){this.mute(x);x.audioEnabled=false}
      if(detached?.has(x.id)||now-x.stamp>(x.exact?350:13000)||this.cache.size>9&&now-x.stamp>250){
        this.release(x);this.cache.delete(key)
      }
    }
    if(!clock.playing||cached)this.slowSince=0
    if(!notice&&this.slowSince&&now-this.slowSince<950)notice=state.quality===0?'原片解码延迟 · 建议 720p 代理或预渲染':'解码延迟 · Ctrl Shift Enter 预渲染'
    if(!waiting&&!cached&&!notice&&audioCount&&!this.boxes.length)notice='仅音频'
    if(notice!==this.lastStatus){this.lastStatus=notice;this.status(notice)}
    this.drawGuide()
    if(!waiting&&mirrors.size){if(this.canvas.dataset.monitorStatus!==notice)this.canvas.dataset.monitorStatus=notice;mirrors.forEach(fn=>fn(this.canvas))}
  }
  drawGuide=()=>{
   const g=this.guides.getContext('2d')!,w=this.guides.width,h=this.guides.height
   g.clearRect(0,0,w,h)
   if(state.safe){
    g.strokeStyle='#ffffff82';g.lineWidth=1;g.setLineDash([5,4])
    for(const d of [.05,.1])g.strokeRect(w*d,h*d,w*(1-2*d),h*(1-2*d))
    g.setLineDash([]);g.beginPath();g.moveTo(w/2-7,h/2);g.lineTo(w/2+7,h/2);g.moveTo(w/2,h/2-7);g.lineTo(w/2,h/2+7);g.stroke()
   }
   if(clock.playing)return
   const selected=state.focus.length?this.boxes.filter(b=>state.focus.includes(b.id)):[]
   if(selected.length||this.reading||this.board.visible&&(this.board.x.length||this.board.y.length||this.board.grid!=='off'))drawLayers(g,this.canvas,selected,this.board,this.reading)
  }
  picked(){
   return state.focus.map(id=>this.boxes.find(b=>b.id===id)).filter((b):b is Box=>!!b)
  }
}
