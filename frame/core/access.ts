import type {Project} from './model'
/** The project file itself never carries permission to open the bridge. */
export type Permission={on:boolean;directOnly?:boolean;ids:string[];frames:boolean;words:boolean;edit:boolean;export:boolean;script?:boolean;remember?:boolean;imports?:boolean}
export const off=():Permission=>({on:false,edit:false,frames:false,export:false,words:false,script:false,remember:false,imports:false,ids:[]})
export function fullEdit(p:Project):Permission{
  return {on:true,edit:true,frames:true,export:true,words:true,script:true,directOnly:true,remember:true,imports:true,
    ids:p.media.filter(a=>!a.changed&&!a.offline).map(a=>a.id)}
}
export function grant(p:Project,v:Permission):Permission{
  if(v.on!==true)return off()
  const ids=new Set(Array.isArray(v.ids)?v.ids:[])
  return {on:true,directOnly:v.directOnly!==false,edit:v.edit===true,frames:v.frames===true,export:v.export===true,words:v.words===true,
     script:v.words===true&&v.script===true,remember:v.remember===true,imports:v.imports===true,
     ids:p.media.filter(a=>ids.has(a.id)&&!a.offline&&!a.changed).map(a=>a.id)}
}
