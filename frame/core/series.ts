/** Compact renderer contract. Source paths stay in the main process. */
export type SeriesOptions={
 prompt:string
 style:'action'|'cinema'|'detail'
 ratio:''|'9:16'|'16:9'
 captions:boolean
 layers:boolean
 music:boolean
 retry:boolean
}
export const standardSeries:SeriesOptions={prompt:'',style:'action',ratio:'',captions:true,layers:true,music:true,retry:true}
export type SeriesStep='waiting'|'running'|'done'|'failed'|'blocked'|'skipped'
export type EpisodeRow={
 index:number
 name:string
 count:number
 script?:string
 music?:string
 status:SeriesStep
 detail:string
 attempts:number
 project:boolean
 video?:string
}
export type SeriesState={
 client?:string
 phase?:'preparing'|'waiting'|'active'

 id:string
 name:string
 source:string
 out:string
 updated:number
 options:SeriesOptions
 status:'draft'|'running'|'stopping'|'paused'|'ended'
 rows:EpisodeRow[]
 pause:boolean
 error?:string
}
export type SeriesTick={id:string;index:number;progress:number;detail:string;image?:string}
export type SeriesCard=Pick<SeriesState,'client'|'id'|'name'|'updated'|'status'>&{total:number;done:number}
export function seriesOptions(data:Partial<SeriesOptions>|undefined):SeriesOptions{
 const v={...standardSeries,...data}
 return {prompt:String(v.prompt||'').trim().slice(0,1800),style:['action','cinema','detail'].includes(v.style)?v.style:'action',
 ratio:v.ratio==='9:16'||v.ratio==='16:9'?v.ratio:'',captions:v.captions===true,layers:v.layers===true,music:v.music===true,retry:v.retry===true}
}
export function seriesCounts(rows:EpisodeRow[]){
 const active=rows.filter(r=>r.status!=='skipped')
 const blocked=active.filter(r=>r.status==='blocked').length,failed=active.filter(r=>r.status==='failed').length
 const done=active.filter(r=>r.status==='done').length
 return {total:active.length,done,blocked,failed,remaining:active.length-done-blocked-failed}
}
