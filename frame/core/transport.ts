/** Follow sample time. A single delayed animation callback need not throw
 * away a whole frame when the display offers a second refresh before the
 * next source frame. Keep the absolute clock and bound lag to one refresh
 * opportunity. A sustained stall must always fall back to real time. */
export function dueFrame(anchor:number,shown:number,fps:number,rate:number,seconds:number,refresh:number){
 const pos=Math.max(0,seconds)*fps*rate
 const frame=anchor+Math.trunc(pos)
 if(rate!==1&&rate!==-1||fps*refresh>.61)return frame
 const direction=Math.sign(rate)
 if((frame-shown)*direction!==2)return frame
 const behind=Math.abs(pos)-Math.floor(Math.abs(pos))
 if(behind+fps*refresh>.98)return frame
 return shown+direction
}
export function trackRefresh(previous:number,delta:number){
 return delta<.003||delta>.039?previous:delta<previous?previous*.72+delta*.28:previous*.945+delta*.055
}
