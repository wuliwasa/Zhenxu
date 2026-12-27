import {type Clip,type Track,assert,end,uid} from './model'
import {transitionNames,type Transition} from './motion'
import {validWipe,type Wipe} from './reveal'
/** Only the boundary metadata and frame counts are stored. Colour, motion and
 * sound edits made after a join survive changing the transition. */
export type Edge={fx:Transition|'none';fade:number;sound?:number;wipe?:Wipe}
export type Seam={key:string;left:number;right:number;shift:number;before:Edge;after:Edge}
const count=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=1e9
const valid=(q:Edge)=>q&&(q.fx==='none'||Object.hasOwn(transitionNames,q.fx))&&count(q.fade)&&(q.sound==null||count(q.sound))&&(!q.wipe||validWipe(q.wipe))
export const seamLen=(q:Seam)=>q.left+q.right+q.shift
export function validSeam(q:Seam){
 return typeof q?.key==='string'&&/^[A-Za-z0-9_-]{1,70}$/.test(q.key)&&count(q.left)&&count(q.right)&&count(q.shift)&&seamLen(q)>0&&(!q.shift||!q.left&&!q.right)&&valid(q.before)&&valid(q.after)
}
export function attach(l:Clip,r:Clip,left:number,right:number,shift:number):Seam{
 return {key:uid(),left,right,shift,before:{fx:l.outFx,fade:l.fadeOut,sound:l.audioOut,wipe:l.wipeOut},after:{fx:r.inFx,fade:r.fadeIn,sound:r.audioIn,wipe:r.wipeIn}}
}
export function seam(l:Clip|undefined,r:Clip|undefined){
 const j=r?.seam
 if(l&&r&&j&&l.joinTo===j.key&&l.start<r.start&&end(l)<end(r)&&end(l)-r.start===seamLen(j)&&r.len>j.right&&l.len>j.left)return j
}
type Slice=typeof import('./edit').sliceClip
export function unjoined(l:Clip,r:Clip,fps:number,cut:Slice){
 const j=seam(l,r)
 if(!j)return {l,r}
 const a=j.left?cut(l,l.start,end(l)-j.left,fps):{...l}
 const b=j.right?cut(r,r.start+j.right,end(r),fps):{...r}
 b.start+=j.shift
 a.outFx=j.before.fx;a.fadeOut=Math.min(a.len,j.before.fade);a.audioOut=j.before.sound==null?undefined:Math.min(a.len,j.before.sound);a.wipeOut=j.before.wipe
 b.inFx=j.after.fx;b.fadeIn=Math.min(b.len,j.after.fade);b.audioIn=j.after.sound==null?undefined:Math.min(b.len,j.after.sound);b.wipeIn=j.after.wipe
 delete a.joinTo;delete b.seam
 return {l:a,r:b}
}
export function detach(t:Track,l:Clip,r:Clip,fps:number,cut:Slice){
 const j=seam(l,r)
 assert(j,'接缝已被移动或单独修剪，请重新选择相邻的两个片段。')
 const {l:a,r:b}=unjoined(l,r,fps,cut)
 if(j.shift){
   for(const c of t.clips)if(c!==r&&c.start>=r.start){
     assert(!c.locked,'转场之后的片段已被锁定，无法恢复重叠前的位置')
     c.start+=j.shift
   }
 }
 delete l.joinTo;delete r.seam
 Object.assign(l,a);Object.assign(r,b)
 assert(end(l)===r.start,'无法恢复原剪点，已取消本次修改')
}
export function pair(track:Track,c:Clip,after:boolean){
 const list=track.clips
 const l=after?c:list.find(x=>seam(x,c))||list.find(x=>end(x)===c.start)
 const r=after?list.find(x=>seam(c,x))||list.find(x=>x.start===end(c)):c
 return {l,r,join:seam(l,r)}
}
/** Requantize shared frame boundaries when converting a sequence to another rate. */
export function convertSeam(c:Clip,ratio:number,origin:number){
 const q=c.seam
 if(!q||ratio===1)return
 const start=c.start-origin
 const scaled=(x:number)=>Math.round((start+x)*ratio)-Math.round(start*ratio)
 const n=scaled(seamLen(q))
 if(!n){delete c.seam;return}
 q.right=scaled(q.right)
 q.left=q.shift?0:n-q.right
 q.shift=q.shift?n:0
 for(const x of [q.before,q.after]){
   x.fade=Math.round(x.fade*ratio)
   if(x.sound!=null)x.sound=Math.round(x.sound*ratio)
 }
}
