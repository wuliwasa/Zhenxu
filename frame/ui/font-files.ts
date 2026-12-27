import {openFamily} from '../core/fonts'
import type {Program} from '../core/stage'
import {clearTypeMetrics} from '../core/path-type'

// Do not decode the CJK catalog at startup. Sample rows and path text only
// request the face they display, and only from the packaged checksum list.
const ready=new Map<string,Promise<FontFace>>()
export function loadFace(name:string,bold=false){
 const face=openFamily(name)
 if(!face)return
 const entry=face.files.find(row=>row.weight===(bold?700:400))||face.files[0]
 let pending=ready.get(entry.sha256)
 if(!pending){
   const font=new FontFace(face.family,'url("zxmedia://fonts/'+entry.sha256+'/face")',{weight:String(entry.weight),display:'swap'})
   document.fonts.add(font)
   pending=font.load()
   ready.set(entry.sha256,pending)
 }
 return pending
}

const artCache=new WeakMap<Program,Promise<void>|null>()
export function warmArt(d:Program){
 if(artCache.has(d))return artCache.get(d)
 const rows=d.layers.flatMap(x=>x.type==='shape'&&x.lettering&&openFamily(x.lettering.font)?[x.lettering]:[])
 if(!rows.length){artCache.set(d,null);return}
 const pending=Promise.all(rows.map(t=>loadFace(t.font,t.bold))).then(()=>{
   for(const t of rows)clearTypeMetrics(t)
   artCache.set(d,null)
 },e=>{artCache.set(d,null);throw e})
 artCache.set(d,pending)
 return pending
}
