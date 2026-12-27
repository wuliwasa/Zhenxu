
import {useSyncExternalStore} from 'react'
import {byDefault,byId,checkKeys,defaultKeys,profileText,readProfile,type KeyMap} from '../core/shortcuts'
const id='zx-shortcuts-v1'
const restore=()=>{try{return readProfile(localStorage[id])}catch{return defaultKeys()}}
let bindings=restore()
const asMap=(keys:KeyMap)=>new Map(Object.entries(keys).flatMap(([name,list])=>list.map(k=>[k,name] as const)))
let index=asMap(bindings)
const listeners=new Set<()=>void>()
const listen=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}}
const get=()=>bindings
export const useKeys=()=>useSyncExternalStore(listen,get)
export function saveKeys(input:KeyMap){
 const keys=checkKeys(input)
 localStorage[id]=profileText(keys)
 bindings=keys;index=asMap(keys);listeners.forEach(f=>f())
}
export const lookup=(key:string)=>index.get(key)
export const keyHint=(key:string,label='')=>{
 const a=byDefault.get(key)||(label&&byId.has('tool.'+label)?'tool.'+label:null)
 return a?bindings[a]?.[0]||'':key
}
export function useKeyTitle(text?:string){
 const parts=text?.match(/^(.+?)  (.+)$/),id=parts&&byDefault.get(parts[2])
 const keys=useSyncExternalStore(id?listen:noop,get)
 if(!id||!parts)return text
 const hint=keys[id]?.[0]
 return parts[1]+(hint?'  '+hint:'')
}
const noop=()=>()=>{}
