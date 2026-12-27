
export type Keyer={
 color:string;similarity:number;softness:number;enabled:boolean
 space?:'rgb'|'chroma'|'luma';samples?:string[];spill?:number;shift?:number;feather?:number;invert?:boolean;black?:number;white?:number
}
const validColor=(v:string)=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)
const between=(v:number,min=0,max=1)=>Number.isFinite(v)&&v>=min&&v<=max
export const validKeyer=(u:Keyer)=>!!u&&validColor(u.color)&&typeof u.enabled==='boolean'&&between(u.similarity,.01)&&between(u.softness)&&
 (!u.space||['rgb','chroma','luma'].includes(u.space))&&
 (!u.samples||Array.isArray(u.samples)&&u.samples.length<=5&&u.samples.every(validColor))&&
 (u.invert==null||typeof u.invert==='boolean')&&between(u.spill??0)&&between(u.shift??0,-8,8)&&between(u.feather??0,0,12)&&between(u.black??0)&&between(u.white??1)&&(u.white??1)-(u.black??0)>=.00999
export const greenKey:Keyer={color:'#00ff00',similarity:.24,softness:.13,enabled:true}
export const keyPresets:{name:string;settings:Keyer}[]=[
 {name:'绿幕',settings:{...greenKey,space:'chroma',similarity:.125,softness:.22,spill:.85,feather:.5}},
 {name:'蓝幕',settings:{...greenKey,space:'chroma',color:'#0000ff',similarity:.125,softness:.2,spill:.8,feather:.5}},
 {name:'黑底',settings:{...greenKey,space:'luma',color:'#000000',similarity:.04,softness:.28}},
 {name:'白底',settings:{...greenKey,space:'luma',color:'#ffffff',similarity:.1,softness:.14}}
]
export const KEY_SIZE=33
export function keyId(k:Keyer){
 const {shift,feather,...rest}=k
 return JSON.stringify(rest)
}
export function rgbKey(color:string){
 const x=parseInt(color.slice(1),16)
 const r=(x>>16)/255,g=(x>>8&255)/255,b=(x&255)/255
 const y=.2126*r+.7152*g+.0722*b
 const mean=(r+g+b)/3,u=b-y,v=r-y
 const d=Math.hypot(u,v),norm=Math.hypot(r-mean,g-mean,b-mean)||1
 return {r,g,b,y,u,v,d,nr:(r-mean)/norm,ng:(g-mean)/norm,nb:(b-mean)/norm}
}
const unit=(x:number)=>x<0?0:x>1?1:x
/**
 * Matte and despill are sampled together. Same grid and trilinear interpolation
 * on both GL and offline renderer, including shadowed and mixed screens.
 */
export function keyTable(k:Keyer){
 const n=KEY_SIZE,cells=new Uint8Array(n*n*n*4)
 const keys=[k.color,...(k.samples||[])].map(rgbKey)
 const soft=Math.max(.000001,k.softness),black=k.black||0,gain=1/Math.max(.01,(k.white??1)-black)
 const remove=k.space!=='luma'&&!k.invert?(k.spill||0):0
 let offset=0
 for(let z=0;z<n;z++)for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    let r=i/(n-1),g=j/(n-1),b=z/(n-1)
    let best=2,key=keys[0]
    const y=.2126*r+.7152*g+.0722*b,u=b-y,v=r-y
    const d=Math.sqrt(u*u+v*v)
    for(const q of keys){
      let score:number
      if(k.space==='luma')score=Math.abs(y-q.y)
      else if(k.space==='chroma'&&q.d>.05){
        // Angular distance for deep screen shadows, falling back to non-key
        // for neutral highlights and blacks. Small chroma deviations remain soft.
        const angular=Math.max(0,1-(u*q.u+v*q.v)/Math.max(d*q.d,.00001))
        const strength=unit(d/Math.max(.12,q.d*.24))
        score=unit(Math.sqrt(.5*angular)+.48*(1-strength))
      }else score=Math.sqrt(((r-q.r)**2+(g-q.g)**2+(b-q.b)**2)/3)
      if(score<best){best=score;key=q}
    }
    const a=unit((unit((best-k.similarity)/soft)-black)*gain)
    if(remove&&key.d>.035){
      const projection=Math.max(0,r*key.nr+g*key.ng+b*key.nb)
      const excess=r+g+b-Math.max(r,g,b)-Math.min(r,g,b)
      const gate=unit((Math.max(r,g,b)-excess)*15)
      const correction=remove*projection*gate*unit(1-(best-k.similarity-soft)/.22)
      // Remove screen chroma along the sampled direction. Avoid whitening dark edges.
      const desaturate=Math.max(0,key.nr,key.ng,key.nb)*correction*.52
      r=unit(r-key.nr*correction-desaturate);g=unit(g-key.ng*correction-desaturate);b=unit(b-key.nb*correction-desaturate)
    }
    cells[offset++]=Math.round(255*r);cells[offset++]=Math.round(g*255);cells[offset++]=Math.round(b*255);cells[offset++]=Math.round((k.invert?1-a:a)*255)
 }
 return cells
}
export const keyEdges=(k:Keyer,h:number)=>({radius:Math.sign(k.shift||0)*Math.round(Math.abs(k.shift||0)*h/1080),blur:(k.feather??0)*h/1080})
export function keyCubes(k:Keyer){
 const table=keyTable(k),row=['LUT_3D_SIZE '+KEY_SIZE],color=row.slice(),str=Array.from({length:256},(_,i)=>(i/255).toFixed(6))
 const use=!!k.spill&&!k.invert&&k.space!=='luma'
 for(let j=0;j<table.length;j+=4){
    const alpha=str[table[j+3]]
    row.push(alpha+' '+alpha+' '+alpha)
    if(use)color.push(str[table[j]]+' '+str[table[j+1]]+' '+str[table[j+2]])
 }
 return {matte:row.join('\n')+'\n',color:use?color.join('\n')+'\n':''}
}
