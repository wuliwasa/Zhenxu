import path from 'node:path'
import {statSync} from 'node:fs'
import {openFamily,openFonts} from '../core/fonts'
import type {Program} from '../core/stage'

const root=path.basename(__dirname)==='app.asar'?path.resolve(__dirname,'../fonts'):path.resolve(__dirname,'../../deps/fonts')
const all=new Map(openFonts.flatMap(x=>x.files.map(f=>[f.sha256,f] as const)))
export function fileForFont(sha:string){
 const file=all.get(sha)
 if(!file||!/^[a-z0-9-]+\.(otf|ttf)$/i.test(file.file))return
 const name=path.join(root,file.file)
 if(statSync(name,{throwIfNoEntry:false})?.size!==file.bytes)throw Error('字库文件缺失或损坏，请校验安装文件 · '+file.file)
 return name
}
const registered=new Set<string>()
export function useFamily(api:any,family:string,bold=false){
 const face=openFamily(family)
 if(!face)return family
 const entry=face.files.find(f=>f.weight===(bold?700:400))||face.files[0]
 // This Skia binding resolves two registrations with the same alias to the
 // last face on Windows. Keep the family in the project, alias only at draw time.
 const key='ZXFace'+entry.sha256.slice(0,18)
 if(!registered.has(key)){
    const file=fileForFont(entry.sha256)
    if(!file||!api.GlobalFonts.registerFromPath(file,key))throw Error('无法加载内置字体 · '+face.label)
    registered.add(key)
 }
 return key
}
// Called only on the private structured clone passed to a render worker.
export function prepareArtFonts(api:any,art:Program){
 for(const layer of art.layers){
   if(layer.type==='shape'&&layer.lettering){
     const t=layer.lettering
     t.font=useFamily(api,t.font,t.bold) as typeof t.font
   }
 }
}
