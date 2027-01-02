import {randomUUID} from 'node:crypto'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {active,assert,atKey,clamp,end,gain,lengthOf,trueFPS,type Asset,type Clip,type Project} from '../core/model'
import {type HandoffCut,type LinkedClip,type NativeCue,visibleText} from '../core/handoff'
import {sampleId} from './integrity'
import {allowedMedia,ext} from './projects'
import type {Job} from './jobs'
import {isWithin,localPath} from './system'

// Only generate a new local draft. Never read another draft or modify the
// library index. The editor discovers new folders when returning to Home.
export async function draftRoot(){
 const base=process.env.LOCALAPPDATA
 if(!base||process.env.ZX_DESKTOP_TEST==='1')return ''
 const user=path.join(base,'JianyingPro','User Data')
 let configured=''
 try{
   const data=await fs.readFile(path.join(user,'Config','globalSetting'),'utf8')
   configured=data.match(/^currentCustomDraftPath\s*=\s*(.+)$/mi)?.[1].trim().replace(/^"|"$/g,'').replaceAll('\\\\','\\')||''
 }catch{}
 for(const item of configured?[configured]:[path.join(user,'Projects','com.lveditor.draft')]){
   try{
     const dir=localPath(item)
     if(dir!==path.parse(dir).root&&(await fs.stat(dir)).isDirectory())return dir
   }catch{}
 }
 return ''
}
const id=()=>randomUUID().toUpperCase()
const forward=(file:string)=>file.replaceAll('\\','/')
type Row=Record<string,unknown>
type Lane={id:string;type:'video'|'audio'|'text'|'effect';name:string;segments:Row[];attribute:number;flag:number;is_default_name:boolean}
const lane=(type:Lane['type'],name:string):Lane=>({id:id(),name,type,segments:[],attribute:0,flag:0,is_default_name:false})
const crop={upper_left_x:0,upper_left_y:0,upper_right_x:1,upper_right_y:0,lower_left_x:0,lower_left_y:1,lower_right_x:1,lower_right_y:1}
const pose=(y=0)=>({alpha:1,flip:{horizontal:false,vertical:false},rotation:0,scale:{x:1,y:1},transform:{x:0,y}})

// Identifiers only. Jianying resolves resources and access on the receiving
// machine. Field reference: GuanYixuan/pyJianYingDraft, video_scene_effect.py.
const sceneRefs:Record<NativeCue['name'],[string,string,Record<string,number>]>={
 '冲击波':['6967180577875169799','1146394',{speed:.33}],
 '震动':['6761645818723176968','634075',{speed:.33,intensity:.5}],
 '冲刺':['6790536507905020430','635003',{}],
 '雪花':['7030728702258319909','1441796',{speed:.336,background_animation:1}]
}
function sceneMaterial(name:NativeCue['name']){
 const [resource_id,effect_id,params]=sceneRefs[name]
 const adjust_params=Object.entries(params).map(([key,value],parameterIndex)=>({
    name:'effects_adjust_'+key,parameterIndex,portIndex:0,min_value:0,max_value:1,default_value:value,value}))
 return {id:id(),type:'video_effect',name,resource_id,effect_id,adjust_params,apply_target_type:2,platform:'all',
    value:1,render_index:11000,track_render_index:0,source_platform:0,time_range:null,apply_time_range:null,
    category_name:'',category_id:'',formula_id:'',version:'',common_keyframes:[],disable_effect_faces:[]}
}

export async function checkOriginals(items:LinkedClip[],job:Job){
 const assets=new Set(items.map(item=>item.asset))
 let i=0
 for(const a of assets){
   job.check()
   const file=localPath(a.path)
   const st=await fs.stat(file).catch(()=>null)
   if(!st?.isFile()||!st.size||!allowedMedia.includes(ext(file)))throw Error('找不到原片，请重新连接「'+a.name+'」')
   assert(st.size===a.size&&(a.sample?await sampleId(file,st.size)===a.sample:Math.abs(st.mtimeMs-a.stamp)<2),
     '原片内容已经变化，请重新连接「'+a.name+'」')
   job.update(.8*(++i/assets.size),'核对原片 '+i+' / '+assets.size)
 }
 job.check()
}

