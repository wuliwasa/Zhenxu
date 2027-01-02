import {randomUUID} from 'node:crypto'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {active,assert,end,lengthOf,trueFPS,type Project} from '../core/model'
import {type HandoffCut,visibleText} from '../core/handoff'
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
type Lane={id:string;type:'video'|'audio'|'text';name:string;segments:Row[];attribute:number;flag:number;is_default_name:boolean}
const lane=(type:Lane['type'],name:string):Lane=>({id:id(),name,type,segments:[],attribute:0,flag:0,is_default_name:false})
const crop={upper_left_x:0,upper_left_y:0,upper_right_x:1,upper_right_y:0,lower_left_x:0,lower_left_y:1,lower_right_x:1,lower_right_y:1}
const pose=(y=0)=>({alpha:1,flip:{horizontal:false,vertical:false},rotation:0,scale:{x:1,y:1},transform:{x:0,y}})

// Rendered shot boundaries are stamped from absolute frame numbers: rounding
// each separate duration would gradually lose sync at fractional frame rates.
export function buildDraft(p:Project,dest:string,cuts:HandoffCut[],shots:string[],stems:{file:string;name:string}[]){
 const s=active(p),fps=trueFPS(s.fps),frames=lengthOf(s),at=(f:number)=>Math.round(f*1e6/fps)
 const duration=at(frames),draftId=id(),name=path.basename(dest),now=Date.now()*1000
 const main=lane('video','主画面'),tracks=[main],assets:Row[]=[]
 const materials:Record<string,Row[]>={videos:[],audios:[],texts:[],speeds:[],transitions:[],effects:[],audio_fades:[],canvases:[],stickers:[],material_animations:[],sound_channel_mappings:[],vocal_separations:[],beats:[],video_effects:[],masks:[],drafts:[],text_templates:[]}
 const target=(start:number,stop:number)=>({start:at(start),duration:at(stop)-at(start)})
 function segment(track:Lane,ref:string,lo:number,hi:number,index:number,y=0){
   const time=target(lo,hi),sound=track.type==='audio',words=track.type==='text'
   const refs:string[]=[]
   if(!words){
     const speed=id()
     materials.speeds.push({id:speed,type:'speed',mode:0,speed:1,curve_speed:null})
     refs.push(speed)
   }
   track.segments.push({id:id(),material_id:ref,target_timerange:time,source_timerange:words?null:{start:0,duration:time.duration},
      extra_material_refs:refs,render_index:index,track_render_index:0,track_attribute:0,visible:true,
      clip:sound?null:pose(y),uniform_scale:{on:true,value:1},volume:sound?1:0,last_nonzero_volume:1,
      reverse:false,speed:1,is_tone_modify:false,common_keyframes:[],keyframe_refs:[],
      enable_adjust:true,enable_color_curves:true,enable_color_wheels:true,enable_lut:true})
 }
 function media(file:string,type:'video'|'audio',us:number){
   const full=localPath(path.join(dest,file))
   assert(isWithin(dest,full),'剪映素材位置不正确')
   const ref=id(),local=id(),video=type==='video',title=path.basename(file)
   const common={id:ref,path:forward(full),duration:us,category_name:'local',category_id:'local',local_material_id:local}
   if(video)materials.videos.push({...common,type:'video',material_name:title,material_id:ref,media_path:'',has_audio:false,
      width:s.w,height:s.h,crop,crop_ratio:'free',crop_scale:1,check_flag:63487,audio_fade:null})
   else materials.audios.push({...common,type:'extract_music',music_id:ref,name:title,check_flag:3,wave_points:[],source_platform:0})
   assets.push({id:local,metetype:type,file_Path:forward(full),extra_info:title,duration:us,width:video?s.w:0,height:video?s.h:0,
      import_time:Math.floor(now/1e6),import_time_ms:now,create_time:Math.floor(now/1e6),type:0,
      roughcut_time_range:{start:0,duration:us},sub_time_range:{start:-1,duration:-1}})
   return ref
 }
 assert(cuts.length>0&&shots.length===cuts.length&&cuts.at(-1)!.stop===frames,'剪映分镜与时间线长度不符')
 cuts.forEach(({start,stop},i)=>{
   assert(start===(i?cuts[i-1].stop:0)&&stop>start,'剪映分镜存在缺口')
   segment(main,media(shots[i],'video',at(stop)-at(start)),start,stop,0)
 })
 const textTracks:{track:Lane;until:number}[]=[]
 const cues=visibleText(s).filter(c=>c.caption).sort((a,b)=>a.start-b.start)
 for(const c of cues){
   let row=textTracks.find(x=>x.until<=c.start)
   if(!row){row={track:lane('text','对白 '+(textTracks.length+1)),until:0};textTracks.push(row);tracks.push(row.track)}
   const index=textTracks.indexOf(row),text=c.text!.trim().replace(/\r\n?/g,'\n'),ref=id()
   const style={size:8,range:[0,Array.from(text).length],bold:true,italic:false,underline:false,
     fill:{alpha:1,content:{render_type:'solid',solid:{alpha:1,color:[1,1,1]}}},
     strokes:[{width:.08,content:{render_type:'solid',solid:{alpha:1,color:[0,0,0]}}}]}
   materials.texts.push({id:ref,type:'text',content:JSON.stringify({text,styles:[style]}),check_flag:7,
     typesetting:0,alignment:1,global_alpha:1,letter_spacing:0,line_spacing:.02,line_feed:1,line_max_width:.9,force_apply_line_max_width:false})
   segment(row.track,ref,c.start,end(c),14000+index,Math.min(.7,-.74+index*.18))
   row.until=end(c)
 }
 for(const stem of stems){
   const t=lane('audio',stem.name);tracks.push(t)
   segment(t,media(stem.file,'audio',duration),0,frames,0)
 }
 const platform={app_id:3704,app_source:'lv',app_version:'5.9.0',os:'windows'}
 const content={id:draftId,name,duration,fps,version:360000,new_version:'110.0.0',source:'default',
   canvas_config:{width:s.w,height:s.h,ratio:'original'},config:{maintrack_adsorb:true,video_mute:false,material_save_mode:0},
   color_space:0,create_time:now,update_time:now,tracks,materials,platform,last_modified_platform:platform,
   keyframes:{videos:[],audios:[],texts:[],stickers:[],adjusts:[],effects:[],filters:[],handwrites:[]},keyframe_graph_list:[]}
 const meta={draft_id:draftId,draft_name:name,draft_cover:'draft_cover.jpg',draft_fold_path:forward(dest),
   draft_root_path:forward(path.dirname(dest)),tm_duration:duration,tm_draft_create:now,tm_draft_modified:now,
   draft_is_invisible:false,draft_is_from_deeplink:'false',draft_materials:[0,1,2,3,6,7,8].map(type=>({type,value:type===0?assets:[]})),
   draft_materials_copied_info:[],draft_segment_extra_info:[]}
 return {content,meta}
}
