import {type Kinetic,validKinetic,emptyInk,newLayer,scaleInk} from './kinetic'
import {assert} from './model'
export type UserPack={name:string;len:number;rig:Kinetic}
const keys=new Set([...Object.keys(emptyInk()),'off'])
const layerKeys=new Set([...Object.keys(newLayer()),'off','times'])
const timeKeys=new Set(['at','value','ease'])
export const limitInk=256*1024
export function adaptRig(x:UserPack,n:number){
 const rig=scaleInk(x.rig,n/x.len)
 assert(validKinetic(rig),'所选动效无法按当前标题时长换算，请检查关键帧位置。')
 return rig
}
function clean(x:UserPack):UserPack{
 assert(x&&typeof x.name==='string'&&x.name.trim().length>0&&x.name.length<=30&&!/[\u0000-\u001f]/.test(x.name)&&Number.isInteger(x.len)&&x.len>0&&x.len<=1e9,'动效名称或时长无效')
 const effect=x.rig
 assert(validKinetic(effect)&&typeof effect.paint==='string'&&Object.keys(effect).every(k=>keys.has(k)),'逐字动效的参数格式不正确')
 for(const a of effect.stack){
    assert(Object.keys(a).every(k=>layerKeys.has(k))&&[a.driver,a.unit,a.order,a.ramp].every(v=>typeof v==='string'),'动画层格式错误')
    for(const t of a.times||[])assert(typeof t.ease==='string'&&Object.keys(t).every(k=>timeKeys.has(k)),'动画关键帧无效')
 }
 return {name:x.name.trim(),len:x.len,rig:effect}
}
export function writeInk(x:UserPack){
 const payload=JSON.stringify({format:'zxink',version:1,...clean(x)})
 assert(new TextEncoder().encode(payload).length<=limitInk,'动效文件超过 256 KB。')
 return payload
}
export function readInk(body:string){
 assert(body.length<=limitInk&&new TextEncoder().encode(body).length<=limitInk,'请选择 256 KB 以内的逐字动效文件')
 let x:UserPack&{format:string;version:number}
 try{x=JSON.parse(body.replace(/^\uFEFF/,''))}catch{throw Error('无法读取逐字动效文件。')}
 assert(x?.format==='zxink'&&x.version===1,'无法识别动效文件格式')
 return clean(x)
}
