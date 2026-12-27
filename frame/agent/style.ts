
import {audition,type Project,type Sequence,type Clip,type JobSpec,findClip,mediaBy,ratioSizes,seqClone,track,clamp,uid,end,makeClip} from '../core/model'
import {keyPresets} from '../core/keyer'
import {selective} from './grading'
import {rotoPatch,layeredMask} from './roto'
import {gesture} from './gesture'
import {shutterPatch} from './shutter'
import {requestsSignal} from './modulate'
import {directControl,wantsControl} from './control'
import {directRig,wantsRig} from './rig'
import {seam,seamLen,unjoined} from '../core/seam'
import {patterns,isPattern,defaultWipe,type Pattern} from '../core/reveal'
import {sliceClip} from '../core/edit'
import {handles,animate,type Move,type Transition} from '../core/motion'
import {type Effect,type EffectKind,fxNames,greenKey,applyLook,looks,flat} from '../core/looks'
import {mix0,mixOf,presets} from '../core/sound'
import {apply,Op} from '../core/edit'
import {numeric,cleanPrompt,instructions,secondsNear,type Goal} from './intents'
const visual:(keyof typeof fxNames)[]=['grain','vignette','mosaic','sharpen','glow','fringe','lens','scan','emboss','mirror','poster','negative']
const effects:Record<EffectKind,RegExp>={grain:/颗粒/,vignette:/暗角/,mosaic:/像素化|马赛克/,sharpen:/锐化/,glow:/柔光晕染|发光|辉光/,fringe:/色散|色差效果/,lens:/畸变/,scan:/扫描线/,emboss:/浮雕/,mirror:/镜像拼合|镜像对称/,poster:/色阶分离|海报化/,negative:/反相/,frost:/散焦模糊/,cover:/黑色遮挡/}
const moves:[RegExp,Move][]=[[/镜头震动|抖动特效|镜头抖动/,'shake'],[/快速推近|快速推进/,'zoomPunch'],[/慢推|缓慢推进|缓慢放大|慢慢推近|缓推|(?<!相机|运镜|镜头控制|控制层)推近/,'push'],[/拉远|慢慢缩小/,'pull'],[/摇移|慢慢右移/,'pan'],[/弹性入场|弹出来|弹出动画/,'pop'],[/上浮|向上浮现/,'rise'],[/旋转入场/,'spin'],[/漂向左侧/,'drift'],[/轻微倾斜/,'tilt'],[/轻弹/,'bounce'],[/缩小退场/,'vanish']]
const patternsByName=Object.entries(patterns).map(([key,name])=>[new RegExp(name+'(?:转场|过渡)?'),key as Pattern] as [RegExp,Transition])
const transitions:[RegExp,Transition][]=[...patternsByName,[/水墨(?:转场|过渡|晕染)/,'ink'],[/烟雾(?:过渡|转场)/,'smoke'],[/粒子转场|沙化转场/,'sand'],[/百叶窗?转场/,'blinds'],[/钟表转场|时钟转场/,'clock'],[/菱形转场/,'diamond'],[/柔边(?:擦除|转场)/,'mist'],[/波浪转场/,'ripple'],[/圆形(?:转场|展开|过渡)/,'circle'],[/推入|滑入转场/,'slide'],[/斜向|斜擦/,'diagonal'],[/水平擦|划像|擦除/,'wipe'],[/缩放(?:转场|淡化)/,'zoom'],[/中间展开|开门转场/,'open'],[/交叉淡化|溶解|叠化|转场|渐变过渡/,'fade']]
function allow(text:string,test:RegExp){
 const at=text.search(test)
 return at>=0&&!/(?:不|别|去掉|移除|删掉|删除|清除|清空|取消|关闭|禁止|避免|无)(?:要|用|做|加|再|启用|使用|套|套用|带|任何|加上|添加|进行|要加|要用|要添加|要使用|自动)?\s*$/.test(text.slice(0,at))
}
const removed=/取消|关闭|删掉|删除|移除|清除|清空|去掉/
function effectMotion(text:string,value:Effect,len:number):Effect{
 if(len<2)return value
 const pulse=/闪现|闪一下|先增强后减弱|先强后弱|闪烁一次/.test(text)&&len>=3
 const rise=/渐强|渐显|逐(?:渐|步)增强|慢慢增强|由弱到强|从弱到强/.test(text)
 const fall=/渐弱|渐隐|逐(?:渐|步)减弱|慢慢减弱|由强到弱|从强到弱/.test(text)
 if(!rise&&!fall&&!pulse)return value
 const v=pulse||rise&&fall&&len>=3?[0,1,0]:rise?[0,1]:[1,0]
 return {...value,keys:v.map((x,i)=>({f:Math.round(i*(len-1)/(v.length-1)),v:x,ease:[0,1]}))}
}
import {opticsPatch,withoutOptics} from './optic-command'
import {unscopedEffects} from '../core/face-intent'
export function visualPatch(c:Clip,raw:string,fps:number,original?:string){
 const whole=original??instructions(raw)
 const text=unscopedEffects(withoutOptics(instructions(raw))).replace(/(删除|移除|清除|清空|取消|去掉|关闭|删掉)(?:选中|当前|这)(?:的)?(?:片段|镜头|视频)?(?:上)?的?/g,'$1'),patch:Partial<Clip>={}
 if(c.type==='audio')return patch
 const motion=moves.find(([q])=>allow(text,q))
 if(c.type==='text'){
   if(allow(text,/逐字|打字机/))patch.reveal=clamp(Math.round(secondsNear(text,/逐字|打字机/,1)*fps),1,c.len)
 }else{
   const optics=opticsPatch(c,whole,fps)
   if(optics)patch.optics=optics
   const palette=looks.find(x=>x.name!=='原片'&&allow(text,new RegExp(x.name+(x.name==='胶片'?'(?!颗粒)':''))))
   if(palette)Object.assign(patch,applyLook(palette))
   if(/(?:删除|取消|去掉|还原|清除|移除|重置|删掉)(?:调色|色彩|滤镜)/.test(text))Object.assign(patch,applyLook(looks[0]))
   if(allow(text,/黑白|去色/))patch.saturation=0
   if(allow(text,/调亮|提亮|增亮/))patch.brightness=1.16
   if(allow(text,/压暗|暗一点/))patch.brightness=.86
   const warmth=/暖色|暖一点|暖调/.test(text)?.23:/冷色|冷一点|冷调/.test(text)?-.23:undefined
   if(warmth!=null)patch.grade={...flat,...c.grade,...patch.grade,warmth}
   const selectiveGrade=selective({...c,...patch},text)
   if(selectiveGrade){patch.grade=selectiveGrade
     if(/(?:橙|红|绿|黄|紫|蓝|青|肤)色[^，,。]*?(?:提亮|压暗)/.test(text))delete patch.brightness
   }
   const shutter=shutterPatch(c,text)
   if(shutter)patch.shutter=shutter
   if(!shutter&&!/背景虚化|背景模糊|模糊背景|虚化背景/.test(text)&&allow(text,/模糊|虚化/))patch.blur=clamp(Number(text.match(/模糊(?:半径|强度)?\s*(\d+)/)?.[1]||6),0,50)
   if(allow(text,/绿幕|蓝幕|抠绿|抠蓝|(?:去除|抠掉|去掉|抠)(?:黑底|白底)|亮度键|色度键|去溢色|抑制溢色/)){
     const def=keyPresets[/蓝幕|抠蓝/.test(text)?1:/黑底|亮度键/.test(text)?2:/白底/.test(text)?3:0].settings
     const key={...(/绿幕|蓝幕|抠绿|抠蓝|黑底|白底|亮度键/.test(text)?def:c.keyer||def),enabled:true}
     const strength=/(?:去溢色|抑制溢色|去绿边)(?:到|为|强度|\s)*(\d+)%/.exec(text)?.[1]
     if(strength)key.spill=clamp(Number(strength)/100,0,1)
     const shrink=/(收缩|内缩|扩张|外扩)(?:边缘|到|为|\s)*([\d.]+)/.exec(text)
     if(shrink)key.shift=clamp((/收缩|内缩/.test(shrink[1])?-1:1)*(Number(shrink[2])||0),-8,8)
     const blur=/羽化(?:边缘|到|为|\s)*([\d.]+)/.exec(text)
     if(blur)key.feather=clamp(Number(blur[1])||0,0,12)
     patch.keyer=key
   }
   if(layeredMask(text))Object.assign(patch,rotoPatch(c,text))
   else if(allow(text,/蒙版/))patch.mask={...c.mask,shape:/圆|椭圆/.test(text)?'ellipse':'rect',inverse:/反向|反选/.test(text),feather:/羽化/.test(text)?.22:.02}
   if(/(?:取消|去掉|删掉|移除|关闭|清空|清除|删除)(?:所有|全部|椭圆|圆形|矩形|路径)?蒙版/.test(text))patch.mask={...c.mask,shape:'none',path:undefined}
   if(/(?:取消|去掉|删掉|移除|关闭|清除|删除)(?:抠像|绿幕|蓝幕)/.test(text))patch.keyer={...greenKey,...c.keyer,enabled:false}
   if(/(?:取消|去掉|删掉|移除|关闭|清除|删除)(?:模糊|虚化)/.test(text))patch.blur=0
   const list=structuredClone(c.effects||[])
   for(const k of visual){
    const test=effects[k],m=test.exec(text)
    if(!m)continue
    const i=list.findIndex(x=>x.kind===k&&!x.regions)
    const beforeClause=text.slice(0,m.index).split(/[，。；,、]/).at(-1)||''
    if(!allow(text,test)||removed.test(beforeClause)&&/(?:删除|关闭|移除|清除|删掉|去掉|取消)(?:胶片|镜头|全部|所有)?\s*$/.test(beforeClause)){if(i>=0)list.splice(i,1);continue}
    const more=text.slice(m.index+m[0].length).match(/^(?:\s|强度|到|为|调至)*(\d+(?:\.\d+)?)%/)
    const before=text.slice(0,m.index).match(/(\d+(?:\.\d+)?)\s*%\s*(?:的)?\s*$/)
    const amount=more?.[1]??before?.[1]
    const def=/轻微|轻度|少许|一点/.test(text)?.19:/强烈|重度/.test(text)?.8:.45
    const clause=beforeClause+m[0]+text.slice(m.index+m[0].length).split(/[，。；,、]/)[0]
    const old=list[i]
    const value=effectMotion(clause,{...old,kind:k,off:false,amount:amount!==undefined?clamp(Number(amount)/100,0,1):old?.amount??def},c.len)
    if(i>=0)list[i]=value
    else if(list.length<12)list.push(value)
   }
   if(/(?:移除|删除|去掉|取消|清空|清除|删掉)(?:全部|所有)?(?:特效|效果)(?!关键帧|动画)/.test(text))patch.effects=[]
   else if(JSON.stringify(list)!==JSON.stringify(c.effects||[]))patch.effects=list
 }
 if(motion&&(!/标题|字幕/.test(text)||c.type==='text'||/镜头|画面/.test(text))){
   const [re,k]=motion
   const def=['push','pull','pan','drift','tilt'].includes(k)?0:.52
   patch.keys=animate(c,k,secondsNear(text,re,def),fps,/轻微|轻度/.test(text)?.55:1)
 }
 return patch
}
export function audioPatch(c:Clip,text:string,protect=false){
 const patch:Partial<Clip>={}
 if(protect||c.freeze||c.type==='text')return patch
 if(allow(text,/降噪/))patch.denoise=true
 if(/(?:取消|移除|去掉|删掉|关闭|删除)(?:降噪)/.test(text))patch.denoise=false
 if(/(?:取消|移除|去掉|删掉|关闭|删除)(?:人声增强|增强人声)/.test(text))patch.voice=false
 if(allow(text,/人声增强|增强人声|清晰对白/))patch.voice=true
 if(allow(text,/静音|关闭原声|去掉原声|原声关闭|不要原声|不留原声/))patch.muted=true
 if(/解除静音|取消静音|恢复原声/.test(text))patch.muted=false
 return patch
}
export function titlePatch(text:string,len:number,fps:number){
 const fake=makeClip(undefined,0,fps,{len})
 const patch=visualPatch(fake,text,fps)
 if(/黄色|黄字/.test(text))patch.style={...fake.style!,fill:'#ffcf49'}
 if(/左上角|右上角|靠上/.test(text))Object.assign(patch,{x:/左/.test(text)?.24:/右/.test(text)?.76:.5,y:.14})
 return patch
}
export function transitionsFor(p:Project,s:Sequence,raw:string,notes:string[],only?:Set<string>,protect=false){
 const text=instructions(raw)
 if(/不(?:需要|要|用)?(?:添加|加|做)?转场|硬切|无转场/.test(text))return []
 const remove=/(?:删除|去掉|移除|删掉|取消|清空|清除|撤下)(?:全部|所有)?(?:的)?(?:选中|当前|原有|原来的?|这里的?|这个)?(?:片段|镜头)?(?:上|的|前|后|之前|之后|之间|已有|这处|这个|全部|所有|这些|现有)*(?:[^，,。]{0,6})(?:转场|过渡)/.test(text)
 const move=remove?transitions.at(-1):transitions.find(([re])=>allow(text,re))
 if(!move)return []
 const [re,style]=move
 const wipe=isPattern(style)?defaultWipe(style):undefined
 if(wipe){
   const soft=/(?:柔边|羽化)(?:设为|为|强度|到|\s)*(\d+(?:\.\d+)?)\s*%/.exec(text)
   if(soft)wipe.soft=clamp(+soft[1]/100,0,1)
   if(/反向|逆向|反过来/.test(text))wipe.reverse=true
   if(/线性|匀速过渡/.test(text))wipe.timing='linear'
   if(/先慢后快|加速过渡/.test(text))wipe.timing='slowIn'
   if(/先快后慢|减速过渡/.test(text))wipe.timing='slowOut'
 }
 const duration=secondsNear(text,re,secondsNear(text,/转场|过渡/,NaN))
 const specified=Number(text.match(/(\d+)\s*帧(?:的)?(?:[\u4e00-\u9fa5]{0,6})?(?:转场|过渡)|(?:转场|过渡)(?:持续|长|为|用|\s)*(\d+)\s*帧/)?.slice(1).find(Boolean))
 const frames=specified||Math.max(1,Math.round((duration||.4)*s.fps))
 const ops:Op[]=[]
 let lacking=0
 for(const t of s.tracks){
   if(t.type!=='video'||t.locked)continue
   const rows=t.clips
   for(let i=1;i<rows.length;i++){
     const l=rows[i-1],r=rows[i]
     const old=seam(l,r)
     if(!old&&end(l)!==r.start||l.adjustment||r.adjustment||l.locked||r.locked||only&&!only.has(l.id)&&!only.has(r.id))continue
     if(only?.size===1){
       const after=/(?:之后|后面|结尾|后边|末尾|下一(?:段|镜)|后(?:加|的|用|做|换))/.test(text)
       if(after&&only.has(r.id)||!after&&only.has(l.id)&&i>1&&(!old||seam(rows[i-2],l)))continue
     }else if(only&&only.size>1&&(!only.has(l.id)||!only.has(r.id)))continue
     if(remove){
        if(old)ops.push({op:'unjoin',id:l.id,right:r.id})
        continue
     }
     if(old){
       const n=specified||duration?frames:seamLen(old)
       if(protect&&(old.shift||n!==seamLen(old)))throw Error('保留原声时只能替换原时长的非重叠转场。')
       ops.push({op:'transition',id:l.id,right:r.id,frames:n,style,wipe,overlap:!!old.shift});continue
     }
     const n=Math.min(frames,Math.floor(Math.min(l.len,r.len)*.4))
     const max=n>0?handles(p,s,l,r,n).available:0
     if(max>=Math.max(1,Math.round(s.fps*.06))){
       ops.push({op:'transition',id:l.id,right:r.id,frames:Math.min(n,max),style,wipe,preserveAudio:protect})
     }else if(n>1&&!protect){
       // No handles. Use independent boundary fades so dialogue and downstream markers do not move.
       const k=Math.max(1,Math.floor(n/2))
       ops.push({op:'set',id:l.id,patch:{fadeOut:k,outFx:'fade',audioOut:l.audioOut??l.fadeOut}},{op:'set',id:r.id,patch:{fadeIn:k,inFx:style,wipeIn:wipe,audioIn:r.audioIn??r.fadeIn}})
       lacking++
     }else lacking++
   }
 }
 if(remove&&ops.length)notes.push('已移除 '+ops.length+' 处转场并恢复剪点。')
 if(lacking)notes.push(lacking+' 个切点原片余量不足，保留音画位置，'+(protect?'沿用原切点。':'改用片段内过渡。'))
 return ops
}
export function decorate(p:Project,s:Sequence,goal:Goal,notes:string[]){
 const original=instructions(goal.prompt)
 const text=withoutOptics(original)
 const videos=s.tracks.filter(t=>t.type==='video')
 for(const t of videos)for(const c of t.clips){
   Object.assign(c,visualPatch(c,wantsRig(text)?text.replace(/慢推|缓慢推进|缓慢放大|慢慢推近|缓推|拉远|慢慢缩小|摇移|慢慢右移/g,''):text,s.fps,original))
   const audio=!!mediaBy(p,c.asset)?.audio
   const movement=!wantsRig(text)&&!wantsControl(text)&&!requestsSignal(text)&&gesture(c,text,s.w,s.h,s.fps,audio&&!goal.protect&&!c.freeze)
   if(movement)c.keys=movement.keys
   if(audio)Object.assign(c,audioPatch(c,text,goal.protect))
   if(/完整画面|完整保留画面|原始比例|不裁切|适应画布/.test(text))c.fit='contain'
   if(/铺满|填满|填充画面/.test(text))c.fit='cover'
 }
 const base=videos.filter(t=>!t.hidden).at(-1)||videos.at(-1)!
 if(wantsControl(text)&&!requestsSignal(text)&&base.clips.length)directControl(p,s,{...goal,selected:undefined,frame:0},base.clips,notes)
 if(wantsRig(text)&&base.clips.length)directRig(p,s,goal,videos.flatMap(t=>t.clips),notes)
 const first=base.clips[0],last=base.clips.at(-1)
 if(first&&allow(text,/淡入|渐显/)){
   first.fadeIn=clamp(Math.round(secondsNear(text,/淡入|渐显/,.4)*s.fps),1,first.len);first.inFx='fade'
   if(goal.protect)first.audioIn=0
 }
 if(last&&allow(text,/淡出|渐隐/)){
   last.fadeOut=clamp(Math.round(secondsNear(text,/淡出|渐隐/,.5)*s.fps),1,last.len);last.outFx='fade'
   if(goal.protect)last.audioOut=0
 }
 const audio=s.tracks.filter(t=>t.type==='audio'&&t.clips.length)
 const voice=audio.find(x=>mixOf(x).role!=='music')
 if(voice)for(const c of voice.clips){
   const voiceText=voice.name==='旁白'&&!/(?:旁白|配音|解说).{0,4}静音|静音(?:旁白|配音|解说)|(?:全片|全部|所有).{0,3}静音/.test(text)?text.replace(/关闭原声|去掉原声|原声关闭|静音/g,''):text
   Object.assign(c,audioPatch(c,voiceText,goal.protect))
 }
 const bed=audio.find(x=>mixOf(x).role==='music')
 const primary=voice||base
 if((goal.mode==='talk'||voice||bed||/人声增强|旁白|配音|对白/.test(text))&&primary.clips.some(c=>mediaBy(p,c.asset)?.audio&&!c.muted)){
   primary.mix={...mixOf(primary),role:'voice',...(!goal.protect&&/清晰对白|人声增强/.test(text)?presets[0].data:{})}
   if(bed&&!goal.protect&&!/不要避让|不用避让|不避让/.test(text)){
     bed.mix={...mixOf(bed),duck:10};notes.push('已将配乐放到独立轨道，遇到人声片段自动降低 10 dB。')
   }
 }
 const ops=transitionsFor(p,s,text,notes,undefined,goal.protect)
 if(ops.length){
    const actual=apply(audition(p,s),ops,'剪辑助手','设置转场').p.sequences[0]
    Object.assign(s,actual)
 }
 return s
}
export function adapt(p:Project,s:Sequence,ratio:string,text:string){
 const sizes=ratioSizes[ratio]
 if(sizes){s.w=sizes[0];s.h=sizes[1]}
 const base=s.tracks.slice().reverse().find(t=>t.type==='video'&&!t.hidden&&t.clips.length)
 if(base&&!base.locked&&/不裁切|完整画面|完整保留画面|原始比例|背景模糊|背景虚化|虚化背景|模糊背景/.test(text)){
   const matte=track('video','背景铺底')
   for(const c of base.clips){
     const a=mediaBy(p,c.asset)
     if(c.locked||!a||c.hidden||c.repair||Math.abs(a.w/a.h-s.w/s.h)<.02)continue
     c.fit='contain'
     if(/黑边|纯黑|不要背景|不加背景/.test(text))continue
     matte.clips.push({...structuredClone(c),id:uid(),muted:true,group:undefined,fit:'cover',opacity:.65,blur:28,x:.5,y:.5,rotation:0,scale:1.07,keys:[],effects:[],optics:[],name:'背景 · '+a.name.slice(0,370)})
   }
   if(matte.clips.length&&s.tracks.length<128)s.tracks.splice(s.tracks.indexOf(base)+1,0,matte)
 }else if(base&&!base.locked&&sizes&&!/保留黑边|适应画布/.test(text)){
   for(const c of base.clips)if(!c.locked)c.fit='cover'
 }
 return s
}
export function versions(p:Project,list:Sequence[],goal:Goal,notes:string[],picked?:Set<string>,soundPicks?:Set<string>){
 if(!goal.paired)return list.map(s=>adapt(p,s,goal.ratio,goal.prompt))
 notes.push('横竖版共用源入点和音轨，在两条独立时间线上调整画幅。')
 return list.flatMap(s=>{
   const portrait=seqClone(s,s.name+' · 竖屏')
   if(picked)s.tracks.forEach((t,i)=>t.clips.forEach((c,j)=>{if(picked.has(c.id))picked.add(portrait.tracks[i].clips[j].id);if(soundPicks?.has(c.id))soundPicks.add(portrait.tracks[i].clips[j].id)}))
   s.name+=' · 横屏'
   return [adapt(p,s,'16:9',goal.prompt),adapt(p,portrait,'9:16',goal.prompt)]
 })
}
