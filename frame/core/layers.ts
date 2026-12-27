import {type Sequence,type Project,type Asset,type Clip,uid,makeClip,assert,end,lengthOf,track} from './model'
export function surface(w:number,h:number):Asset{
 return {id:'adjustment',kind:'image',path:'',hash:'',duration:0,name:'调整层',w,h,audio:false,rate:0,acodec:'',codec:'',stamp:0,size:0,fps:0}
}
export function insertAdjustment(s:Sequence,from:number,len:number,where?:number,impact=false){
 assert(Number.isInteger(from)&&from>=0&&Number.isInteger(len)&&len>0,'调整层区间无效')
 const a=surface(s.w,s.h)
 const c=makeClip(a,from,s.fps,{adjustment:true,asset:undefined,len,muted:true,color:'#7258a6'})
 const def=s.tracks.findIndex(t=>t.type!=='text')
 const i=Number.isInteger(where)&&where!>=0?where!:def<0?0:def
 // Only reuse our top lane. Moving a new effect under an overlapping layer changes its look.
 const top=s.tracks[i]
 if(impact&&top?.name==='特效'&&top.type==='video'&&!top.hidden&&!top.locked&&!top.matte&&top.cam==null&&
    top.clips.every(x=>x.adjustment&&(end(x)<=from||x.start>=from+len))){
   top.clips.push(c);return c
 }
 const layer=track('video',impact?'特效':'调整层')
 layer.clips.push(c)
 s.tracks.splice(i,0,layer)
 return c
}
export function adjustBounds(s:Sequence,clips:Clip[]){
 if(s.in!=null&&s.out!=null&&s.out>s.in)return {start:s.in,len:s.out-s.in}
 if(!clips.length)return {start:0,len:lengthOf(s)||Math.round(s.fps*4)}
 const start=Math.min(...clips.map(c=>c.start)),stop=Math.max(...clips.map(end))
 return {start,len:stop-start}
}
