
import { Project,Track,Lane,Asset,Clip,Key,Sequence,Mark,FORMAT,VERSION,now,track,sequence,mainTrack,makeClip,seqClone,atKey,active,sorted,findClip,frameAt,keyProps,mediaBy,uid,end,lengthOf,clamp,assert,isCovering,trueFPS } from './model'
import {resolveFont} from './fonts'
import {validWipe,isPattern} from './reveal'
import {seam,attach,detach,validSeam,seamLen} from './seam'
import {handles,frozen,transitionNames} from './motion'
import {insertKey} from './spline'
import {slicedChannels,validChannels} from './curve-math'
import {sliceEase} from './model'
import {rebase,sliced} from './envelope'
import {validGrade,validEffects} from './looks'
import {matteModes} from './model'
import {insertAdjustment} from './layers'
import {checkAccent,createAccent,placeAccent} from './accent'
import {validSteady} from './steady'
import {logged} from './source-cut'
import {validAutomation,shiftAutomation,cutAutomation,openAutomation} from './automation'
import {addStems,checkStem,listenOriginal} from './isolation'
import {validateStreams,installChannels} from './channels'
import {validMaskPath,scaleMask,sliceMask,maskOffset} from './mask'
import {cutMap,mergeCuts,type Range} from './paper'
import {speechRows} from './caption'
import {markChanges,validateComps,insertComposite,refreshComposite,expandComposite} from './compound'
import {paste,convertClip} from './clipboard'
import {validBoard} from './board'
import {plateSources,usesPlate} from './plates'
import {validThree} from './world'
import {validStage} from './stage'
import {validFigure} from './figure'
import {copyForEdit} from './transaction'
import {addCard,subtitlePatch} from './title-templates'
import {commitSheet} from './sheet'
import {validType,scaleType,remapText} from './typography'
import {installSound,validateSpectralAsset} from './spectral'
import {validateDerived} from './portrait'
import {validWarp} from './retime'
import {validRack} from './rack'
import {validSpatial,mapField} from './spatial'
import {validMixer,validActivity} from './sound'
/** All project edits use this transaction layer. No filesystem or plugin operations here. */
export type Op={op:string; [k:string]:any}
export type Result={p:Project; ids:string[]}
const finite=(x:unknown,l:number,h:number)=>typeof x==='number'&&Number.isFinite(x)&&x>=l&&x<=h
const validInt=(x:unknown,l=0,h=1e9)=>Number.isInteger(x)&&finite(x,l,h)
const color=(x:any)=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x)
const label=(x:any,len=2000)=>typeof x==='string'&&x.length<=len
import {validReview,validRegion} from './review'
const idOk=(x:any)=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,70}$/.test(x)
export const limits={x:[-3,4],y:[-3,4],rotation:[-3600,3600],scale:[.02,12],opacity:[0,1],db:[-60,18],speed:[.1,8],brightness:[0,3],contrast:[0,3],saturation:[0,4],hue:[-360,360],blur:[0,50]} as Record<string,number[]>
const keyOK=(k:any)=>validChannels(k)&&(k.ease==null||k.ease==='hold'||Array.isArray(k.ease)&&k.ease.length===2&&k.ease.every((x:any)=>finite(x,0,1)))&&keyProps.every(p=>finite(k[p],limits[p][0],limits[p][1]))
export function validate(p:Project) {
  assert(p&&p.format===FORMAT&&p.schema===VERSION,'工程格式不兼容，请使用帧序工程文件')
  assert(idOk(p.id)&&Array.isArray(p.sequences)&&p.sequences.length>0&&Array.isArray(p.media)&&label(p.name,200)&&validInt(p.revision),'工程信息不完整')
  assert(p.sequences.some(s=>s.id===p.active),'未找到当前时间线')
  assert(label(p.label,200)&&label(p.modified,60)&&label(p.created,60)&&label(p.by,120)&&(p.brief===undefined||label(p.brief,100000)),'工程说明或版本信息不正确')
  if(p.board)assert(Array.isArray(p.board)&&p.board.length<=50000&&p.board.every(validBoard),'分镜表关联格式无效')
  if(p.luts)for(const [key,item] of Object.entries(p.luts)){
    assert(idOk(key)&&label(item.name,100)&&validInt(item.size,2,33)&&typeof item.data==='string'&&item.data.length===8*item.size**3&&/^[a-zA-Z0-9+/]+$/.test(item.data),'无效的调色表')
  }
  const assets=new Map<string,Asset>(), all=new Set<string>()
  function checkId(id:string){assert(idOk(id)&&!all.has(id),'无效或重复的编号');all.add(id)}
  for(const a of p.media){
    assert(a.reference==null||typeof a.reference==='boolean'&&(!a.reference||a.kind==='video'),'参考片标记仅适用于视频')
    assert(logged(a),'素材选段的时间或备注无效，请检查出入点。')
    if(a.layer)assert(a.kind==='image'&&idOk(a.layer.source)&&['image','layer'].includes(a.layer.role)&&validInt(a.layer.index,-1,65536),'设计稿图层信息无效')
    assert(validateStreams(a),'素材声道信息不正确')
    checkStem(a,p)
    validateSpectralAsset(a,p)
    if(a.tick!=null)assert(finite(a.tick,0,1000),'视频时间基准有误。')
    if(a.sample!=null)assert(typeof a.sample==='string'&&/^[0-9a-f]{64}$/.test(a.sample),'素材指纹无效')
    if(a.sequenceInfo){const x=a.sequenceInfo;assert(a.kind==='video'&&label(x.pattern,400)&&validInt(x.first,0,1e10)&&validInt(x.last,x.first,1e10)&&validInt(x.missing)&&validInt(x.count,2,200000)&&finite(x.fps,1,120)&&['strict','skip','hold'].includes(x.policy),'图像序列信息无效')}
    if(a.world)assert(a.kind==='video'&&a.alpha&&!a.audio&&!a.art&&a.world.world.w===a.w&&a.world.world.h===a.h&&validThree(a.world),'三维合成参数无效或缺少模型数据')
    if(a.art)assert(a.kind==='video'&&a.alpha&&!a.audio&&a.art.w===a.w&&a.art.h===a.h&&validStage(a.art),'动态图形参数无效')
    if(a.figure)assert(a.kind==='image'&&validFigure(a.figure),'图形参数不正确')
    checkId(a.id);assert(['video','audio','image'].includes(a.kind)&&label(a.name,400)&&label(a.path,32760)&&/^[a-f0-9]{12,64}$/.test(a.hash)&&finite(a.duration,0,864000)&&finite(a.fps,0,10000),'无效媒体信息')
    assert(a.kind==='audio'||(validInt(a.w,1,65536)&&validInt(a.h,1,65536)),'原片尺寸无效');assets.set(a.id,a)
  }
  validateDerived(assets)
  for(const a of p.media)if(a.world)for(const key of plateSources(a.world.world)){
    const item=assets.get(key)
    assert(item&&!item.world&&!item.art&&!item.compound&&item.kind!=='audio','三维画屏缺少有效的原始影像')
  }
  for(const a of p.media)if(a.warp){const o=assets.get(a.warp.source);assert(validWarp(a.warp)&&o&&!o.warp&&o.kind===a.kind&&o!==a,'变速素材与原片的关联无效')}
  for(const s of p.sequences){
    checkId(s.id)
    assert(label(s.name,200)&&finite(s.fps,1,120)&&validInt(s.w,16,8192)&&validInt(s.h,16,8192)&&s.w%2===0&&s.h%2===0&&color(s.bg)&&finite(s.masterDb,-60,18),'时间线尺寸、帧率或背景不正确')
    assert(Array.isArray(s.marks)&&Array.isArray(s.tracks)&&s.tracks.length>0&&s.tracks.length<=128,'请保留至少一条轨道，最多 128 条')
    assert((s.in==null||validInt(s.in))&&(s.out==null||validInt(s.out))&&(s.in==null||s.out==null||s.in<s.out),'出点必须在入点之后')
    for(const m of s.marks){checkId(m.id);assert(validInt(m.frame)&&label(m.text)&&['note','ok','warn'].includes(m.kind),'标记格式有误')
      if(m.source)assert(idOk(m.source.asset)&&finite(m.source.t,0,864000),'标记素材与时间不正确')
      if(m.region)assert(validRegion(m.region),'框选范围超出画面')
      if(m.review)assert(validReview(m.review,m.region),'复核标记字段无效，请检查箭头、缩放范围与基准')}
    for(const t of s.tracks){
      if(t.matte!=null){
        const src=s.tracks.find(q=>q.id===t.matte?.source)
        assert(t.type==='video'&&Object.hasOwn(matteModes,t.matte.mode)&&src&&src!==t&&src.type!=='audio'&&!src.matte&&!src.clips.some(c=>!!c.adjustment),'轨道遮罩只能引用另一条未套用遮罩的画面或文字轨。删除或组合前请包含遮罩来源，或先解除关联。')
      }
      if(t.cam!=null)assert(t.type==='video'&&validInt(t.cam,0,12),'机位编号不正确')
      checkId(t.id);assert(label(t.name,200)&&['audio','video','text'].includes(t.type)&&Array.isArray(t.clips)&&finite(t.db,-60,18)&&validAutomation(t.automation)&&validMixer(t.mix)&&validSpatial(t.spatial)&&(!t.spatial||t.type!=='text')&&validRack(t.rack)&&validActivity(t.dialogue),'轨道信息不正确')
      for(const c of t.clips) {
        checkId(c.id)
        assert(c.type===t.type&&(!c.group||idOk(c.group))&&label(c.name,400)&&validInt(c.start)&&validInt(c.len,1)&&finite(c.offset,0,864000),'片段位置、长度或轨道类型不正确')
        for(const [k,[lo,hi]] of Object.entries(limits))assert(finite((c as any)[k],lo,hi),'超出可用范围 '+k)
        assert([c.flipX,c.flipY,c.muted,c.hidden].every(v=>typeof v==='boolean')&&[c.denoise,c.voice,c.caption,c.locked,c.freeze].every(v=>v==null||typeof v==='boolean')&&(c.note==null||label(c.note,6000)),'片段开关或备注格式错误')
        if(c.kinetic!=null)assert(c.type==='text','逐字动效只适用于标题与字幕')
        if(c.adjustment){
          assert(c.type==='video'&&!c.asset&&!c.freeze&&c.adjustment===true,'调整层必须独立于源素材')
        }else if(c.type==='text'){
          const a=c.style
          assert((c.reveal==null||validInt(c.reveal))&&!c.asset&&label(c.text,6000)&&a&&label(a.font,90)&&/^[\w\u3400-\u9fff .()-]+$/.test(a.font)&&finite(a.size,.009,.6)&&color(a.fill)&&color(a.outline)&&color(a.bg)&&finite(a.stroke,0,.5)&&finite(a.box,0,1)&&validType(c)&&['left','center','right'].includes(a.align),'文字样式不正确')
        }else{
          const a=assets.get(c.asset||'')
          if(!a)throw Error('请先导入片段对应的素材')
          assert(t.type==='video'?a.kind!=='audio':a.audio,'素材与轨道类型不匹配')
          if(a.kind!=='image')assert(c.offset<a.duration+.00001&&(c.freeze||c.len<=Math.max(1,Math.round((a.duration-c.offset)*s.fps/c.speed))+1),'裁切超过原素材长度 '+a.name)
        }
        assert((c.audioIn==null||validInt(c.audioIn,0,c.len))&&(c.audioOut==null||validInt(c.audioOut,0,c.len))&&validInt(c.fadeIn,0,c.len)&&validInt(c.fadeOut,0,c.len)&&['none',...Object.keys(transitionNames)].includes(c.inFx)&&['none',...Object.keys(transitionNames)].includes(c.outFx),'过渡长度超出片段范围')
        if(c.seam!=null||c.joinTo!=null)assert((c.seam==null||validSeam(c.seam))&&(c.joinTo==null||idOk(c.joinTo)),'转场接缝信息异常')
        if(c.wipeIn!=null||c.wipeOut!=null)assert((!c.wipeIn||validWipe(c.wipeIn))&&(!c.wipeOut||validWipe(c.wipeOut)),'请核对转场羽化和时间曲线')
        assert(['cover','contain','stretch'].includes(c.fit)&&Array.isArray(c.keys)&&c.keys.length<=1000&&c.keys.every((k,i)=>validInt(k.f,0,c.len-1)&&keyOK(k)&&(i===0||k.f>c.keys[i-1].f)),'关键帧位置或数值超出范围')
        assert(validGrade(c.grade!,p.luts)&&validEffects(c),'效果或调色参数超出范围')
        const u=c.crop,m=c.mask
        assert(u&&[u.l,u.t,u.r,u.b].every(v=>finite(v,0,.98))&&u.l+u.r<.99&&u.b+u.t<.99,'裁剪后画面太小')
        assert(m&&(m.feather==null||finite(m.feather,0,1))&&['none','ellipse','rect','poly'].includes(m.shape)&&validMaskPath(m,c.len)&&finite(m.x,0,1)&&finite(m.y,0,1)&&finite(m.w,.01,2)&&finite(m.h,.01,2),'蒙版参数不正确')
        if(c.optics!=null)assert(c.type==='video'&&validOptics(c.optics,c.len),'镜头特效的数值、类型或动画时间超出范围')
        if(c.roto!=null)assert(c.type==='video'&&validRoto(c.roto,c.len),'分层蒙版曲线、节点或时间范围无效')
        if(c.shutter!=null)assert(c.type==='video'&&validShutter(c.shutter),'运动模糊参数无效')
        if(c.bindings!=null)assert(c.type!=='audio'&&!c.adjustment&&validBindings(c.bindings),'控制层数据或范围无效')
        if(c.rig!=null)assert(c.type==='video'&&!c.adjustment&&validRig(c.rig),'分层镜头数据或取景超出范围')
        if(c.steady!=null)assert(c.type==='video'&&validSteady(c.steady,assets.get(c.asset||'')),'稳像轨迹与素材不匹配。请重新分析。')
        if(c.pins!=null)assert(c.type==='video'&&validPins(c.pins,c.len),'透视角点互相交叉、过近或动画超出范围')
        if(c.freeze)assert(c.type==='video'&&c.muted,'定格片段无法启用原声')
        if(c.color)assert(color(c.color),'片段颜色有误')
      }
    }
  }
  validateComps(p)
  return p
}
import {validOptics,cutOptics,scaleOptics} from './optics'
import {validRoto,cropRoto,scaleRoto} from './roto'
import {validShutter} from './shutter'
import {validBindings} from './control'
import {validRig} from './rig'
import {validPins,scalePins,slicePins} from './pin'
function assign(obj:any,patch:any,allowed:string){
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('请提供参数')
  if(obj.type==='text'&&typeof patch.text==='string'&&patch.text!==obj.text)Object.assign(obj,remapText(obj,patch.text))
  for(const k of Object.keys(patch)){
    if(!allowed.split(' ').includes(k))throw Error('不支持编辑属性 '+k)
    obj[k]=structuredClone(patch[k])
  }
}
const editable=(t:Track,c?:Clip)=>assert(!t.locked&&!c?.locked,'此轨道或片段已锁定')
const props='optics steady wipeIn wipeOut bindings roto shutter rig pins reveal kinetic typeTime marks cues freeze name text style caption fit x y rotation scale flipX flipY muted hidden opacity db brightness contrast saturation hue blur audioIn audioOut fadeIn fadeOut inFx outFx keys crop mask blend grade effects keyer note color denoise voice'
function clean(c:Clip){
  if(c.audioIn!=null)c.audioIn=Math.min(c.len,c.audioIn)
  if(c.audioOut!=null)c.audioOut=Math.min(c.len,c.audioOut)
  c.fadeIn=Math.min(c.len,c.fadeIn)
  c.fadeOut=Math.min(c.len,c.fadeOut)
  if(c.optics?.some(x=>Object.values(x.keys||{}).some(list=>list.at(-1)?.f!>=c.len)))c.optics=cutOptics(c.optics,0,c.len)
  if(c.effects?.some(e=>e.keys?.some(k=>k.f>=c.len)||e.regions?.areas.some(a=>a.hi>c.len)||e.regions?.review?.some(f=>f>=c.len)))c.effects=c.effects.map(e=>sliced(e,0,c.len))
  if(c.roto?.some(r=>r.keys.at(-1)!.f>=c.len))c.roto=cropRoto(c.roto,0,c.len)
  if(c.pins?.some(k=>k.f>=c.len))c.pins=slicePins(c.pins,0,c.len)
  if(c.mask.path?.some(k=>k.f>=c.len))c.mask=sliceMask(c.mask,0,c.len)
  c.keys=c.keys.filter(k=>k.f>=0&&k.f<c.len).sort((a,b)=>a.f-b.f)
}
export function rescale(c:Clip,ratio:number,forced?:number){
  const map=new Map<number,Key>()
  const newLen=forced??Math.max(1,Math.round(c.len*ratio))
  for(const k of c.keys){const f=Math.min(newLen-1,Math.round(k.f*ratio));map.set(f,{...k,f})}
  c.keys=[...map.values()];c.len=newLen
  if(c.type==='text')scaleType(c,ratio)
  if(c.reveal)c.reveal=Math.round(c.reveal*ratio)
  if(c.bindings)c.bindings=c.bindings.map(b=>({...b,rate:b.rate/ratio}))
  if(c.rig)c.rig={...c.rig,rate:c.rig.rate/ratio}
  if(c.roto)c.roto=scaleRoto(c.roto,ratio,c.len)
  if(c.pins)c.pins=scalePins(c.pins,ratio,c.len)
  c.mask=scaleMask(c.mask,ratio,c.len)
  if(c.optics)c.optics=scaleOptics(c.optics,ratio,c.len)
  if(c.effects)c.effects=c.effects.map(e=>rebase(e,ratio,c.len))
  if(c.audioIn!=null)c.audioIn=Math.round(c.audioIn*ratio)
  if(c.audioOut!=null)c.audioOut=Math.round(c.audioOut*ratio)
  c.fadeIn=Math.round(c.fadeIn*ratio);c.fadeOut=Math.round(c.fadeOut*ratio);clean(c)
}
/** Preserve the interpolation at a new boundary; handles cuts inside a keyframed shot. */
export function sliceClip(c:Clip,lo:number,hi:number,fps:number,id=c.id):Clip{
  assert(hi>lo&&lo>=0,'片段至少保留一帧')
  const delta=lo-c.start, out=structuredClone(c)
  out.id=id;out.start=lo;out.len=hi-lo
  if(c.type==='text'&&(c.kinetic||c.cues?.length||c.style?.light&&c.style.light!=='none'||c.reveal||c.typeTime))out.typeTime={offset:(c.typeTime?.offset||0)+delta,duration:c.typeTime?.duration||c.len}
  if(c.type!=='text'&&!c.adjustment)out.offset=Math.max(0,frameAt(c,lo,fps))
  if(c.keys.length){
    const map=new Map<number,Key>()
    const add=(k:Key)=>map.set(k.f-delta,{...k,f:k.f-delta})
    add(atKey(c,delta));c.keys.filter(k=>k.f>delta&&k.f<hi-c.start-1).forEach(add);add(atKey(c,hi-c.start-1))
    out.keys=[...map.values()]
    for(let i=0;i<out.keys.length-1;i++){
      const key=out.keys[i],lo=key.f+delta,hi=out.keys[i+1].f+delta
      const idx=c.keys.findIndex(k=>k.f>lo)
      if(idx<=0)continue
      const l=c.keys[idx-1],r=c.keys[idx]
      if(l.arcs)key.arcs=slicedChannels(l,r,(lo-l.f)/(r.f-l.f),(hi-l.f)/(r.f-l.f))
      if(l.ease)key.ease=sliceEase(l.ease,(lo-l.f)/(r.f-l.f),(hi-l.f)/(r.f-l.f))
    }
  }
  if(out.bindings)out.bindings=out.bindings.map(b=>({...b,offset:b.offset+delta*b.rate}))
  if(out.rig)out.rig={...out.rig,offset:out.rig.offset+delta*out.rig.rate}
  if(out.roto)out.roto=cropRoto(out.roto,delta,out.len)
  if(out.pins)out.pins=slicePins(out.pins,delta,out.len)
  out.mask=sliceMask(out.mask,delta,out.len)
  if(out.optics)out.optics=cutOptics(out.optics,delta,out.len)
  if(out.effects)out.effects=out.effects.map(e=>sliced(e,delta,out.len))
  clean(out);return out
}
function makeRoom(s:Sequence,at:number,len:number,freeze=false){
 const groups=new Map<string,string>()
 for(const tr of s.tracks){
   if(tr.locked)continue
   if(tr.automation)tr.automation=openAutomation(tr.automation,at,len)
   if(tr.spatial)tr.spatial=mapField(tr.spatial,a=>openAutomation(a,at,len))
   for(const x of [...tr.clips]){
     if(x.locked||end(x)<=at)continue
     if(x.start>=at){x.start+=len;continue}
     const right=sliceClip(x,at,end(x),s.fps,uid())
     right.start+=len;right.fadeIn=0;delete right.audioIn
     if(right.group){
       if(!groups.has(right.group))groups.set(right.group,uid())
       right.group=groups.get(right.group)
     }
     if(x.seam||right.seam){delete right.seam;delete right.wipeIn}
     tr.clips.push(right)
     Object.assign(x,sliceClip(x,x.start,at,s.fps),{fadeOut:0,audioOut:undefined,joinTo:undefined,wipeOut:undefined})
   }
 }
 for(const m of s.marks)if(freeze?m.frame>at:m.frame>=at)m.frame+=len
 if(s.in!=null&&(freeze?s.in>at:s.in>=at))s.in+=len
 if(s.out!=null&&s.out>at)s.out+=len
}
export function cutInterval(s:Sequence,l:number,r:number,ripple:boolean,only?:string){
  assert(validInt(l)&&validInt(r)&&r>l,'需要有效的剪辑区间')
  let touched=false
  for(const t of s.tracks){
    if(t.locked||(only&&t.id!==only))continue
    const clips:Clip[]=[]
    for(const c of t.clips){
      if(end(c)<=l||c.locked){clips.push(c);continue}
      if(c.start>=r){if(ripple)c.start-=r-l;clips.push(c);continue}
      touched=true
      if(c.start<l){const left=sliceClip(c,c.start,l,s.fps);left.fadeOut=0;delete left.audioOut;clips.push(left)}
      if(end(c)>r){const right=sliceClip(c,r,end(c),s.fps,c.start<l?uid():c.id);if(ripple)right.start-=r-l;right.fadeIn=0;delete right.audioIn;clips.push(right)}
    }
    t.clips=sorted(clips)
    if(ripple&&t.spatial)t.spatial=mapField(t.spatial,a=>cutAutomation(a,[{start:l,end:r}],{at:(f:number)=>f>=r?f-r+l:Math.min(l,f)}))
    if(ripple&&t.automation)t.automation=cutAutomation(t.automation,[{start:l,end:r}],{at:(f:number)=>f>=r?f-r+l:Math.min(l,f)})
  }
  if(ripple&&!only){for(const m of s.marks)m.frame=m.frame>=r?m.frame-r+l:Math.min(l,m.frame);delete s.in;delete s.out}
  return touched
}
/** Remove thousands of transcript holes in one traversal, retaining the protected layers. */
export function spliceAll(s:Sequence,raw:Range[]){
  const length=lengthOf(s)
  assert(Array.isArray(raw)&&raw.length<=100000&&raw.every(x=>validInt(x.start,0,length-1)&&validInt(x.end,x.start+1,length)),'批量裁切范围超出时间线')
  const ranges=mergeCuts(raw),map=cutMap(ranges)
  assert(map.total<length,'请至少保留一帧')
  if(!ranges.length)return
  const groups=new Map<string,string>()
  for(const t of s.tracks){
   if(t.locked)continue
   const result:Clip[]=[]
   for(const c of t.clips){
     if(c.locked){result.push(c);continue}
     const stop=end(c)
     let pos=c.start,i=map.index(c.start),used=false
     const push=(lo:number,hi:number,part:number)=>{
      if(hi<=lo)return
      const piece=lo===c.start&&hi===stop?{...c}:sliceClip(c,lo,hi,s.fps,used?uid():c.id)
      used=true
      if(lo!==c.start){piece.fadeIn=0;delete piece.audioIn}
      if(hi!==stop){piece.fadeOut=0;delete piece.audioOut}
      if(piece.group){
       const name=piece.group+'_'+part
       if(!groups.has(name))groups.set(name,uid())
       piece.group=groups.get(name)
      }
      piece.start=map.at(lo);result.push(piece)
     }
     while(i<ranges.length&&ranges[i].start<stop){
       const x=ranges[i];push(pos,x.start,i)
       pos=x.end;i++
     }
     push(pos,stop,i)
   }
   t.clips=sorted(result)
   if(t.automation)t.automation=cutAutomation(t.automation,ranges,map)
   if(t.spatial)t.spatial=mapField(t.spatial,a=>cutAutomation(a,ranges,map))
  }
  for(const m of s.marks)m.frame=map.at(m.frame)
  if(s.in!=null)s.in=map.at(s.in)
  if(s.out!=null)s.out=map.at(s.out)
  if(s.in!=null&&s.out!=null&&s.in>=s.out){delete s.in;delete s.out}
}
export interface EditObserver{
  before:(p:Project,op:Op)=>void
  after:(p:Project,op:Op,last:string,index:number)=>void
  prepare:()=>Promise<void>
}
export function apply(p0:Project,ops:Op[],actor='本机',title='编辑',trusted=false,immutable=false,observer?:EditObserver):Result{
  const p=immutable?copyForEdit(p0,ops):structuredClone(p0)
  const ids:string[]=[]
  assert(Array.isArray(ops)&&ops.length>0&&ops.length<=20000,'操作清单为空或过长')
  let last=''
  for(const [index,cmd] of ops.entries()){
    try{
      let s=active(p)
      const ref=(x:string)=>x==='$last'?last:x
      const get=(id:string=cmd.id)=>{
        const hit=findClip(s,ref(id));if(!hit)throw Error('片段不存在或已被修改');return hit
      }
      const lane=(id=cmd.track||cmd.id)=>{
        const t=s.tracks.find(t=>t.id===ref(id));if(!t)throw Error('轨道不存在');return t
      }
      const media=(id=cmd.asset)=>{
        const a=mediaBy(p,id);if(!a)throw Error('素材不存在');return a
      }
      const each=(fn:(t:Track,c:Clip)=>void,unlock=false)=>{
        const list=new Set<string>((cmd.ids||[cmd.id]).map(ref))
        if(list.size>=24){
          const hits=new Map<string,{track:Track;c:Clip}>()
          for(const track of s.tracks)for(const c of track.clips)if(list.has(c.id))hits.set(c.id,{track,c})
          for(const id of list){const hit=hits.get(id);assert(hit,'片段不存在或已被修改');if(!unlock)editable(hit.track,hit.c);fn(hit.track,hit.c)}
        }else for(const id of list){const {track:t,c}=get(id);if(!unlock)editable(t,c);fn(t,c)}
      }
      const announce=(id:string)=>{ids.push(id);last=id}
      observer?.before(p,cmd)
      switch(cmd.op){
        case 'isolate':{
          assert(trusted,'请从本机人声分离窗口操作')
          for(const id of addStems(p,cmd.request,cmd.media).ids)announce(id)
          break
        }
        case 'compare-stems':{
          assert(trusted,'请从人声分离窗口切换')
          for(const id of listenOriginal(p,cmd.id,cmd.original))announce(id)
          break
        }
        case 'spectral':{
          assert(trusted,'请从本机频谱修音窗口处理')
          announce(installSound(p,cmd.request,cmd.media))
          break
        }
        case 'channels':{
          assert(trusted,'请从本地剪辑工作台提取音轨')
          for(const id of installChannels(p,cmd.request,cmd.media))announce(id)
          break
        }
        case 'cueSheet':commitSheet(lane(),cmd.rows);break
        case 'project':if(cmd.patch?.brief!=null&&cmd.patch.brief!==p.brief)delete p.board;assign(p,cmd.patch,'name brief');break
        case 'figure':{
          assert(trusted&&cmd.asset?.figure,'请使用图形编辑器')
          const a=structuredClone(cmd.asset as Asset)
          p.media.push(a)
          if(cmd.id){
            const {track:t,c}=get();editable(t,c)
            assert(mediaBy(p,c.asset)?.figure,'选中图形后才能更改样式')
            c.asset=a.id;c.name=a.name;announce(c.id)
          }else{
            const t=track('video','图形')
            const c=makeClip(a,cmd.start,s.fps,{len:cmd.len,scale:cmd.scale})
            t.clips.push(c)
            const at=s.tracks.findIndex(t=>t.type!=='text')
            s.tracks.splice(at<0?s.tracks.length:at,0,t)
            announce(c.id)
          }
          break
        }
        case 'compound':{
          assert(trusted,'仅允许桌面工作台创建复合片段')
          if(cmd.refresh)for(const id of refreshComposite(p,cmd.asset,cmd.parent,rescale))announce(id)
          else announce(insertComposite(p,cmd.seq,cmd.asset,cmd.start,cmd.layer,cmd.ids))
          break
        }
        case 'expand':{
          assert(trusted,'请在桌面工作台展开复合片段')
          for(const id of expandComposite(p,cmd.id))announce(id)
          break
        }
        case 'board':assert(trusted&&p.brief===cmd.brief&&p.revision===cmd.revision,'剧本或工程已有修改，请重新打开分镜表');p.board=structuredClone(cmd.rows);break
        case 'import':assert(trusted,'仅允许从桌面导入');p.media.push(...structuredClone(cmd.media));break
        case 'relink':{
          assert(trusted,'仅允许从桌面重连')
          const old=media(cmd.id),replacement=structuredClone(cmd.value) as Asset
          assert(old.kind===replacement.kind,'重新链接的媒体类型不符')
          const same=!!cmd.same&&old.size===replacement.size&&(!old.sample||old.sample===replacement.sample)
          if(!same)assert(!old.art&&!old.world&&!old.compound&&!old.figure&&!old.sequenceInfo&&!old.warp&&!old.portrait&&!old.deform&&!old.separated&&!old.restored&&!p.media.some(x=>usesPlate(x,old.id)||x.warp?.source===old.id||x.portrait?.source===old.id||x.deform?.source===old.id||x.separated?.source===old.id||x.restored?.source===old.id),'此素材关联图形、合成、分轨、修音、抠像、网格或变速。请链接相同内容的原片，或者导入新素材并替换所选片段。')
          if(!same)for(const s of p.sequences)for(const t of s.tracks)for(const c of t.clips)if(c.asset===old.id)delete c.steady
          const derived=same?{selects:old.selects,layer:old.layer,art:old.art,world:old.world,figure:old.figure,compound:old.compound,sequenceInfo:old.sequenceInfo,stem:old.stem,separated:old.separated,restored:old.restored,warp:old.warp,portrait:old.portrait,deform:old.deform}:{}
          p.media[p.media.indexOf(old)]={...replacement,id:old.id,name:same?old.name:replacement.name,...derived,reference:old.reference,notes:old.notes,starred:old.starred,tag:old.tag,offline:false,changed:false}
          break
        }
        case 'lut':{
          assert(trusted&&idOk(cmd.key),'请从工作台载入调色表')
          p.luts={...p.luts,[cmd.key]:cmd.data}
          break
        }
        case 'selects':{
          assert(trusted,'请从选剪台管理原片选段')
          media(cmd.id).selects=structuredClone(cmd.items)
          break
        }
        case 'tag':assign(media(cmd.id),cmd.patch,'starred notes tag reference');break
        case 'forget':{
          assert(trusted,'仅允许从桌面移除素材')
          assert(!p.media.some(a=>a.world&&!cmd.ids.includes(a.id)&&plateSources(a.world.world).some(key=>cmd.ids.includes(key))),'这份素材仍用于三维影像，请先移除相应三维合成')
          assert(!p.sequences.some(s=>s.tracks.some(t=>t.clips.some(c=>cmd.ids.includes(c.asset)))),'素材仍在时间线上使用，请先删除引用')
          assert(!p.media.some(a=>a.separated&&!cmd.ids.includes(a.id)&&cmd.ids.includes(a.separated.source)),'该原片还有分轨素材，请先移除相应的分轨')
          assert(!p.media.some(a=>a.restored&&!cmd.ids.includes(a.id)&&cmd.ids.includes(a.restored.source)),'该原片仍有修音副本，请先移除相应的声音素材')
          assert(!p.media.some(a=>a.deform&&!cmd.ids.includes(a.id)&&cmd.ids.includes(a.deform.source)),'原片仍有关联的网格动画，请先移除相应副本')
          assert(!p.media.some(a=>a.portrait&&!cmd.ids.includes(a.id)&&cmd.ids.includes(a.portrait.source)),'该原片仍有抠像副本，请先移除相应的抠像素材')
          assert(!p.media.some(a=>a.warp&&!cmd.ids.includes(a.id)&&cmd.ids.includes(a.warp.source)),'变速素材仍在使用这份原片，请先移除相应的变速素材')
          p.media=p.media.filter(a=>!cmd.ids.includes(a.id));break
        }
        case 'paper':{
          assert(trusted&&cmd.revision===p.revision&&cmd.sequence===s.id,'工程已更新，请重新载入转写')
          const seq=seqClone(s,(s.name.slice(0,160)+' · 文字剪辑'))
          spliceAll(seq,cmd.ranges)
          if(cmd.captions){
            assert(Array.isArray(cmd.captions)&&cmd.captions.length<=100000,'字幕超出单次处理范围')
            for(const t of seq.tracks)if(t.type==='text'&&!t.locked)t.clips=t.clips.filter(c=>!c.caption||c.locked)
            const t=track('text','校对字幕'),total=lengthOf(seq)
            t.clips=speechRows(seq,cmd.captions).filter(c=>c.start<total)
            for(const c of t.clips)c.len=Math.min(c.len,total-c.start)
            if(t.clips.length)seq.tracks.unshift(t)
          }
          p.sequences.push(seq);p.active=seq.id;announce(seq.id)
        }break
        case 'newSequence':case 'duplicateSequence':{
          const seq=cmd.op==='newSequence'?sequence(cmd.name||'新时间线',cmd.w??s.w,cmd.h??s.h,cmd.fps??s.fps):seqClone(s,cmd.name||s.name+' 副本')
          p.sequences.push(seq);p.active=seq.id;announce(seq.id);break
        }
        case 'addSequences':assert(trusted,'无权提交时间线');p.sequences.push(...structuredClone(cmd.sequences));if(cmd.activate!==false)p.active=cmd.sequences[0].id;break
        case 'activate':assert(p.sequences.some(x=>x.id===cmd.id),'找不到时间线');p.active=cmd.id;break
        case 'dropSequence':assert(trusted&&p.sequences.length>1,'请保留一条时间线');p.sequences=p.sequences.filter(x=>x.id!==cmd.id);if(cmd.id===p.active)p.active=p.sequences[0].id;break
        case 'sequence':{
          const old=s.fps;assign(s,cmd.patch,'name w h bg fps masterDb in out')
          if(old!==s.fps){
            s.fps=trueFPS(s.fps);const ratio=s.fps/old
            const files=new Map(p.media.map(a=>[a.id,a]))
            for(const t of s.tracks)for(const c of t.clips)convertClip(c,ratio,0,0,s.fps,files.get(c.asset!),rescale)
            for(const t of s.tracks)if(t.automation)t.automation=shiftAutomation(t.automation,0,ratio)
            for(const t of s.tracks)if(t.spatial)t.spatial=mapField(t.spatial,a=>shiftAutomation(a,0,ratio))
            s.marks.forEach(m=>{m.frame=Math.round(m.frame*ratio);if(m.review){m.review.shiftA=Math.round((m.review.shiftA||0)*ratio);m.review.shiftB=Math.round((m.review.shiftB||0)*ratio)}})
            if(s.in!=null)s.in=Math.round(s.in*ratio);if(s.out!=null)s.out=Math.max((s.in??-1)+1,Math.round(s.out*ratio))
          }
          break
        }
        case 'trackMatte':{
          const target=lane()
          editable(target)
          if(cmd.source){
            const src=lane(cmd.source)
            assert(target!==src&&target.type==='video'&&src.type!=='audio','请选择不同的画面或文字轨')
            if(cmd.hide&&!src.hidden){editable(src);src.hidden=true}
            target.matte={source:src.id,mode:cmd.mode||'alpha'}
          }else delete target.matte
          break
        }
        case 'accent':{
          checkAccent(cmd)
          const {track:t,c}=get();editable(t,c)
          const shot=createAccent(s,t,c,cmd,sliceClip)
          const edge=placeAccent(s,shot,cmd.kind);announce(shot.id);if(edge)announce(edge.id);break
        }
        case 'adjustment':{
          const layer=insertAdjustment(s,cmd.start,cmd.len,cmd.at,cmd.impactLane===true)
          if(cmd.patch)assign(layer,cmd.patch,props)
          announce(layer.id)
          break
        }
        case 'take':{
          const pg=s.tracks.find(t=>t.cam===0)
          const src=s.tracks.find(t=>t.cam===cmd.camera&&t.cam!>0)
          const f=cmd.frame
          if(!pg||!src||!validInt(f))throw Error('机位或节目轨不存在')
          editable(pg)
          const original=src.clips.find(c=>isCovering(c,f))
          if(!original)throw Error('该机位在当前位置没有画面')
          const current=pg.clips.find(c=>isCovering(c,f))
          let stop=Math.min(end(original),current?end(current):pg.clips.find(c=>c.start>f)?.start??end(original))
          if(cmd.to!=null&&validInt(cmd.to,f+1))stop=Math.min(cmd.to,end(original))
          if(cmd.replace&&current&&isCovering(original,current.start)){
            stop=Math.min(end(original),end(current))
          }
          const start=cmd.replace&&current&&isCovering(original,current.start)?current.start:f
          assert(!pg.clips.some(c=>c.locked&&c.start<stop&&end(c)>start),'有锁定的节目片段，未切换机位')
          cutInterval(s,start,stop,false,pg.id)
          const shot=sliceClip(original,start,stop,s.fps,uid())
          shot.hidden=false;shot.muted=true;shot.locked=false;delete shot.group
          if(start!==original.start)shot.fadeIn=0
          if(stop!==end(original))shot.fadeOut=0
          pg.clips.push(shot);sorted(pg.clips);announce(shot.id);break
        }
        case 'newTrack':{
          const t=track(cmd.type,cmd.name||({audio:'声音',video:'画面',text:'文字'} as any)[cmd.type])
          if(cmd.at!=null)s.tracks.splice(cmd.at,0,t)
          else if(t.type==='audio')s.tracks.push(t)
          else s.tracks.splice(t.type==='text'?0:s.tracks.filter(t=>t.type==='text').length,0,t)
          announce(t.id);break
        }
        case 'track':{
          const t=lane()
          if(t.locked&&(cmd.patch.locked!==false||!trusted))throw Error('请在桌面解锁轨道')
          if(!trusted&&cmd.patch.locked!==undefined)throw Error('轨道锁由桌面管理')
          assign(t,cmd.patch,'name muted hidden locked db mix automation dialogue rack spatial');break
        }
        case 'dropTrack':{const t=lane();editable(t);assert(!t.clips.some(c=>c.locked),'轨道中有锁定片段');assert(trusted||!t.clips.length,'外部无法移除非空轨道');s.tracks=s.tracks.filter(x=>x!==t);break}
        case 'moveTrack':{const t=lane();editable(t);s.tracks.splice(s.tracks.indexOf(t),1);s.tracks.splice(clamp(cmd.at,0,s.tracks.length),0,t);break}
        case 'card':announce(addCard(s,cmd));break
        case 'font':{
          assert(Object.keys(cmd).every(k=>['op','id','ids','font'].includes(k))&&!!cmd.id!==!!cmd.ids&&(!cmd.ids||Array.isArray(cmd.ids)&&cmd.ids.length),'换字体需要 font 和 id 或 ids')
          const font=resolveFont(cmd.font)
          each((_,c)=>{
            assert(c.type==='text'&&c.style,'换字体仅适用于文字和字幕')
            c.style={...c.style,font}
          })
          break
        }
        case 'captionStyle':{
          assert(Object.keys(cmd).every(k=>['op','id','ids','kind','font'].includes(k)),'字幕样式只接受 kind、font 和 id 或 ids')
          const font=cmd.font===undefined?undefined:resolveFont(cmd.font)
          each((_,c)=>{
            Object.assign(c,subtitlePatch(cmd.kind,c,s.fps))
            if(font)c.style={...c.style!,font}
          })
          break
        }
        case 'add':case 'text':{
          const a=cmd.op==='text'?undefined:media()
          const c=makeClip(a,cmd.start??lengthOf(s),s.fps,cmd.op==='text'?{text:cmd.text,caption:!!cmd.caption}:{})
          const t=cmd.track?lane():mainTrack(s,c.type);editable(t)
          if(t.type==='audio'&&a?.audio){c.type='audio';delete c.optics;delete c.bindings;delete c.rig;delete c.pins;delete c.shutter;delete c.roto;delete c.steady}
          if(cmd.patch)assign(c,cmd.patch,props)
          if(cmd.op==='text'&&cmd.font!==undefined)c.style={...c.style!,font:resolveFont(cmd.font)}
          if(cmd.speed!=null)c.speed=cmd.speed
          if(cmd.offset!=null)c.offset=cmd.offset
          if(cmd.len!=null)c.len=cmd.len
          else if(a&&a.kind!=='image')c.len=Math.max(1,Math.round((a.duration-c.offset)*s.fps/c.speed))
          if(cmd.mode==='overwrite')cutInterval(s,c.start,end(c),false,t.id)
          if(cmd.mode==='insert')makeRoom(s,c.start,c.len)
          if(cmd.pairWithLast){
            assert(trusted&&index>0&&ops[index-1].op==='add'&&last,'音画配对需要相邻的素材编辑。')
            const q=get(last)
            editable(q.track,q.c)
            assert(q.c.type==='video'&&c.type==='audio'&&q.c.asset===c.asset&&q.c.start===c.start&&q.c.len===c.len,'请核对音画位置')
            c.group=q.c.group=uid()
          }
          t.clips.push(c);announce(c.id);break
        }
        case 'set':each((_,c)=>{assign(c,cmd.patch,props);if(cmd.patch.keys===undefined&&c.keys.length){
          for(const k of keyProps)if(k in cmd.patch)for(const key of c.keys){key[k]=cmd.patch[k];if(key.arcs)delete key.arcs[k]}
        }});break
        case 'lock':assert(trusted,'锁定状态由桌面管理');each((_,c)=>c.locked=!!cmd.value,true);break
        case 'group':{const id=cmd.unlink?undefined:uid();each((_,c)=>c.group=id);break}
        case 'move':each((t,c)=>{
          if(cmd.track&&cmd.track!==t.id){const dst=lane();editable(dst);assert(dst.type===t.type,'请移动到同类轨道');t.clips=t.clips.filter(x=>x!==c);dst.clips.push(c)}
          c.start=cmd.start??c.start+cmd.delta
        });break
        case 'trim':{
          const {track:t,c}=get();editable(t,c)
          const start=cmd.start??c.start, e=cmd.end??end(c)
          const a=mediaBy(p,c.asset)
          if(a&&a.kind!=='image')assert(frameAt(c,start,s.fps)>=-1e-6,'没有更多的片头素材')
          const x=sliceClip(c,start,e,s.fps)
          if(c.adjustment&&c.optics?.length&&start===c.start&&x.len!==c.len&&
              (cmd.stretchImpact===true||t.name==='特效')&&c.optics.every(v=>!v.at)){
            x.optics=scaleOptics(c.optics,(x.len-1)/Math.max(1,c.len-1),x.len)
            for(const lens of x.optics)if(['shockwave','arcBolt','blade'].includes(lens.kind)&&!lens.keys?.[4]?.length)
              lens.v[4]=clamp(lens.v[4]*x.len/c.len,.05,30)
          }
          if(!a||a.kind==='image')x.offset=0
          if(cmd.offset!=null)x.offset=cmd.offset
          Object.assign(c,x);break
        }
        case 'roll':{
          const {track:t,c:l}=get(),{track:t2,c:r}=get(cmd.right)
          editable(t,l);editable(t2,r)
          assert(t===t2&&end(l)===r.start&&l!==r,'滚动修剪需要同一轨道上的相邻片段')
          const cut=cmd.frame,asset=mediaBy(p,r.asset)
          assert(validInt(cut)&&cut>l.start&&cut<end(r),'滚动需要在两段素材范围内')
          if(asset&&asset.kind!=='image')assert(frameAt(r,cut,s.fps)>=-1e-6,'右侧素材没有更多片头')
          const right=sliceClip(r,cut,end(r),s.fps)
          if(!asset||asset.kind==='image')right.offset=0
          Object.assign(l,sliceClip(l,l.start,cut,s.fps));Object.assign(r,right);break
        }
        case 'freeze':{
          const {track:t,c}=get();editable(t,c)
          const len=cmd.len??Math.round(2*s.fps),at=cmd.frame
          assert(c.type==='video'&&media(c.asset).kind==='video'&&!c.freeze&&isCovering(c,at)&&validInt(len,1,Math.round(s.fps*600)),'定格需要播放头停在可编辑的视频片段内')
          const hold=frozen(c,at,len,s)
          makeRoom(s,at,len,true)
          t.clips.push(hold);announce(hold.id);break
        }
        case 'unjoin':case 'transition':{
          const {track:t,c:l}=get(),{track:t2,c:r}=get(cmd.right)
          editable(t,l);editable(t2,r)
          assert(t===t2&&l!==r&&t.type!=='text'&&!l.adjustment&&!r.adjustment,'请选同一轨道的两个相邻素材')
          const old=seam(l,r)
          const assignStyle=()=>{
             assert(Object.hasOwn(transitionNames,cmd.style),'请选择有效的转场')
             r.inFx=cmd.style
             if(isPattern(cmd.style)&&cmd.wipe){assert(validWipe(cmd.wipe),'转场参数无效');r.wipeIn=structuredClone(cmd.wipe)}
             else delete r.wipeIn
          }
          if(cmd.op==='unjoin'||old){
            if(old&&cmd.op==='transition'&&cmd.frames===seamLen(old)&&!!cmd.overlap===!!old.shift&&!cmd.preserveAudio){
              assignStyle();r.fadeIn=cmd.frames;break
            }
            detach(t,l,r,s.fps,sliceClip)
            if(mediaBy(p,r.asset)?.kind==='image')r.offset=0
            if(cmd.op==='unjoin')break
          }
          assert(end(l)===r.start,'请把两个片段首尾对齐或选取已有的转场')
          const frames=cmd.frames
          assert(validInt(frames,1,Math.min(l.len-1,r.len-1))&&Object.hasOwn(transitionNames,cmd.style),'请缩短转场时长或选择有效转场')
          const {left,right,possible}=handles(p,s,l,r,frames)
          const info=attach(l,r,cmd.overlap?0:left,cmd.overlap?0:right,cmd.overlap?frames:0)
          if(cmd.preserveAudio){
            assert(!cmd.overlap,'保留原声时仅允许用原片余量过渡')
            for(const c of [l,r]){
              const a=mediaBy(p,c.asset)
              if(!a?.audio||t.muted||c.muted||c.freeze)continue
              const x=structuredClone(c)
              x.type='audio';delete x.optics;delete x.bindings;delete x.pins;delete x.rig;delete x.shutter;delete x.roto;delete x.steady;x.id=uid();x.group=undefined;x.audioIn=c.audioIn??c.fadeIn;x.audioOut=c.audioOut??c.fadeOut
              let dst=s.tracks.find(z=>z.type==='audio'&&z.name==='原声 · '+t.name.slice(0,165)&&z.db===t.db&&JSON.stringify(z.mix)===JSON.stringify(t.mix)&&JSON.stringify(z.rack)===JSON.stringify(t.rack)&&JSON.stringify(z.spatial)===JSON.stringify(t.spatial)&&!z.locked&&!z.muted)
              if(!dst){dst=track('audio','原声 · '+t.name.slice(0,165));dst.db=t.db;dst.mix=structuredClone(t.mix);dst.rack=structuredClone(t.rack);dst.spatial=structuredClone(t.spatial);s.tracks.push(dst)}
              dst.clips.push(x);c.muted=true
            }
          }
          if(cmd.overlap){
            assert(!t.clips.some(x=>x.start>=r.start&&x.locked),'此轨道后方包含锁定片段')
            const at=r.start
            for(const x of t.clips)if(x.start>=at)x.start-=frames
          }else{
            assert(possible,'原片余量不足，缩短时长或改用重叠方式')
            const a=mediaBy(p,r.asset)
            const head=sliceClip(r,r.start-right,end(r),s.fps)
            if(!a||a.kind==='image')head.offset=0
            Object.assign(l,sliceClip(l,l.start,end(l)+left,s.fps));Object.assign(r,head)
          }
          l.joinTo=info.key;r.seam=info
          l.fadeOut=0;l.outFx='none';delete l.wipeOut;r.fadeIn=frames;assignStyle()
          l.audioOut=frames;r.audioIn=frames;break
        }
        case 'slip':each((t,c)=>{c.offset=cmd.offset??c.offset+cmd.seconds});break
        case 'keepAudio':{
          assert(trusted,'保护原声请通过剪辑助手执行')
          const by=new Map<Track,Track>()
          each((t,c)=>{
            if(t.type!=='video'||t.muted||c.muted||c.freeze||!mediaBy(p,c.asset)?.audio)return
            let dst=by.get(t)
            if(!dst){
              dst={...track('audio','保留原声 · '+t.name.slice(0,170)),spatial:structuredClone(t.spatial),automation:structuredClone(t.automation),dialogue:structuredClone(t.dialogue),db:t.db,mix:structuredClone(t.mix),rack:structuredClone(t.rack)}
              by.set(t,dst);s.tracks.push(dst)
            }
            const x=structuredClone(c);x.type='audio';delete x.optics;delete x.bindings;delete x.pins;delete x.rig;delete x.shutter;delete x.roto;delete x.steady;x.id=uid();x.group=undefined
            dst.clips.push(x);c.muted=true
          })
          break
        }
        case 'deform':each((t,c)=>{
          const out=media(),old=mediaBy(p,c.asset)
          assert(trusted&&c.type==='video'&&old&&cmd.before===c.asset&&Number.isFinite(cmd.offset)&&cmd.offset>=0,'变形前的素材已发生变化')
          const was=c.freeze?undefined:old.deform
          const reset=cmd.reset===true
          assert(reset?was?.source===out.id:out.deform?.source===(was?.source||old.id),'需保留变形前的素材关联')
          const current=reset?undefined:out.deform
          const held=was?.held
          const adjust=(was?.first||0)-(current?.first||0)
          if(c.steady){
             const path=c.steady.path
             const first=path.first+adjust
             c.steady={...c.steady,path:{...path,first:Math.abs(first)<1e-8?0:first,hash:out.sample||out.hash}}
          }
          if(c.effects?.some(e=>e.regions?.source))c.effects=c.effects.map(e=>{
             const r=e.regions
             if(!r?.source||![old.hash,old.sample].includes(r.source.hash))return e
             return {...e,regions:{...r,source:{...r.source,hash:out.hash,first:r.source.first+adjust}}}
          })
          if(reset&&held!=null){c.freeze=true;c.muted=true}
          else delete c.freeze
          c.asset=out.id;c.offset=cmd.offset
          announce(c.id)
        });break
        case 'portrait':each((t,c)=>{
          const out=media(),old=mediaBy(p,c.asset)
          assert(trusted&&c.type==='video'&&old&&cmd.before===c.asset&&out.kind===old.kind&&Number.isFinite(cmd.offset)&&cmd.offset>=0,'抠像前的素材已发生变化')
          assert(out.portrait?.source===(old.portrait?.source||old.id)||old.portrait?.source===out.id,'需保留抠像前的素材关联')
          // A matte changes coverage but neither the camera framing nor its motion.
          // Rebase source-time coordinates, including samples before a trimmed start.
          if(c.steady){
             const path=c.steady.path
             const first=path.first+(old.portrait?.first||0)-(out.portrait?.first||0)
             c.steady={...c.steady,path:{...path,first:Math.abs(first)<1e-8?0:first,hash:out.sample||out.hash}}
          }
          if(c.effects?.some(e=>e.regions?.source))c.effects=c.effects.map(e=>{
             const r=e.regions
             if(!r?.source||![old.hash,old.sample].includes(r.source.hash))return e
             return {...e,regions:{...r,source:{...r.source,hash:out.hash,first:r.source.first+(old.portrait?.first||0)-(out.portrait?.first||0)}}}
          })
          c.asset=out.id;c.offset=cmd.offset
          announce(c.id)
        });break
        case 'retime':each((t,c)=>{
          assert(trusted&&cmd.before===c.asset&&!c.freeze&&validInt(cmd.len,1),'时间线发生变化，请重新选择原片')
          const prev=end(c),a=media()
          assert(a.kind!=='image'&&cmd.offset>=0,'变速素材无效')
          rescale(c,cmd.len/c.len);delete c.steady;c.asset=a.id;c.offset=cmd.offset
          if(cmd.takeRate===true)c.speed=1
          const delta=end(c)-prev
          if(cmd.ripple&&delta)for(const x of t.clips)if(x.start>=prev){editable(t,x);x.start+=delta}
          announce(c.id)
        });break
        case 'speed':each((t,c)=>{
          assert(finite(cmd.value,.1,8),'速度范围为 0.1 至 8 倍')
          const a=mediaBy(p,c.asset),prev=end(c)
          rescale(c,c.speed/cmd.value);c.speed=cmd.value
          if(a&&a.kind!=='image'&&!c.freeze){c.len=Math.min(c.len,Math.max(1,Math.round((a.duration-c.offset)*s.fps/c.speed)));clean(c)}
          if(cmd.ripple)for(const x of t.clips)if(x.start>=prev&&!x.locked)x.start+=end(c)-prev
        });break
        case 'sceneCuts':{
          assert(trusted,'按镜头分割请使用本机场景检测。')
          const {track:t,c}=get(),f=cmd.frames as number[]
          editable(t,c)
          assert(c.type==='video'&&!c.adjustment&&!c.freeze&&mediaBy(p,c.asset)?.kind==='video','请选中动态视频。')
          assert(Array.isArray(f)&&f.length&&f.length<=4999&&f.every((v,i)=>Number.isSafeInteger(v)&&v>(i?f[i-1]:c.start)&&v<end(c)),'镜头边界有误。')
          assert(f[0]>=c.start+Math.max(c.fadeIn,c.muted?0:c.audioIn||0)&&f.at(-1)!<=end(c)-Math.max(c.fadeOut,c.muted?0:c.audioOut||0),'切点进入已有转场或淡入淡出范围，请调整首尾切点或只做标记。')
          const edges=[c.start,...f,end(c)]
          if(f.length>4)assert(JSON.stringify(c).length*edges.length<48*1024**2,'片段带有较多特效或跟踪数据，请先添加镜头标记，分批拆分。')
          const at=t.clips.indexOf(c)
          const parts=[]
          for(let i=0;i<edges.length-1;i++){
             const q=sliceClip(c,edges[i],edges[i+1],s.fps,i?uid():c.id)
             if(i){delete q.seam;delete q.wipeIn;delete q.audioIn;q.fadeIn=0;q.inFx='none'}
             if(i<edges.length-2){delete q.joinTo;delete q.wipeOut;delete q.audioOut;q.fadeOut=0;q.outFx='none'}
             if(i)announce(q.id)
             parts.push(q)
          }
          t.clips.splice(at,1,...parts)
          break
        }
        case 'split':each((t,c)=>{
          assert(cmd.frame>c.start&&cmd.frame<end(c),'切点需要在片段内部')
          const right=sliceClip(c,cmd.frame,end(c),s.fps,uid());right.fadeIn=0;delete right.audioIn
          Object.assign(c,sliceClip(c,c.start,cmd.frame,s.fps),{fadeOut:0,audioOut:undefined})
          t.clips.push(right);announce(right.id)
        });break
        case 'replace':each((t,c)=>{
          const a=media();if(c.asset!==a.id)delete c.steady;delete c.adjustment;c.asset=a.id;c.name=a.name;c.offset=cmd.offset??0
          if(cmd.full&&a.kind!=='image'){c.len=Math.max(1,Math.round((a.duration-c.offset)*s.fps/c.speed));clean(c)}
        });break
        case 'delete':{
          const selected=new Set<Clip>()
          each((t,c)=>selected.add(c))
          for(const t of s.tracks)t.clips=t.clips.filter(c=>!selected.has(c))
          break
        }
        case 'range':cutInterval(s,cmd.start,cmd.end,cmd.ripple,cmd.track);break
        case 'paste':{
          assert(trusted,'粘贴只能由本机操作')
          for(const id of paste(p,cmd.payload,cmd.at,rescale))announce(id)
          break
        }
        case 'copy':{
          const groups=new Map<string,string>()
          each((t,c)=>{const x=structuredClone(c);x.id=uid()
            if(c.group){if(!groups.has(c.group))groups.set(c.group,uid());x.group=groups.get(c.group)}
            x.start=cmd.start??c.start+(cmd.delta??c.len);t.clips.push(x);announce(x.id)
          });break
        }
        case 'audioCut':each((t,c)=>{
          const a=media(c.asset)
          assert(t.type==='video'&&!t.muted&&a.audio&&!c.muted&&!c.freeze,'请选择包含未静音原声的视频镜头')
          const lead=cmd.style==='J',n=cmd.frames
          assert((lead||cmd.style==='L')&&validInt(n,1,Math.round(s.fps*120)),'请指定 J 或 L 剪辑和错开帧数')
          const max=lead?Math.min(c.start,Math.floor(c.offset*s.fps/c.speed+.000001)):Math.floor((a.duration-c.offset)*s.fps/c.speed+.000001)-c.len
          assert(max>=n,'原片'+(lead?'前方':'后方')+'仅有 '+Math.max(0,max)+' 帧可用，请先缩短镜头或减小错开帧数')
          const x=sliceClip(c,lead?c.start-n:c.start,lead?end(c):end(c)+n,s.fps,uid())
          x.type='audio';delete x.optics;delete x.bindings;delete x.pins;delete x.rig;delete x.shutter;delete x.roto;delete x.steady;x.group=undefined;x.audioIn=lead?Math.min(n,Math.ceil(s.fps*.04)):c.audioIn??c.fadeIn
          x.audioOut=lead?c.audioOut??c.fadeOut:Math.min(n,Math.ceil(s.fps*.06))
          x.name=(lead?'J 剪 · ':'L 剪 · ')+c.name.slice(0,375);c.muted=true
          let dst=s.tracks.find(t2=>t2.type==='audio'&&t2.name==='交叠原声'&&!t2.locked&&!t2.muted&&t2.db===t.db&&JSON.stringify(t2.mix)===JSON.stringify(t.mix)&&JSON.stringify(t2.rack)===JSON.stringify(t.rack)&&JSON.stringify(t2.spatial)===JSON.stringify(t.spatial))
          if(!dst){dst=track('audio','交叠原声');dst.db=t.db;dst.mix=structuredClone(t.mix);dst.rack=structuredClone(t.rack);dst.spatial=structuredClone(t.spatial);s.tracks.push(dst)}
          dst.clips.push(x);announce(x.id)
        });break
        case 'extract':each((t,c)=>{
          const a=media(c.asset);assert(t.type==='video'&&a.audio,'素材没有可分离的音频')
          const x=structuredClone(c);x.type='audio';delete x.optics;delete x.bindings;delete x.pins;delete x.rig;delete x.shutter;delete x.roto;delete x.steady;x.id=uid();x.group=undefined;x.muted=false;c.muted=true
          const dst=mainTrack(s,'audio');dst.clips.push(x);announce(x.id)
        });break
        case 'key':each((t,c)=>{
          const f=cmd.frame-c.start;assert(isCovering(c,cmd.frame),'先把播放头放入所选片段')
          if(cmd.remove)c.keys=c.keys.filter(k=>k.f!==f)
          else{
            const change:Partial<Key>={}
            assign(change,cmd.patch||{},keyProps.join(' ')+' ease')
            assert(keyOK({...atKey(c,f),...change}),'关键帧数值超出范围')
            c.keys=insertKey(c,f,change)
          }
        });break
        case 'marker':{
          const m:Mark={id:uid(),frame:cmd.frame,text:cmd.text||'标记',kind:cmd.kind||'note',region:cmd.region,source:cmd.source,review:cmd.review}
          s.marks.push(m);announce(m.id);break
        }
        case 'mark':{
          const m=s.marks.find(m=>m.id===cmd.id);if(!m)throw Error('标记不存在')
          assign(m,cmd.patch,'frame text kind resolved region review');break
        }
        case 'unmark':s.marks=s.marks.filter(m=>m.id!==cmd.id);break
        default:throw Error('未知编辑命令 '+cmd.op)
      }
      observer?.after(p,cmd,last,index)
    }catch(e){throw Error(`第 ${index+1} 步 · ${(e as Error).message}`)}
  }
  for(const [i,s] of p.sequences.entries()){if(s===p0.sequences[i])continue;for(const t of s.tracks)sorted(t.clips);s.marks.sort((a,b)=>a.frame-b.frame)}
  markChanges(p0,p)
  p.modified=now();p.label=(title||'编辑').slice(0,120);p.by=actor;p.revision++
  return {p:validate(p),ids}
}
