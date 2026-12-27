import {type Clip,type Project,type Sequence,type Asset,type Kind,active,assert,uid,project,seqClone,lengthOf,clamp,usableName} from './model'
import {type Figure,validFigure} from './figure'
import {type Program,validStage} from './stage'
import {remapText} from './typography'
import {validate} from './edit'
import {type ColorCube} from './looks'
import {mixOf,mixerNames} from './sound'

export type RecipeSlot={
  id:string;name:string;kind:Kind;audio:boolean;w:number;h:number;duration:number
  role?:string;window?:[number,number];figure?:Figure;art?:Program
}
export type Recipe={
 format:'zhenxu.template';version:1;title:string;description:string;seq:Sequence;items:RecipeSlot[];luts?:Record<string,ColorCube>
}
export type RecipeOptions={title:string;description?:string;group?:boolean;captions?:'keep'|'drop'|'empty';titles?:boolean;keepNames?:boolean;lut?:boolean;labels?:string[]}
export type ShelfEntry={id:string;title:string;description:string;updated:number;len:number;w:number;h:number;fps:number;visuals:number;sounds:number;texts:number;layers:number;builtin?:boolean;ink?:string[]}
export type PickMedia={asset:string;pan?:number;at?:number;align?:'center'|'head'|'tail'|'stretch'|'custom';fit?:'cover'|'contain'|'stretch';mute?:boolean}
export type Choices={picks:Record<string,PickMedia>;text:Record<string,string>;colors:Record<string,string>;name?:string}
export const embedded=(v:RecipeSlot)=>!!(v.art||v.figure)
export const userSlots=(d:Recipe)=>d.items.filter(v=>!embedded(v))
const names=['画面','声音','图形','动效']
export const wordSlots=(d:Recipe)=>d.seq.tracks.flatMap(t=>t.type==='text'?t.clips:[]).sort((a,b)=>a.start-b.start||b.style!.size-a.style!.size)
const number=(i:number)=>String(i).padStart(2,'0')
export const newChoices=(d:Recipe):Choices=>({picks:{},colors:{},text:{},name:d.title})
const color=/^#[0-9a-fA-F]{6}$/
const labels=(s:string,n:number)=>typeof s==='string'&&s.length<=n
const idOk=(s:string)=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,70}$/.test(s)&&!['constructor','__proto__','prototype'].includes(s)
const assetFor=(it:RecipeSlot):Asset=>({
 id:it.id,name:it.name,path:'',hash:'f'.repeat(24),kind:it.kind,w:it.w,h:it.h,duration:it.duration,fps:0,
 audio:it.audio||it.kind==='audio',codec:'',acodec:'',rate:48000,size:0,stamp:0
})
function palette(d:Recipe,changes?:Record<string,string>){
 const result=new Map<string,number>()
 const pass=(o:any,key:string,score:number)=>{
   if(!o||!color.test(o[key]))return
   const value=o[key].toLowerCase()
   if(changes&&Object.hasOwn(changes,value)&&color.test(changes[value]))o[key]=changes[value]
   result.set(value,(result.get(value)||0)+score)
 }
 for(const c of wordSlots(d)){
   pass(c.style,'fill',4);if(c.style?.stroke)pass(c.style,'outline',1)
   if(c.style?.box)pass(c.style,'bg',2)
   pass(c.style,'accent',2)
   for(const m of c.marks||[])pass(m,'fill',2)
 }
 for(const it of d.items)if(it.figure){
    if(it.figure.opacity){pass(it.figure,'fill',3);if(it.figure.gradient)pass(it.figure,'end',2)}
    if(it.figure.width)pass(it.figure,'stroke',2)
 }else if(it.art){
    for(const layer of it.art.layers){
      for(let j=0;j<layer.colors.length;j++)pass(layer.colors,String(j),1)
      if(layer.type==='shape'&&layer.weight)pass(layer,'stroke',1)
    }
 }
 pass(d.seq,'bg',1)
 return [...result.keys()].sort((a,b)=>result.get(b)!-result.get(a)!)
}
export const inks=(d:Recipe)=>palette(d)
export function describeRecipe(d:Recipe,id:string,updated=0,builtin=false):ShelfEntry{
 const {w,h,fps}=d.seq,slots=userSlots(d)
 return {id,title:d.title,description:d.description,updated,len:lengthOf(d.seq),w,h,fps,builtin,visuals:slots.filter(v=>v.kind!=='audio').length,sounds:slots.filter(v=>v.kind==='audio').length,texts:wordSlots(d).length,layers:d.seq.tracks.filter(t=>t.clips.length).length,ink:inks(d).slice(0,5)}
}
export function checkRecipe(d:Recipe){
 assert(d?.format==='zhenxu.template'&&d.version===1&&labels(d.title,90)&&d.title.trim()&&labels(d.description,360),'请选择帧序时间线模板文件')
 assert(Array.isArray(d.items)&&d.items.length<=3000&&d.seq?.tracks&&d.seq.marks?.length===0,'模板没有可用的时间线')
 const p=project('模板校验')
 p.active=d.seq.id;p.sequences=[d.seq];p.luts=d.luts
 p.media=d.items.map(it=>{
   assert(it&&idOk(it.id)&&labels(it.name,100)&&it.name.trim()&&typeof it.audio==='boolean'&&(!it.role||labels(it.role,40)),'模板素材位置定义无效')
   if(it.window)assert(Array.isArray(it.window)&&it.window.length===2&&it.window.every(v=>Number.isFinite(v)&&v>=.05&&v<=1),'模板画框超出范围')
   assert(Number.isFinite(it.duration)&&it.duration>0&&it.duration<=864000,'请检查占位时长')
   assert(!(it.art&&it.figure)&&(!it.art||it.kind==='video'&&validStage(it.art)&&it.art.w===it.w&&it.art.h===it.h&&Math.abs(it.art.frames/it.art.fps-it.duration)<.001)&&(!it.figure||it.kind==='image'&&validFigure(it.figure)),'请检查模板中嵌入的矢量图形或动画')
   return assetFor(it)
 })
 validate(p)
 assert(lengthOf(d.seq)>0&&lengthOf(d.seq)/d.seq.fps<=864000,'模板时长无效')
 const used=new Set<string>()
 for(const t of d.seq.tracks)for(const c of t.clips){
    if(c.asset)used.add(c.asset)
    assert(!c.steady&&!c.effects?.some(e=>e.regions?.source||e.regions?.areas.some(q=>q.method))&&!c.bindings?.some(b=>b.control.program?.signal),'模板不能包含原片分析轨迹或采样')
 }
 assert(d.items.every(it=>used.has(it.id)),'模板中含有无引用的占位')
 return d
}
/** Only timing, design and mixing data are transferable. Media and analysis caches stay in the project. */
export function captureRecipe(p:Project,options:RecipeOptions,s=active(p)){
 const title=options.title.trim(),seq=seqClone(s,title)
 assert(title&&title.length<=90&&lengthOf(seq),'请先在时间线上添加片段并输入模板名称')
 seq.marks=[];delete seq.in;delete seq.out
 const d:Recipe={format:'zhenxu.template',version:1,title,description:(options.description||'').trim(),seq,items:[]}
 const m=new Map(p.media.map(a=>[a.id,a])),refs=new Map<string,{item:RecipeSlot;clips:Clip[]}>(),notes=new Set<string>()
 const counts=[0,0,0,0],luts=new Map<string,string>()
 let titleNo=0,captionNo=0
 for(const t of seq.tracks){
    t.locked=false
    if(t.dialogue?.length)notes.add('已去除旧对白活动区间，重新分析后可按新的人声压低配乐。')
    delete t.dialogue
    if(options.captions==='drop')t.clips=t.clips.filter(c=>!c.caption)
    if(!options.keepNames)t.name=t.type==='video'?'画面 '+number(seq.tracks.filter(v=>v.type==='video').indexOf(t)+1):t.type==='text'?'文字 '+number(seq.tracks.filter(v=>v.type==='text').indexOf(t)+1):mixerNames[mixOf(t).role]+' '+number(seq.tracks.filter(v=>v.type==='audio').indexOf(t)+1)
    for(const c of t.clips){
       delete c.locked;delete c.note;delete c.repair
       if(c.steady){delete c.steady;notes.add('已去除旧的防抖数据。')}
       if(c.effects?.some(e=>e.regions?.source||e.regions?.areas.some(q=>q.method))){
          c.effects=c.effects.filter(e=>!e.regions?.source&&!e.regions?.areas.some(q=>q.method))
          notes.add('跟踪特效依赖原画，已排除。新素材须重新打码。')
       }
       for(const b of c.bindings||[])if(b.control.program?.signal){
          delete b.control.program.signal;notes.add('声音驱动保留公式，使用时请重新取样。')
       }
       if(c.pins||c.roto||c.mask.path)notes.add('蒙版和透视点按原位置保留，请检查新画面。')
       if(c.grade?.lut){
          const src=c.grade.lut
          if(options.lut&&p.luts?.[src]){
             if(!luts.has(src)){
                const k='cube'+number(luts.size+1)
                luts.set(src,k);d.luts??={};d.luts[k]={...p.luts[src],name:'调色表 '+(luts.size)}
             }
             c.grade.lut=luts.get(src)
          }else{delete c.grade.lut;notes.add('未嵌入自定义 LUT，其他调色参数保留。')}
       }
       if(c.type==='text'){
          c.name=c.caption?'字幕 '+number(++captionNo):'标题 '+number(++titleNo)
          if(c.caption?options.captions==='empty':options.titles===false){
             Object.assign(c,remapText(c,c.name));delete c.cues
          }
       }else if(c.adjustment)c.name='调整层'
    }
 }
 const pairs=seq.tracks.flatMap(t=>t.clips.filter(c=>!!c.asset).map(c=>({c,t})))
 pairs.sort((a,b)=>a.c.start-b.c.start||Number(a.c.type==='audio')-Number(b.c.type==='audio'))
 for(const {c,t} of pairs){
   const asset=m.get(c.asset!)!
   assert(asset,'原片引用不完整')
   const key=options.group||asset.figure||asset.art?asset.id:[asset.id,c.start,c.len,c.offset,c.speed,c.freeze?'s':'n'].join(':')
   let ref=refs.get(key)
   if(!ref){
      const i=asset.figure?2:asset.art?3:t.type==='audio'?1:0
      const name=names[i]+' '+number(++counts[i])
      const item:RecipeSlot={id:'media'+(d.items.length+1),name,kind:t.type==='audio'?'audio':asset.kind,w:asset.w,h:asset.h,duration:0,audio:t.type==='audio',role:t.type==='audio'?mixerNames[mixOf(t).role]:undefined}
      if(asset.figure)item.figure=structuredClone(asset.figure)
      if(asset.art){item.art=structuredClone(asset.art);if(!options.keepNames){item.art.name=name;item.art.layers.forEach((l,j)=>l.name='图层 '+number(j+1))}}
      if(asset.compound||asset.warp||asset.portrait||asset.layer||asset.stem||asset.separated||asset.restored)notes.add('复合、抠像、设计稿、声音分轨、修音和已渲染的变速素材转为可替换位置。')
      ref={item,clips:[]};refs.set(key,ref);d.items.push(item)
   }
   if(t.type==='audio')ref.item.audio=true
   if(t.type==='video')ref.item.kind=asset.kind
   c.asset=ref.item.id;c.name=ref.item.name;ref.clips.push(c)
 }
 let n=0
 for(const {item,clips} of refs.values()){
   if(!embedded(item)){
     const label=options.labels?.[n++]?.trim()
     if(label)item.name=label
     let first=Infinity
     for(const c of clips)first=Math.min(first,c.offset)
     for(const c of clips){c.offset-=first;c.name=item.name}
   }
   for(const c of clips)item.duration=Math.max(item.duration,c.offset+Math.max(1,c.freeze?1:c.len)*c.speed/seq.fps)
   if(item.art)item.duration=item.art.frames/item.art.fps
   item.duration=Math.min(864000,item.duration)
 }
 return {d:checkRecipe(d),notes:[...notes]}
}
export function allowedSlot(v:RecipeSlot,a?:Asset){
 return !!a&&!a.offline&&!a.changed&&(v.kind==='audio'||a.kind!=='audio')&&(!v.audio||a.audio)
}
export function timing(d:Recipe,v:RecipeSlot,a:Asset,x:PickMedia){
 assert(allowedSlot(v,a),'「'+v.name+'」需要'+(v.kind==='audio'?'带声音的素材':v.audio?'带声音的视频':'视频或图片'))
 if(a.kind==='image')return {at:0,speed:1}
 const at=x.align==='custom'?x.at||0:0
 assert(Number.isFinite(at)&&at>=0&&at<a.duration,'「'+v.name+'」入点超出原片')
 const speed=x.align==='stretch'?a.duration/v.duration:Math.min(1,(a.duration-at)/v.duration)
 const extra=Math.max(0,a.duration-v.duration*speed)
 return {speed,at:x.align==='center'?extra*.5:x.align==='tail'?extra:at}
}
export function autoPick(d:Recipe,pool:Asset[],prior:Choices=newChoices(d),opts:{ordered?:boolean;repeat?:boolean;lock?:boolean;start?:number}={}){
 const used=new Map<string,number>(),slots=userSlots(d),next:Choices={...prior,picks:opts.lock?{...prior.picks}:{}}
 if(opts.lock)for(const v of Object.values(prior.picks))if(v.asset)used.set(v.asset,(used.get(v.asset)||0)+1)
 const inputs=pool.filter(a=>!a.offline&&!a.changed)
 const candidates=opts.start?inputs.slice(opts.start).concat(inputs.slice(0,opts.start)):inputs
 const assigned=slots.slice()
 if(!opts.ordered)assigned.sort((a,b)=>Number(b.audio&&b.kind!=='audio')-Number(a.audio&&a.kind!=='audio')||Number(b.audio)-Number(a.audio)||b.duration-a.duration)
 for(const v of assigned){
    if(next.picks[v.id]?.asset)continue
    let best=Infinity,winner:Asset|undefined
    for(let i=0;i<candidates.length;i++){
       const a=candidates[i]
       if(!allowedSlot(v,a))continue
       const count=used.get(a.id)||0
       if(count&&!opts.repeat)continue
       const ratio=a.kind==='image'?1:a.duration/v.duration
       if(ratio<.1)continue
       const role=v.role==='配乐'?/(bgm|音乐|配乐|伴奏)/i:v.role==='人声'?/(旁白|对白|配音|录音|解说)/:/^$/
       const tags=[a.name,a.tag,a.notes].join(' ')
       const value=count*100+(opts.ordered?i/Math.max(1,candidates.length):
         Number(a.kind!==v.kind)*(v.kind==='audio'?5:1.25)
         +Math.abs(Math.log(Math.max(.0001,v.kind==='audio'?1:a.w/a.h/(v.w/v.h))))*1.8
         +(ratio<.9999?2+Math.abs(Math.log(ratio))*1.8:Math.min(1,Math.log(ratio))*.18)
         -(v.kind==='audio'&&role.test(tags)?3:0)-(a.starred?.45:0)
         -(!/^(画面|声音) \d+$/.test(v.name)&&tags.includes(v.name)?2:0))
       if(value<best){best=value;winner=a}
    }
    if(winner){
       const rep=used.get(winner.id)||0
       const align=rep%3===1?'center':rep%3===2?'tail':'head'
       next.picks[v.id]={asset:winner.id,align};used.set(winner.id,rep+1)
    }
 }
 return next
}
export function statusRecipe(d:Recipe,x:Choices,media:Asset[]){
 const errors:string[]=[],notes:string[]=[],targets=new Map(media.map(a=>[a.id,a]))
 const clips=new Map<string,Clip[]>()
 for(const t of d.seq.tracks)for(const c of t.clips)if(c.asset){
    const found=clips.get(c.asset)||[];found.push(c);clips.set(c.asset,found)
 }
 for(const v of userSlots(d)){
   const request=x.picks[v.id],a=targets.get(request?.asset)
   if(!request||!allowedSlot(v,a)){errors.push('请为「'+v.name+'」选择'+(v.kind==='audio'?'带声音的素材':v.audio?'带声音的视频':'视频或图片'));continue}
   try{
     const {speed}=timing(d,v,a!,request)
     if(a!.kind!=='image'&&clips.get(v.id)?.some(c=>!c.freeze&&(c.speed*speed<.1-1e-8||c.speed*speed>8+1e-8)))throw Error('「'+v.name+'」需要超出 0.1–8 倍的速度，请调整入点或换用其他素材')
     if(Math.abs(speed-1)>.001)notes.push(v.name+' · '+(speed<1?'减速至 ':'加速至 ')+Number((speed*100).toFixed(1))+'%')
     if(!a!.audio&&v.kind==='video'&&clips.get(v.id)?.some(c=>!c.muted&&!c.freeze))notes.push(v.name+' · 原声为空')
   }catch(e){errors.push((e as Error).message)}
 }
 for(const c of wordSlots(d)){
   const v=Object.hasOwn(x.text,c.id)?x.text[c.id]:c.text
   if(!v?.trim()||v.length>6000)errors.push('「'+c.name+'」需填写 1–6000 字的文字')
 }
 return {errors,notes}
}
export function bindRecipe(d:Recipe,p:Project,x:Choices,extras=new Map<string,Asset>()){
 const {errors,notes}=statusRecipe(d,x,p.media)
 if(errors.length)throw Error(errors.slice(0,3).join('。'))
 const seq=structuredClone(d.seq)
 palette({...d,seq,items:[]},x.colors)
 const name=usableName(x.name?.trim()||d.title)
 let title=name
 for(let j=2;p.sequences.some(s=>s.name===title);j++)title=name+' · '+number(j)
 const actual=new Map(p.media.map(a=>[a.id,a])),ref=new Map(d.items.map(v=>[v.id,v]))
 const luts:Record<string,ColorCube>={},keys=new Map<string,string>()
 for(const [key,lut] of Object.entries(d.luts||{})){
    const found=Object.entries(p.luts||{}).find(([,m])=>m.size===lut.size&&m.data===lut.data)
    if(found)keys.set(key,found[0])
    else{const id=uid();keys.set(key,id);luts[id]=lut}
 }
 for(const t of seq.tracks)for(const c of t.clips){
   if(c.grade?.lut)c.grade.lut=keys.get(c.grade.lut)
   if(c.type==='text'){
     const text=Object.hasOwn(x.text,c.id)?x.text[c.id]:c.text
     if(text!=null&&text!==c.text)Object.assign(c,remapText(c,text))
   }
   if(!c.asset)continue
   const v=ref.get(c.asset)!,pick=x.picks[v.id],a=embedded(v)?extras.get(v.id):actual.get(pick?.asset)
   assert(a,'未能生成「'+v.name+'」')
   c.asset=a.id;c.name=a.name
   if(!embedded(v)){
     const {at,speed}=timing(d,v,a,pick)
     if(a.kind==='image'){c.offset=0;c.speed=1;delete c.freeze}
     else{c.offset=at+c.offset*speed;c.speed=clamp(c.speed*speed,.1,8)}
     if(pick.fit&&c.type==='video'&&!v.window)c.fit=pick.fit
     if((v.window||pick.pan!=null&&c.fit==='cover'&&!pick.fit)&&c.type==='video'){
       const [w,h]=v.window||[1,1],ratio=w*seq.w/(h*seq.h),raw=a.w/a.h
       const x=clamp((1-ratio/raw)/2,0,.49),y=clamp((1-raw/ratio)/2,0,.49)
       const t=clamp(pick.pan??.5,0,1)
       c.crop={l:2*x*t,r:2*x*(1-t),t:2*y*t,b:2*y*(1-t)}
       if(v.window){c.scale=Math.max(w,h);c.fit='contain'}
     }
     if(pick.mute)c.muted=true
   }
 }
 return {s:seqClone(seq,title),notes,luts}
}
export function visuals(d:Recipe,x:Choices){
 const items=structuredClone(d.items.filter(embedded))
 palette({...d,seq:{...d.seq,tracks:[]},items},x.colors)
 return items
}
