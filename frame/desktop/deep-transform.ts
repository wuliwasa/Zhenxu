import {type Clip} from '../core/model'
import {activeStabilizer,imageMatrix,sampler} from '../core/steady'
import {inverseForGL,quadAt} from '../core/pin'
import {posesAt} from '../core/shutter'
import {masterAlpha,masterStamp} from './depth'
/**
 * The ordinary perspective filter only accepts 8-bit pixels. For masters,
 * use inverse projective sampling on each 4:4:4:4 10-bit plane. Coordinates
 * are defined at texel centres, with a two-pixel border for interpolation.
 * The matrix is column-major and shared by all four planes.
 */
const n=(v:number)=>Number(v.toFixed(11)).toString()
function matrix(q:number[],w:number,h:number){
 const [a,d,g,b,e,j,c,f,k]=q,z=1.5
 // Map (X-z)/w, (Y-z)/h to source coordinates, then restore border.
 const A=a+z*g/w,B=(w*b+z*j)/h,C=w*c+z*k-z*(A+B)
 const D=(h*d+z*g)/w,E=e+z*j/h,F=h*f+z*k-z*(D+E)
 const G=g/w,H=j/h,K=k-z*(G+H)
 return [A,B,C,D,E,F,G,H,K].map(n)
}
function expressions(table:string[][]){
 // GEQ has independent registers per slice and per plane. Initialize on the
 // first pixel of each row so animated lookup cost is independent of width.
 const setup:string[]=[]
 const fields=table[0].map((_,i)=>{
    function branch(l:number,r:number):string{
      if(r-l<=1)return table[l][i]
      const m=(l+r)>>>1,u=branch(l,m),v=branch(m,r)
      return u===v?u:`if(lt(N,${m}),${u},${v})`
    }
    const token=branch(0,table.length)
    if(!token.startsWith('if('))return token
    setup.push(`st(${i},${token})`)
    return `ld(${i})`
 })
 const lin=(a:string,b:string,c:string)=>[a==='0'?'':a==='1'?'X':'X*'+a,b==='0'?'':b==='1'?'Y':'Y*'+b,c==='0'?'':c].filter(Boolean).join('+').replaceAll('+-','-')||'0'
 const [a,b,c,d,e,f,g,j,k]=fields
 const den=lin(g,j,k)
 const inv=den==='1'?'':`st(9,1/(${den}));`
 const at=(text:string)=>inv?`(${text})*ld(9)`:text
 const coord=at(lin(a,b,c))+','+at(lin(d,e,f))
 return (setup.length?`if(not(X),${setup.join(';')});`:'')+inv+`p(${coord})+0.5`
}
function warp(maps:number[][],w:number,h:number,pin:boolean){
 if(maps.every(t=>t.every((x,i)=>Math.abs(x-(i%4===0?1:0))<1e-12)))return []
 const expr=expressions(maps.map(q=>matrix(q,w,h)))
 const geq=['lum','cb','cr','a'].map(z=>z+"='"+expr+"'").join(':')
 // Transparent extension is only appropriate for pins. A stabilizer samples
 // the original edge colour at the boundary of its safe crop.
 const fx=['format='+masterAlpha,masterStamp]
 if(pin)fx.push('premultiply=inplace=1:planes=7')
 fx.push('pad=iw+4:ih+4:2:2:color=black@0')
 if(!pin)fx.push('fillborders=left=2:right=2:top=2:bottom=2:mode=smear')
 fx.push('geq='+geq+':interpolation=bilinear','crop=iw-4:ih-4:2:2:exact=1')
 if(pin)fx.push('unpremultiply=inplace=1:planes=7')
 return fx
}
export function deepSteady(c:Clip,w:number,h:number,base:number,count:number,fps:number){
 if(!activeStabilizer(c))return []
 const path=Array.from({length:count},(_,i)=>sampler(imageMatrix(c,base+i,fps)))
 const fx=warp(path,w,h,false)
 return fx.length?['scale=out_color_matrix=bt709:out_range=tv:flags=bicubic',...fx]:[]
}
export function deepPin(c:Clip,w:number,h:number,base:number,count:number,blur:boolean){
 const keys=c.pins
 if(!keys?.length)return []
 const staticQuad=keys.length===1||keys[0].f>=base+count||keys.at(-1)!.f<base
 const frames=staticQuad?[base]:Array.from({length:count},(_,i)=>blur?posesAt(c,base+i):[base+i]).flat()
 return warp(frames.map(f=>inverseForGL(quadAt(keys,f))),w,h,true)
}
