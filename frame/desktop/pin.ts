import {type Pin,homography,projectPoint} from '../core/pin'
const v=(n:number)=>Number(n.toFixed(7)).toString()
/** Transparent extension prevents clamped edge pixels outside the destination quad. */
export function pinFilters(pins:Pin[],w:number,h:number,base:number,count:number,full:boolean,tick?:string){
 const l=pins.findIndex(k=>k.f>=base-(tick?1:0)),r=pins.findIndex(k=>k.f>=base+count)
 const use=pins.slice(l<0?-1:Math.max(0,l-1),r<0?undefined:r+1)
 const points=use.map(k=>{
    const m=homography(k.q),a=2/w,b=2/h
    const ext=[[-a,-b],[1+a,-b],[-a,1+b],[1+a,1+b]]
    const safe=ext.every(([x,y])=>m[6]*x+m[7]*y+m[8]>.005)
    return ext.flatMap(([x,y])=>{
      const [i,j]=projectPoint(m,safe?x:Math.max(0,Math.min(1,x)),safe?y:Math.max(0,Math.min(1,y)))
      return [2+i*w,2+j*h]
    })
 })
 const expr=(idx:number)=>{
   let res=v(points.at(-1)![idx])
   for(let j=use.length-2;j>=0;j--){
      const k=use[j],right=use[j+1].f,at=k.f-base+1
      if(v(points[j][idx])===res)continue
      const t=tick?`(max(0,${tick}-${k.f})/${right-k.f})`:`(max(0,on-(${at}))/${right-k.f})`
      const e=k.ease,cur=points[j][idx],d=points[j+1][idx]-cur
      const u=e&&e!=='hold'?`(${t}*(${v(3*e[0])}+${t}*(${v(3*e[1]-6*e[0])}+${t}*${v(1+3*e[0]-3*e[1])})))`:t
      const left=e==='hold'||d===0?v(cur):`(${v(cur)}+${v(d)}*${u})`
      res=`if(lt(${tick||'on'},${tick?right:right-base+1}),${left},${res})`
   }
   return res
 }
 const args=points[0].map((_,i)=>`${i%2?'y':'x'}${i>>1}='${expr(i)}'`).join(':')
 return ['format=yuva444p','pad=iw+4:ih+4:2:2:color=black@0',`perspective=${args}:sense=destination:eval=${use.length>1?'frame':'init'}:interpolation=cubic`,`crop=${w}:${h}:2:2:exact=1`,full?'format=yuva444p':'format=yuva420p']
}