function placement(c:Clip,a:Asset,w:number,h:number){
 // Use a representative interior pose for animation the destination cannot
 // reconstruct. A fade-in often starts with an entirely transparent key.
 const k=atKey(c,(c.len-1)/2),p=pose(1-2*k.y)
 p.transform.x=2*k.x-1
 p.rotation=k.rotation;p.alpha=k.opacity
 p.flip={horizontal:c.flipX,vertical:c.flipY}
 const fit=Math.min(w/a.w,h/a.h),fill=Math.max(w/a.w,h/a.h)
 const scale=c.fit==='cover'?fill:fit
 p.scale={x:k.scale*(c.fit==='stretch'?w/a.w:scale)/fit,y:k.scale*(c.fit==='stretch'?h/a.h:scale)/fit}
 return p
}

// Rendered shot boundaries are stamped from absolute frame numbers: rounding
// each separate duration would gradually lose sync at fractional frame rates.
export function buildDraft(p:Project,dest:string,cuts:HandoffCut[],shots:string[],stems:{file:string;name:string}[],originals?:LinkedClip[],native:NativeCue[]=[]){
 const s=active(p),fps=trueFPS(s.fps),frames=lengthOf(s),at=(f:number)=>Math.round(f*1e6/fps)
 const duration=at(frames),draftId=id(),name=path.basename(dest),now=Date.now()*1000
 const tracks:Lane[]=[],assets:Row[]=[]
 const materials:Record<string,Row[]>={videos:[],audios:[],texts:[],speeds:[],transitions:[],effects:[],audio_fades:[],canvases:[],stickers:[],material_animations:[],sound_channel_mappings:[],vocal_separations:[],beats:[],video_effects:[],masks:[],drafts:[],text_templates:[]}
 const target=(start:number,stop:number)=>({start:at(start),duration:at(stop)-at(start)})
 function segment(track:Lane,ref:string,lo:number,hi:number,index:number,y=0,original?:LinkedClip){
   const time=target(lo,hi),sound=track.type==='audio',words=track.type==='text'
   let source={start:0,duration:time.duration},rate=1,volume=sound?1:0,view=pose(y)
   if(original){
     const {clip:c,asset:a,track:t}=original
     if(a.kind!=='image'){
       rate=c.speed
       const start=Math.round(c.offset*1e6),total=Math.round(a.duration*1e6)
       // Only the segment uses the trim. The material always spans the whole
       // local file. Snap a final fractional frame to the real media end.
       const wanted=Math.round((c.offset+c.len*rate/fps)*1e6)-start
       assert(rate>0&&start>=0&&start<total&&wanted>0&&start+wanted<=total+Math.ceil(.51e6*rate/fps)+2,
         '裁切超过原素材长度，请复核「'+c.name+'」')
       source={start,duration:Math.min(total-start,wanted)}
     }
     const db=atKey(c,(c.len-1)/2).db
     volume=(!a.audio||t.muted||c.muted||db<=-60||t.db<=-60||s.masterDb<=-60)?0:Math.min(10,gain(db+t.db+s.masterDb))
     if(!sound)view=placement(c,a,s.w,s.h)
   }
   const refs:string[]=[]
   if(!words){
     const speed=id()
     materials.speeds.push({id:speed,type:'speed',mode:0,speed:rate,curve_speed:null})
     refs.push(speed)
   }
   track.segments.push({id:id(),material_id:ref,target_timerange:time,source_timerange:words?null:source,
      extra_material_refs:refs,render_index:index,track_render_index:0,track_attribute:0,visible:true,
      clip:sound?null:view,uniform_scale:{on:view.scale.x===view.scale.y,value:1},volume,last_nonzero_volume:volume||1,
      reverse:false,speed:rate,is_tone_modify:false,common_keyframes:[],keyframe_refs:[],
      enable_adjust:true,enable_color_curves:true,enable_color_wheels:true,enable_lut:true})
   return view
 }
 const localIds=new Map<string,string>()
 function media(file:string,type:'video'|'audio'|'photo',us:number,original?:LinkedClip){
   const full=original?localPath(original.asset.path):localPath(path.join(dest,file))
   if(!original)assert(isWithin(dest,full),'剪映素材位置不正确')
   const key=type+'|'+full,ref=id(),local=localIds.get(key)||id(),video=type!=='audio',title=path.basename(full)
   const width=video?(original?.asset.w??s.w):0,height=video?(original?.asset.h??s.h):0
   const {l=0,r=0,t=0,b=0}=original?.clip.crop||{}
   const region=original?{upper_left_x:l,upper_left_y:t,upper_right_x:1-r,upper_right_y:t,lower_left_x:l,lower_left_y:1-b,lower_right_x:1-r,lower_right_y:1-b}:crop
   const common={id:ref,path:forward(full),duration:us,category_name:'local',category_id:'local',local_material_id:local}
   if(video)materials.videos.push({...common,type,material_name:title,material_id:ref,media_path:'',has_audio:!!original?.asset.audio,
      width,height,crop:region,crop_ratio:'free',crop_scale:1,check_flag:63487,audio_fade:null})
   else materials.audios.push({...common,type:'extract_music',music_id:ref,name:title,check_flag:3,wave_points:[],source_platform:0})
   if(!localIds.has(key))assets.push({id:local,metetype:type,file_Path:forward(full),extra_info:title,duration:us,width,height,
      import_time:Math.floor(now/1e6),import_time_ms:now,create_time:Math.floor(now/1e6),type:0,
      roughcut_time_range:{start:0,duration:us},sub_time_range:{start:-1,duration:-1}})
   localIds.set(key,local)
   return ref
 }
 function addOriginals(kind:'audio'|'video'){
   const groups=new Map<string,LinkedClip[]>()
   for(const item of originals||[]){
     if(item.track.type!==kind)continue
     const key=item.track.id
     if(!groups.has(key))groups.set(key,[])
     groups.get(key)!.push(item)
   }
   const rows=[...groups.values()]
   // Frame order is top to bottom. Jianying wants the base lane first.
   if(kind==='video')rows.reverse()
   for(const row of rows){
     const lanes:{track:Lane;until:number;z:number}[]=[]
     for(const item of row.sort((a,b)=>a.clip.start-b.clip.start)){
       const {asset:a,clip:c}=item
       let slot=lanes.find(v=>v.until<=c.start)
       if(!slot){
         const track=lane(kind,item.track.name+(lanes.length?' '+(lanes.length+1):''))
         slot={track,until:0,z:kind==='video'?tracks.length:0}
         lanes.push(slot);tracks.push(track)
       }
       slot.until=end(c)
       const type=kind==='audio'?'audio':a.kind==='image'?'photo':'video'
       const us=type==='photo'?Math.max(10800e6,at(c.len)):Math.round(a.duration*1e6)
       segment(slot.track,media(a.path,type,us,item),c.start,end(c),slot.z,0,item)
     }
   }
 }
 if(originals)addOriginals('video')
 else{
   const main=lane('video','主画面');tracks.push(main)
   assert(cuts.length>0&&shots.length===cuts.length&&cuts.at(-1)!.stop===frames,'剪映分镜与时间线长度不符')
   cuts.forEach(({start,stop},i)=>{
     assert(start===(i?cuts[i-1].stop:0)&&stop>start,'剪映分镜存在缺口')
     segment(main,media(shots[i],'video',at(stop)-at(start)),start,stop,0)
   })
 }
 if(originals&&native.length){
   const groups=new Map<string,NativeCue[]>()
   for(const cue of native){
     if(!groups.has(cue.track))groups.set(cue.track,[])
     groups.get(cue.track)!.push(cue)
   }
   for(const group of [...groups.values()].reverse()){
     const slots:{track:Lane;until:number;z:number}[]=[]
     for(const cue of group.sort((a,b)=>a.start-b.start)){
       let slot=slots.find(v=>v.until<=cue.start)
       if(!slot){
         const track=lane('effect','画面特效')
         slot={track,until:0,z:11000+tracks.length}
         tracks.push(track);slots.push(slot)
       }
       const material=sceneMaterial(cue.name)
       materials.video_effects.push(material)
       slot.track.segments.push({id:id(),material_id:material.id,target_timerange:target(cue.start,cue.stop),
         render_index:slot.z,track_render_index:0,track_attribute:0,visible:true,extra_material_refs:[],common_keyframes:[],keyframe_refs:[]})
       slot.until=cue.stop
     }
   }
 }
 const textTracks:{track:Lane;until:number}[]=[]
 const cues=visibleText(s).filter(c=>c.caption||originals).sort((a,b)=>a.start-b.start)
 for(const c of cues){
   let row=textTracks.find(x=>x.until<=c.start)
   if(!row){row={track:lane('text',(originals?'文字 ':'对白 ')+(textTracks.length+1)),until:0};textTracks.push(row);tracks.push(row.track)}
   const index=textTracks.indexOf(row),text=c.text!.trim().replace(/\r\n?/g,'\n'),ref=id()
   const style={size:originals?clamp(c.style!.size*8/.048,2,96):8,range:[0,Array.from(text).length],bold:originals?c.style!.bold:true,italic:false,underline:false,
     fill:{alpha:1,content:{render_type:'solid',solid:{alpha:1,color:[1,1,1]}}},
     strokes:[{width:.08,content:{render_type:'solid',solid:{alpha:1,color:[0,0,0]}}}]}
   materials.texts.push({id:ref,type:'text',content:JSON.stringify({text,styles:[style]}),check_flag:7,
     typesetting:0,alignment:1,global_alpha:1,letter_spacing:0,line_spacing:.02,line_feed:1,line_max_width:.9,force_apply_line_max_width:false})
   const view=segment(row.track,ref,c.start,end(c),14000+index,originals?1-2*c.y:Math.min(.7,-.74+index*.18))
   if(originals)view.transform.x=2*c.x-1
   row.until=end(c)
 }
 if(originals)addOriginals('audio')
 for(const stem of stems){
   const t=lane('audio',stem.name);tracks.push(t)
   segment(t,media(stem.file,'audio',duration),0,frames,0)
 }
 const platform={app_id:3704,app_source:'lv',app_version:'5.9.0',os:'windows'}
 const content={id:draftId,name,duration,fps,version:360000,new_version:'110.0.0',source:'default',
   canvas_config:{width:s.w,height:s.h,ratio:'original'},config:{maintrack_adsorb:!originals,video_mute:false,material_save_mode:0},
   color_space:0,create_time:now,update_time:now,tracks,materials,platform,last_modified_platform:platform,
   keyframes:{videos:[],audios:[],texts:[],stickers:[],adjusts:[],effects:[],filters:[],handwrites:[]},keyframe_graph_list:[]}
 const meta={draft_id:draftId,draft_name:name,draft_cover:'draft_cover.jpg',draft_fold_path:forward(dest),
   draft_root_path:forward(path.dirname(dest)),tm_duration:duration,tm_draft_create:now,tm_draft_modified:now,
   draft_is_invisible:false,draft_is_from_deeplink:'false',draft_materials:[0,1,2,3,6,7,8].map(type=>({type,value:type===0?assets:[]})),
   draft_materials_copied_info:[],draft_segment_extra_info:[]}
 return {content,meta}
}
