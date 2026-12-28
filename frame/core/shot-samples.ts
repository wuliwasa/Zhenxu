/** Cut hints come from measured luma differences, not a semantic or face classifier. */
export type Moment={seconds:number;change:number;light:number;hint:string}
export function sampleMoments(bytes:Uint8Array,from:number,to:number,hz:number,area:number,limit=9){
 const count=Math.floor(bytes.length/area),values:Moment[]=[]
 for(let i=0;i<count;i++){
   let light=0,change=0
   for(let j=0;j<area;j++){
     const k=i*area+j
     light+=bytes[k]
     if(i)change+=Math.abs(bytes[k]-bytes[k-area])
   }
   const seconds=Math.round((from+i/hz)*1000)/1000
   if(seconds<to)values.push({seconds,light:Math.round(light/area),change:Math.round(change/area*10)/10,hint:''})
 }
 if(!values.length)return []
 const n=values.length,sorted=values.map(v=>v.change).sort((a,b)=>a-b)
 const strong=Math.max(22,sorted[Math.floor(n*.5)]*3)
 const chosen=new Set<number>([0,n-1])
 const separation=Math.max(1,Math.round(n/(limit*2.6)))
 const events=values.map((v,i)=>i).filter(i=>i>0&&values[i].change>=strong).sort((a,b)=>values[b].change-values[a].change)
 for(const i of events){
   if(chosen.size>=Math.min(limit,6))break
   if([...chosen].every(j=>Math.abs(j-i)>=separation))chosen.add(i)
 }
 // Fill the largest hole, favouring motion and avoiding black/white frames within it.
 while(chosen.size<Math.min(n,limit)){
   const picks=[...chosen].sort((a,b)=>a-b)
   let best=-1,score=-1
   for(let k=1;k<picks.length;k++){
     const l=picks[k-1],r=picks[k]
     for(let i=l+1;i<r;i++){
       const v=values[i],gap=Math.min(i-l,r-i)
       const merit=gap*(1+Math.min(1,v.change/strong)*.55)*(v.light<12||v.light>246?.64:1)
       if(merit>score){score=merit;best=i}
     }
   }
   if(best<0)break
   chosen.add(best)
 }
 return [...chosen].sort((a,b)=>a-b).map(i=>{
   const v=values[i]
   const hint=v.light<12?'过暗待查':v.light>246?'高亮待查':i===0?'段首':i===n-1?'段尾':v.change>=strong?'突变待查':v.change<=1?'变化小':'动作候选'
   return {...v,hint}
 })
}
