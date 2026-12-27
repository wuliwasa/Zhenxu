
import {hasOptics} from '../core/optics'
import {lightInput} from './light'
import {soundSeek} from './audio-seek'
import {addAlpha} from './depth'
import {repeatFrame,coveragePass,spatialPass} from './alpha'
import {frameBias} from '../core/pts'
import {promises as f} from 'node:fs'
import path from 'node:path'
import {Asset,Clip,Track,Sequence,Project,Key,active,lengthOf,end,fpsRate,dimensions,atKey,clamp,assert,gain} from '../core/model'
import {blackPlane,coverage,coverPicture} from './track-matte'
import {surface} from '../core/layers'
import {letterInput} from './letter-output'
import {usesOutlines} from '../core/kinetic'
import {subtitles} from './ass'
import {inputArgs,ingestColor} from './media'
import {lookFilters,compositeLayer} from './looks'
import {sweep,expose,type Sweep} from './shutter'
import {steadyFilters} from './steady-filter'
import {deepPin,deepSteady} from './deep-transform'
import {pinFilters} from './pin'
import {revealFX} from './reveal'
import {rotoGraph} from './roto'
import {matteGraph} from './matte'
import {channelFx,masterFx,clipFx} from './mixing'
import {mixOf,speakRanges} from '../core/sound'
export type Range=[number,number]
export type RenderPlan={foldDown?:boolean;surround?:boolean;p:Project;seq:Sequence;w:number;h:number;subs:boolean;video:boolean;audio:boolean;ranges?:Range[];dry?:boolean;busOnly?:boolean;stemId?:string;alpha?:boolean;fullChroma?:boolean;deep?:boolean}
export function chunks(s:Sequence,lo:number,hi:number,limit=18,deep=false):Range[]{
  const refs=s.tracks.filter(t=>t.type==='video').flatMap(t=>t.clips.filter(c=>end(c)>lo&&c.start>=lo&&c.start<hi)).sort((a,b)=>a.start-b.start)
  const result:Range[]=[]
  // Keep concurrent native feeds bounded for consecutive cuts. Clips that
  // overlap at the same frame must be composited in the same pass.
  let start=lo,count=0,feeds=0
  for(const c of refs){
    const feed=!c.hidden&&hasOptics(c)
    if((count>=limit||feed&&feeds>=4)&&c.start>start){result.push([start,c.start]);start=c.start;count=0;feeds=0}
    count++
    if(feed)feeds++
  }
  result.push([start,hi])
  const edges=new Set<number>([lo,hi,...result.map(x=>x[0])])
  for(const t of s.tracks)if(t.type==='video')for(const c of t.clips){
    if(!c.hidden&&hasOptics(c))for(let f=Math.max(c.start,lo)+7200;f<Math.min(end(c),hi);f+=7200)edges.add(f)
    if(c.adjustment&&!c.hidden&&!t.hidden){for(const f of [c.start,end(c)])if(f>lo&&f<hi)edges.add(f)}
    for(const e of c.effects||[])if(e.keys)for(let i=14;i<e.keys.length-1;i+=14){
      const f=c.start+e.keys[i].f
      if(f>lo&&f<hi)edges.add(f)
    }
    if(c.steady&&!c.steady.off)for(let f=Math.max(c.start,lo)+480;f<Math.min(end(c),hi);f+=480)edges.add(f)
    if(c.effects?.some(x=>x.regions&&!x.off))for(let f=Math.max(c.start,lo)+600;f<Math.min(end(c),hi);f+=600)edges.add(f)
    if(c.roto?.length){
      let a=Infinity,b=0
      for(const m of c.roto)if(!m.off&&m.keys.length>1){a=Math.min(a,m.keys[0].f);b=Math.max(b,m.keys.at(-1)!.f)}
      for(let f=Math.max(lo,a+c.start)+900;f<Math.min(b+c.start,hi);f+=900)edges.add(f)
    }
    if(deep&&c.pins&&c.pins.length>1){
      const stride=c.shutter&&!c.shutter.off?Math.max(8,Math.floor(384/c.shutter.samples)):384
      const start=Math.max(lo,c.start+c.pins[0].f),endPin=Math.min(hi,c.start+c.pins.at(-1)!.f+1)
      if(start>lo&&start<hi)edges.add(start)
      if(endPin>lo&&endPin<hi)edges.add(endPin)
      for(let f=start+stride;f<endPin;f+=stride)edges.add(f)
    }
    if(c.pins)for(let i=12;i<c.pins.length-1;i+=12){const f=c.start+c.pins[i].f;if(f>lo&&f<hi)edges.add(f)}
    if(c.mask.path)for(let i=26;i<c.mask.path.length-1;i+=26){
      const f=c.start+c.mask.path[i].f
      if(f>lo&&f<hi)edges.add(f)
    }
    const step=c.shutter?32:96
    for(let i=step;i<c.keys.length-1;i+=step){
      const at=c.start+c.keys[i].f
      if(at>lo&&at<hi)edges.add(at)
    }
  }
  const all=[...edges].sort((a,b)=>a-b)
  return all.slice(1).map((v,i)=>[all[i],v])
}
export const num=(v:number)=>Number(v.toFixed(8)).toString()
import {type Axis,handlesAt,curved,extrema,poly} from '../core/curve-math'
function keyExpr(c:Clip,k:Axis,frame:string){
  if(!c.keys.length)return num(c[k])
  const keys=c.keys
  if(keys.every(x=>x[k]===keys[0][k])&&!curved(keys,k))return num(keys[0][k])
  // Binary subdivision keeps FFmpeg's expression parser and per-frame lookup
  // shallow, even for dense sampled motion. The last leaf holds the final pose.
  function leaf(i:number):string{
    if(i===keys.length-1)return num(keys[i][k])
    const l=keys[i],r=keys[i+1]
    const t=`(max(0,${frame}-${l.f})/${r.f-l.f})`
    let eased=t
    if(l.ease==='hold')eased='0'
    else if(l.ease){
      const [a,b]=l.ease
      eased=`(${t}*(${num(3*a)}+${t}*(${num(3*b-6*a)}+${t}*${num(1+3*a-3*b)})))`
    }
    let value=l[k]===r[k]?num(l[k]):`(${num(l[k])}+${num(r[k]-l[k])}*${eased})`
    if(l.arcs?.[k]){
       const arc=handlesAt(l,r,k)
       const [c0,c1,c2,c3]=poly(l[k],r[k],arc).map(num)
       value=arc==='hold'||c1==='0'&&c2==='0'&&c3==='0'?c0:`(${c0}+${t}*(${c1}+${t}*(${c2}+${t}*${c3})))`
    }
    return value
  }
  function tree(start:number,stop:number):string{
    if(stop-start===1)return leaf(start)
    const mid=(start+stop)>>>1
    return `if(lt(${frame},${keys[mid].f}),${tree(start,mid)},${tree(mid,stop)})`
  }
  return tree(0,keys.length)
}
function rateStages(speed:number){
  const arr:string[]=[]
  while(speed>2.00001){arr.push('atempo=2');speed/=2}
  while(speed<.49999){arr.push('atempo=0.5');speed*=2}
  if(Math.abs(speed-1)>1e-6)arr.push('atempo='+num(speed))
  return arr
}
const rgb=(v:string)=>'0x'+v.slice(1)
async function geometric(c:Clip,a:Asset,w:number,h:number,count:number,base:number,p:Project,dir:string,k:number,fps:string,full=false,shutter?:Sweep,whole=c,deep=false){
  const pix=deep?'format=yuva444p10le':full?'format=yuva444p':'format=yuva420p'
  const lit=hasOptics(c)
  const fx:string[]=lit?[]:ingestColor(a),{crop:u,mask:m}=c
  // Decode and grade a held picture once. Expand only just before the first
  // time-varying stage. A static portrait can still have animated opacity,
  // scale, position, clipping, rotated pins and motion blur.
  let held=count>1&&!lit&&!c.adjustment&&(a.kind==='image'||!!c.freeze)
  const expand=()=>{if(held){fx.push(repeatFrame(count,fps));held=false}}
  if(c.steady){
    expand()
    const [num,den]=fps.split('/').map(Number)
    fx.push(...(deep?deepSteady(c,a.w,a.h,base,count,num/den):steadyFilters(c,base,count,num/den)))
  }
  if(u.l||u.t||u.b||u.r)fx.push(`crop=w=iw*${num(1-u.l-u.r)}:h=ih*${num(1-u.t-u.b)}:x=iw*${u.l}:y=ih*${u.t}:exact=1`)
  if(c.flipX)fx.push('hflip')
  if(c.flipY)fx.push('vflip')
  const d=dimensions(c,a,w,h)
  // In our bundled swscale, n counts frames received (one-based).
  // rotate, geq and the overlay timer have separate zero-based clocks.
  const tick=shutter?shutter.tick('(n-1)'):`(n-1+${base})`
  let zoom=keyExpr(c,'scale',tick)
  const zin=c.inFx==='zoom'&&c.fadeIn&&base<c.fadeIn,zout=c.outFx==='zoom'&&c.fadeOut&&base+count>c.len-c.fadeOut
  if(zin||zout){
    const ease=[zin?`min(1,${tick}/${c.fadeIn})`:'1',zout?`min(1,(${c.len}-${tick})/${c.fadeOut})`:'1']
    zoom=`(${zoom})*(0.64+0.36*${ease.join('*')})`
  }
  const rotating=keyExpr(c,'rotation',shutter?shutter.tick('n'):`(n+${base})`)
  const maxZ=whole.keys.length?extrema(whole.keys,'scale').hi:whole.scale
  const dynamic=zoom.includes('if')||!!zin||!!zout||whole.keys.some(k=>k.scale!==whole.keys[0].scale)||curved(whole.keys,'scale')
  const sw=(v:number)=>Math.max(2,Math.round(v*Number(zoom)/2)*2)
  if(Math.max(d.w,d.h)*maxZ>16384)throw Error('缩放后的画面过大，请减小缩放或先裁剪素材')
  if(dynamic)fx.push(`scale=${Math.max(2,Math.round(d.w*maxZ/2)*2)}:${Math.max(2,Math.round(d.h*maxZ/2)*2)}:flags=bicubic`)
  else fx.push(`scale=${sw(d.w)}:${sw(d.h)}:flags=bicubic`)
  const useRGB=!!(c.grade||c.brightness!==1||c.contrast!==1||c.saturation!==1||c.hue||c.effects?.length||c.keyer?.enabled)
  if(!useRGB){
    fx[fx.length-1]+=':out_color_matrix=bt709:out_range=tv'
    fx.push(pix)
  }else if(deep)fx.push('format=gbrap16le')
  fx.push('setsar=1')
  const pw=dynamic?Math.max(2,Math.round(d.w*maxZ/2)*2):sw(d.w),ph=dynamic?Math.max(2,Math.round(d.h*maxZ/2)*2):sw(d.h)
  if(c.effects?.some(e=>!e.off&&(e.kind==='grain'||e.keys?.length||e.regions)))expand()
  fx.push(...await lookFilters(p,c,dir,h,pw,ph,'fx'+k,base,count,fps,deep))
  if(c.blur)fx.push('gblur=sigma='+num(c.blur*h/1080))
  if(useRGB)fx.push('scale=out_color_matrix=bt709:out_range=tv',pix)
  fx.push('setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited')
  const opacity=keyExpr(c,'opacity',`(N+${base})`),mask:string[]=[],gates:string[]=[],levels:string[]=[]
  let staticMask=''
  if(m.shape==='poly'||m.shape!=='none'&&m.path?.length){
    expand()
    fx.push(await matteGraph(m,pw,ph,fps,count,base,dir,k,full,deep))
  }else if(m.shape!=='none'){
    const x=`((X/W-${m.x})*${num(2/m.w)})`,y=`((Y/H-${m.y})*${num(2/m.h)})`
    const r=m.shape==='ellipse'?`sqrt(${x}*${x}+${y}*${y})`:`max(abs(${x}),abs(${y}))`
    const inside=m.feather?`clip((1-${r})/${num(m.feather)},0,1)`:`lte(${r},1)`
    staticMask=m.inverse?`(1-${inside})`:inside
    // Binary coverage commutes with alpha ramps. Pre-apply it once to the
    // held pixel plane so title plates and opaque borders stay inexpensive.
    if(held&&!m.feather){
       fx.push(spatialPass('base'+k,staticMask,'',deep));staticMask=''
    }
  }
  if(!opacity.includes('if')&&Number(opacity)!==1&&!deep)fx.push(`lut=a='val*${opacity}'`)
  expand()
  for(const entry of [true,false]){
    const fx=entry?c.inFx:c.outFx
    const frames=entry?c.fadeIn:c.fadeOut
    if(!frames||(entry?base>=frames:base+count<=c.len-frames))continue
    const q=entry?`((N+${base})/${frames})`:`((${c.len-base}-N)/${frames})`
    if(!['wipe','circle','diagonal','open'].includes(fx))continue
    gates.push(entry?`lt(n,${frames-base})`:`gte(n,${c.len-base-frames})`)
    if(fx==='wipe')mask.push(`lte(X/W,${q})`)
    if(fx==='circle')mask.push(`lte(hypot(X/W-0.5,Y/H-0.5),0.707107*${q})`)
    else if(fx==='diagonal')mask.push(`lte(X/W+Y/H,2*${q})`)
    else if(fx==='open')mask.push(`lte(abs(X/W-0.5),0.5*${q})`)
  }
  if(opacity.includes('if')||deep&&Number(opacity)!==1)levels.push(opacity)
  if(c.fadeIn&&(c.inFx==='fade'||c.inFx==='zoom')&&base<c.fadeIn){
    if(!base)fx.push(`fade=t=in:s=0:n=${c.fadeIn}:alpha=1`)
    else levels.push(`min(1,(N+${base})/${c.fadeIn})`)
  }
  if(c.fadeOut&&(c.outFx==='fade'||c.outFx==='zoom')&&base+count>c.len-c.fadeOut){
    if(c.len-base>=c.fadeOut)fx.push(`fade=t=out:s=${c.len-c.fadeOut-base}:n=${c.fadeOut}:alpha=1`)
    else levels.push(`min(1,(${c.len-base}-N)/${c.fadeOut})`)
  }
  if(staticMask||levels.length)fx.push(coveragePass('key'+k,staticMask,levels.join('*'),pw,ph,fps,count,deep))
  if(mask.length)fx.push(spatialPass('transition'+k,mask.join('*'),gates.join('+'),deep))
  for(const entry of [true,false]){
    const extra=await revealFX(c,base,count,pw,ph,fps,dir,k,entry,deep)
    if(extra)fx.push(extra)
  }
  if(c.roto?.some(row=>!row.off))fx.push(await rotoGraph(c.roto,pw,ph,fps,base,count,dir,k,deep))
  if(shutter)fx.push(...shutter.expand)
  if(c.pins)fx.push(...(deep?deepPin(c,pw,ph,base,count,!!shutter):pinFilters(c.pins,pw,ph,base,count,full,shutter?.tick('(on-1)'))))
  // Transparent guards stop rotate from repeating the last opaque pixel.
  if(rotating!=='0'){
    if(full)fx.push('premultiply=inplace=1:planes=7')
    fx.push('pad=iw+4:ih+4:2:2:color=black@0')
    const diag=Math.ceil(Math.hypot(d.w,d.h)*maxZ/2)*2
    const size=rotating.includes('if')||dynamic?`ow=${diag}:oh=${diag}`:`ow=ceil(rotw(${rotating}*PI/180)/2)*2:oh=ceil(roth(${rotating}*PI/180)/2)*2`
    fx.push(`rotate=angle='(${rotating})*PI/180':${size}:c=black@0`)
  }
  if(full&&rotating!=='0')fx.push('unpremultiply=inplace=1:planes=7')
  if(dynamic){
    // For a nonrotated layer use design space, not the already rounded
    // intermediate raster. Otherwise animated scale may round twice.
    const width=rotating==='0'?num(d.w):'iw/'+num(maxZ)
    const height=rotating==='0'?num(d.h):'ih/'+num(maxZ)
    fx.push(`scale=w='max(2,round(${width}/2*(${zoom}))*2)':h='max(2,round(${height}/2*(${zoom}))*2)':eval=frame:flags=${rotating!=='0'?'bilinear':'bicubic'}`)
  }
  return fx
}
export async function graph(plan:RenderPlan,start:number,stop:number,dir:string,tag:string){
  const {p,seq:s,w,h}=plan
  const assets=new Map(p.media.map(a=>[a.id,a]))
  const {a:rate,b:time}=fpsRate(s.fps),fps=rate+'/'+time,n=stop-start
  const sr=48000,sample=(f:number)=>Math.round(f/s.fps*sr),samples=sample(stop)-sample(start)
  const deep=!!plan.deep,normalFull=!!(plan.fullChroma||plan.alpha||deep),fmt=(plan.alpha?'yuva444p':normalFull?'yuv444p':'yuv420p')+(deep?'10le':'')
  const args:string[]=[],filters:string[]=[],sounds:string[]=[]
  const ranges=plan.audio&&!plan.dry?(plan.ranges??speakRanges(p,s)):[]
  let k=0,layer=0,tx=0,serial=0,v='base'
  if(plan.video)filters.push(`color=c=${plan.alpha?'black@0':rgb(s.bg)}:s=${w}x${h}:r=${fps},trim=end_frame=${n},setpts=PTS-STARTPTS,format=rgba,scale=out_color_matrix=bt709:out_range=tv,format=${fmt},setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited[base]`)
  let masks:string[]=[],matteIndex=0,restore=''
  const passes:{t:Track;target?:Track}[]=[]
  for(const t of [...s.tracks].reverse()){
    if(plan.video&&t.matte&&!t.hidden&&t.clips.some(c=>!c.hidden&&c.start<stop&&end(c)>start)){
      const src=s.tracks.find(x=>x.id===t.matte!.source)
      if(!src)throw Error('轨道遮罩来源不存在，先选择有效的来源轨道。')
      const source={...src,muted:true,hidden:false}
      const visible=t.clips.filter(c=>!c.hidden&&c.start<stop&&end(c)>start)
      if(visible.length>1&&visible.some(c=>c.adjustment&&hasOptics(c))){
        // Rendering normally splits on adjustment edges. Also support a direct
        // graph request across several adjustments on a matted track.
        assert(!plan.audio,'镜头调整层需要使用独立的声音通道')
        for(const c of visible){
          const target={...t,clips:[c]}
          passes.push({t:source,target},{t:target})
        }
        continue
      }
      passes.push({t:source,target:t})
    }
    passes.push({t})
  }
  // Stage each underlying composite once. The matte must be built downstream
  // of the pair so it does not recursively duplicate earlier layers and inputs.
  const paired=new Map<string,string>()
  // A full opaque adjustment already contains the previous composite. It
  // requires neither a second raw plane nor a final source-over operation.
  const covers=(c:Clip)=>!plan.alpha&&c.start<=start&&end(c)>=stop&&
    c.opacity===1&&c.x===.5&&c.y===.5&&c.scale===1&&!c.rotation&&
    (!c.blend||c.blend==='normal')&&!c.keys.length&&!c.bindings?.length&&!c.rig&&
    !c.pins?.length&&!c.shutter&&!c.steady&&!c.keyer?.enabled&&!c.roto?.length&&
    !c.effects?.length&&!c.fadeIn&&!c.fadeOut&&c.mask.shape==='none'&&
    !c.crop.l&&!c.crop.t&&!c.crop.r&&!c.crop.b
  const stageLight=async(c:Clip,pair=true)=>{
    assert(!plan.audio,'镜头调整层需要使用独立的声音通道')
    const program=tag+'-light'+serial+'.ffgraph'
    const up=[...filters,`[${v}]scale=in_color_matrix=bt709:in_range=tv:out_range=full,format=rgba64le[rawPlane]`]
    await f.writeFile(path.join(dir,program),up.join(';\n'),'utf8')
    const decode=[...args,'-filter_complex_threads','4','-/filter_complex',program,'-map','[rawPlane]']
    const feed=lightInput({decode,w,h,effects:c.optics!,base:start-c.start,count:n,fps,rate:s.fps,dir,alpha:!!plan.alpha,hold:false,pair})
    const recover=`scale=out_color_matrix=bt709:out_range=tv,format=${fmt},setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited`
    const source='paired'+serial++
    k=1;args.length=0;filters.length=0
    if(!pair)filters.push(`[0:V:0]null[${source}]`)
    else filters.push(`[0:V:0]split[rawBack][rawFront]`,`[rawFront]crop=${w}:${h}:0:${h}[${source}]`,`[rawBack]crop=${w}:${h}:0:0,${recover}[rawBase]`)
    args.push(...feed)
    v=pair?'rawBase':''
    return source
  }
  for(const {t,target} of passes){
    const synthetic=!!target,full=synthetic||normalFull,alpha=synthetic||!!plan.alpha
    if(target){
      const c=target.clips.find(c=>!c.hidden&&c.start<stop&&end(c)>start&&c.adjustment&&hasOptics(c))
      if(c)paired.set(c.id,await stageLight(c))
      restore=v;v='trackMask'+matteIndex++
      filters.push(blackPlane(w,h,fps,n,v,deep))
    }
    const finish=()=>{
      if(!target)return
      const used=target.clips.filter(c=>!c.hidden&&c.start<stop&&end(c)>start).length
      masks=coverage(filters,v,'mask'+matteIndex,target.matte!.mode,used,deep)
      v=restore
    }
    const stems:string[]=[]
    const clips=t.clips.filter(c=>c.start<stop&&end(c)>start)
    if(t.type==='text'){
      const show=clips.filter(c=>!t.hidden&&!c.hidden&&(synthetic||plan.subs||!c.caption)&&c.text)
      if(show.length&&plan.video){
        // Keep the existing ASS compositor for ordinary title tracks. Group
        // motion titles on a shared straight-alpha layer in timeline order.
        const groups:{move:boolean;items:Clip[]}[]=[]
        for(const c of show){
           const move=usesOutlines(c),prev=groups.at(-1)
           if(prev&&move===prev.move)prev.items.push(c)
           else groups.push({move,items:[c]})
        }
        // Non-overlapping subtitles can share one feed even when only
        // some lines have an animator. Avoid one worker per subtitle.
        if(groups.length>2){
          const byTime=show.slice().sort((a,b)=>a.start-b.start)
          if(byTime.every((q,i)=>!i||q.start>=end(byTime[i-1])))groups.splice(0,groups.length,
            {move:false,items:show.filter(c=>!usesOutlines(c))},{move:true,items:show.filter(usesOutlines)})
        }
        for(const {move,items} of groups){
          if(move){
             const first=Math.max(start,items.reduce((z,c)=>Math.min(z,c.start),stop)),until=Math.min(stop,items.reduce((z,c)=>Math.max(z,end(c)),start))
             const feed=letterInput({w,h,base:{w:s.w,h:s.h},first,stop:until,clips:items},fps)
             const front='letters'+tx++,tagOut='layer'+layer
             const yuv='yuva444p'+(deep?'10le':'')
             args.push(...feed)
             filters.push(`[${k++}:V:0]scale=out_color_matrix=bt709:out_range=tv,format=${yuv},setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited,settb=${time}/${rate},setpts=N+${first-start}[${front}]`)
             const where=`x=0:y=0:eof_action=pass:repeatlast=0:enable='between(n,${first-start},${until-start-1})'`
             compositeLayer(v,front,tagOut,{...items[0],blend:'normal'},where,w,h,fps,n,filters,full,alpha,deep)
          }else{
             const file=tag+'-captions'+tx++ +'.ass'
             await f.writeFile(path.join(dir,file),subtitles(s,items,start,stop,w,h),'utf8')
             // Map each frame to an integer centisecond while libass draws it, then restore the exact project rate.
             filters.push(`[${v}]settb=1/100,setpts=N,ass=filename=${file}${alpha?':alpha=1':''},settb=${time}/${rate},setpts=N[layer${layer}]`)
          }
          v='layer'+layer++
        }
      }
      finish();continue
    }
    for(const original of clips){
      let c=original
      if(c.keys.length>14){
        let l=c.keys.findIndex(x=>x.f>=start-c.start-(c.shutter?1:0)),r=c.keys.findIndex(x=>x.f>=stop-c.start)
        c={...c,keys:c.keys.slice(l<0?-1:Math.max(0,l-1),r<0?undefined:r+1)}
      }
      const a=c.adjustment?surface(w,h):assets.get(c.asset!)!
      const picture=plan.video&&!c.hidden&&!t.hidden&&c.type==='video'
      const sound=plan.audio&&!c.freeze&&(!plan.stemId||plan.stemId===t.id)&&a.audio&&!c.muted&&!t.muted&&t.db>-60
      if(!picture&&!sound)continue
      if(a.offline||a.changed)throw Error('原始素材不可用，请先重连 '+a.name)
      const first=Math.max(start,c.start),last=Math.min(stop,end(c)),count=last-first,at=first-start,base=first-c.start
      const from=c.offset+(c.freeze?0:base*c.speed/s.fps)
      const duration=count/s.fps,still=a.kind==='image'
      // Seek slightly earlier. A direct -ss to a fractional timestamp discards the frame
      // already on screen, which made a one-frame export differ from full playback.
      const seek=still?0:Math.floor(Math.max(0,from-.18)*4)/4,pre=still?0:from-seek
      const position=sound?soundSeek(a,seek):undefined
      // Use distinct input streams for overlapping instances. Limit the read to the source interval plus decoder headroom.
      const incoming=args.length
      if(c.adjustment){if(!picture)continue}
      else if(still)args.push('-loop','1','-framerate',fps,'-t',num(Math.max(.14,2/s.fps)))
      else {
        if(position?.initial.length)args.push(...position.args)
        else{
          if(seek>0)args.push('-ss',num(seek))
          args.push('-t',num(pre+(c.freeze?.1:duration*c.speed)+.3))
        }
      }
      if(!c.adjustment)args.push(...inputArgs(a.path,a))
      if(picture){
        const vf=['settb=1/1000000',`setpts=(PTS-${Math.round(pre*1e6)}-${frameBias(a)})/${still?1:c.speed}`,`fps=${fps}:round=up:start_time=0`,...(c.freeze?['trim=end_frame=1']:[]),`tpad=stop_mode=clone:stop_duration=${num(Math.max(.3,duration))}`,`trim=end_frame=${count}`]
        if(!c.adjustment&&(still||c.freeze)){
           // Images have one real frame. A frozen video still needs the PTS-aware
           // selection above, but not repeated decoding or grading.
           if(still)vf.splice(0,vf.length,'trim=end_frame=1',`settb=${time}/${rate}`,'setpts=N')
           else vf.splice(-2,2)
        }
        const lit=hasOptics(c)
        const identity=c.adjustment?100000+layer:serial*200000+k
        let source=`${k}:V:0`
        const under='adjBg'+layer,alpha='adjAlpha'+layer
        if(lit&&!c.adjustment){
           const input=args.splice(incoming)
           const decode=[...input,'-filter_threads','4','-map','0:V:0','-vf',[...vf,...ingestColor(a),`scale=${a.w}:${a.h}:flags=bicubic`,'format=rgba64le','setsar=1'].join(',')]
           const feed=lightInput({decode,w:a.w,h:a.h,effects:c.optics!,base,count,fps,rate:s.fps,dir,alpha:!!a.alpha||still,hold:still||!!c.freeze})
           args.push(...feed)
           if(sound){k++;args.push(...input)}
           vf.splice(0,vf.length,`trim=end_frame=${count}`,`settb=${time}/${rate}`,'setpts=N')
        }else if(lit&&c.adjustment){
           source=paired.get(c.id)??await stageLight(c,!covers(c))
           paired.delete(c.id)
           if(plan.alpha){
             filters.push(`[${v}]split[${under}][${alpha}Raw]`,`[${alpha}Raw]alphaextract[${alpha}]`)
             v=under
           }
           vf.splice(0,vf.length,`trim=start_frame=${at}:end_frame=${at+count}`,`settb=${time}/${rate}`,'setpts=N',deep?'format=gbrp16le':'format=gbrp')
        }else if(c.adjustment){
           source='adjInput'+layer
           filters.push(`[${v}]split=${plan.alpha?3:2}[${under}][${source}]${plan.alpha?'['+alpha+'Raw]':''}`)
           if(plan.alpha)filters.push(`[${alpha}Raw]alphaextract[${alpha}]`)
           v=under
           vf.splice(0,vf.length,`trim=start_frame=${at}:end_frame=${at+count}`,'setpts=PTS-STARTPTS',deep?'format=yuv444p10le':full?'format=yuv444p':'format=yuv420p')
        }
        const shutter=sweep(c,a,w,h,base,count,rate,time)
        vf.push(...await geometric(c,a,w,h,count,base,p,dir,identity,fps,full||!!shutter,shutter,original,deep),`setpts=N+${shutter?0:at}`)
        filters.push(`[${source}]${vf.join(',')}[pic${identity}]`)
        const tf=shutter?shutter.tick(`round(t*${rate*shutter.n}/${time})`):`(t*${num(s.fps)}+${base-at})`
        let x=keyExpr(c,'x',tf)
        const y=keyExpr(c,'y',tf)
        if(c.inFx==='slide'&&c.fadeIn)x+=`+min(0,${tf}/${c.fadeIn}-1)`
        if(c.outFx==='slide'&&c.fadeOut)x+=`+max(0,1-(${c.len}-${tf})/${c.fadeOut})`
        const overlay=`x='round((${x})*main_w-overlay_w/2)':y='round((${y})*main_h-overlay_h/2)':eval=frame:eof_action=pass:repeatlast=0:enable='between(n,${at},${at+count-1})'`
        const output='layer'+layer
        let pic='pic'+identity,placement=overlay
        if(shutter){
          const result=expose(filters,shutter,pic,x,y,w,h,at,deep)
          pic=result.pic;placement=result.overlay
        }
        if(t.matte&&!synthetic){
          const mask=masks.shift()
          if(!mask)throw Error('遮罩图层与视频范围不匹配')
          pic=coverPicture(filters,pic,mask,placement,w,h,fps,n,deep)
          placement='x=0:y=0:eof_action=pass:repeatlast=0'
        }
        if(!v)filters.push(`[${pic}]format=${fmt}[${output}]`)
        else compositeLayer(v,pic,output+(plan.alpha&&c.adjustment?'Color':''),c,placement,w,h,fps,n,filters,full,synthetic||!!plan.alpha,deep)
        if(plan.alpha&&c.adjustment)filters.push(addAlpha(`[${output}Color]`,`[${alpha}]`,deep)+`[${output}]`)
        v='layer'+layer++
      }
      if(sound){
        const total=sample(last)-sample(first),delay=sample(first)-sample(start)
        const af=[...(position?.initial||[]),'aresample=48000:async=1:first_pts=0',`atrim=start_sample=${Math.round(pre*48000)}`,'asetpts=N/SR/TB',...(a.stem&&a.stem.channel>=0&&a.streams?.[0].channels===1?['pan=stereo|c0=c0|c1=c0']:[]),'aformat=sample_fmts=fltp:channel_layouts=stereo',...rateStages(c.speed)]
        if(c.denoise)af.push('afftdn=nf=-25')
        if(c.voice)af.push('highpass=precision=f64:f=80','acompressor=threshold=0.13:ratio=3:attack=12:release=160:makeup=1.5')
        af.push(...clipFx(original,s.fps,first,last))
        af.push(`apad=whole_len=${total}`,`atrim=end_sample=${total}`,`adelay=${delay}S:all=1`)
        filters.push(`[${k}:a:0]${af.join(',')}[snd${k}]`);stems.push(`[snd${k}]`)
      }
      if(!c.adjustment)k++
    }
    finish()
    if(stems.length){
      const label='bus'+sounds.length
      const chain=plan.dry?[]:channelFx(s,t,mixOf(t),ranges,start,stop)
      if(stems.length>1)chain.unshift('amix=inputs='+stems.length+':duration=longest:normalize=0')
      if(!chain.length)chain.push('anull')
      filters.push(stems.join('')+chain.join(',')+'['+label+']')
      sounds.push('['+label+']')
    }
  }
  if(plan.video)filters.push(`[${v}]format=${fmt},setsar=1,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited[vout]`)
  if(plan.audio){
    if(sounds.length){
      filters.push(`${sounds.join('')}amix=inputs=${sounds.length}:duration=longest:normalize=0,${masterFx(s,samples,plan.dry||plan.busOnly)}[aout]`)
    }else filters.push(`anullsrc=r=48000:cl=stereo,atrim=end_sample=${samples},asetpts=N/SR/TB[aout]`)
  }
  const script=tag+'.ffgraph'
  await f.writeFile(path.join(dir,script),filters.join(';\n'),'utf8')
  const precision=deep&&s.tracks.some(t=>t.type==='video'&&t.clips.some(c=>c.start<stop&&end(c)>start&&(c.pins?.length||c.steady&&!c.steady.off)))
  args.push('-filter_complex_threads',precision?'12':'4','-/filter_complex',script)
  if(plan.video)args.push('-map','[vout]')
  if(plan.audio)args.push('-map','[aout]')
  return args
}
