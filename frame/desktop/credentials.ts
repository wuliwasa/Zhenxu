import {safeStorage} from 'electron'
import fs,{promises as f} from 'node:fs'
import path from 'node:path'
import {atomic,cfg} from './system'
import {service,services,type Profiles} from '../core/connections'
import {type Prefs,assert} from '../core/model'
import {endpoint,type Chat} from '../agent/services'
const secretFile=(provider?:string)=>{
 const id=service(provider).id
 // 1.19 stored one generic encrypted credential. Keep it as the custom profile.
 return path.join(cfg.data,id==='custom'?'服务凭据.bin':'模型凭据/'+id+'.bin')
}
export function profiles(v:Prefs){
 const result:Profiles={}
 for(const s of services){
   const active=s.id===service(v.provider).id
   const row=active?v:v.profiles?.[s.id]
   if(row&&typeof row.url==='string'&&typeof row.model==='string')result[s.id]={url:row.url,model:row.model,hasKey:fs.existsSync(secretFile(s.id))}
 }
 return result
}
export async function saveProfile(prev:Prefs,v:Prefs,key:string,forget:boolean){
 const id=v.provider=service(v.provider).id
 const file=secretFile(id)
 if(v.url)endpoint(v.url,id)
 if(key){
   assert(!!v.url&&key.length<8192&&!/[\r\n]/.test(key),'请检查密钥和服务地址')
   assert(safeStorage.isEncryptionAvailable(),'当前系统无法安全保存密钥')
   await atomic(file,safeStorage.encryptString(JSON.stringify({origin:v.url,key})))
 }else if(forget||prev.profiles?.[id]?.url!==v.url&&fs.existsSync(file)){
   await f.unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e})
 }
 v.profiles=profiles({...v,profiles:prev.profiles})
 v.hasKey=!!v.profiles[id]?.hasKey
}
export function readConnection(input:{url:string;model:string;provider?:string;key?:string;forgetKey?:boolean},list=false):Chat{
 const provider=service(input.provider).id
 const url=String(input.url||'').trim().replace(/\/+$/,''),model=String(input.model||'').trim()
 assert(url&&(list||model)&&url.length<=1000&&model.length<=120,'请先填好模型地址和名称')
 endpoint(url,provider)
 let apiKey=String(input.key||'').trim()
 const file=secretFile(provider)
 if(!apiKey&&!input.forgetKey&&fs.existsSync(file)){
    let data
    try{data=JSON.parse(safeStorage.decryptString(fs.readFileSync(file)))}catch{throw Error('本机无法解密服务凭据，请重新填写密钥')}
    assert(data.origin===url,'地址已变更。请重新填写该服务的密钥，或移除已有密钥。')
    apiKey=data.key
 }
 assert(typeof apiKey==='string'&&apiKey.length<8192&&!/[\r\n]/.test(apiKey),'请检查服务密钥')
 return {url,model,apiKey,provider}
}
