import path from 'node:path'
import {promises as fs} from 'node:fs'
import {type Asset,type Project,assert} from '../core/model'
import {type Permission,grant} from '../core/access'
import {cfg,atomic,readJson,shortHash} from './system'

export const stamp=(a:Asset)=>shortHash(JSON.stringify([a.id,a.hash,a.path,a.size,a.stamp,a.kind,a.sequenceInfo,a.packedSHA]))
const key=(file:string,id:string)=>shortHash(JSON.stringify([path.resolve(file),id]))
const folder=()=>path.join(cfg.data,'工程授权')
type Saved={v:1;id:string;access:Permission;sources:string[]}
const location=(file:string,id:string)=>path.join(folder(),key(file,id)+'.json')
export async function forget(file:string,id:string){
 await fs.unlink(location(file,id)).catch(e=>{if(e.code!=='ENOENT')throw e})
}
export async function forgetAll(){
 const names=await fs.readdir(folder()).catch(e=>{if(e.code!=='ENOENT')throw e;return [] as string[]})
 for(const name of names)if(/^[a-f0-9]{24}\.json$/.test(name))await fs.unlink(path.join(folder(),name))
}
function selection(p:Project,v:Permission){
 const enabled=new Set(v.ids)
 return p.media.filter(a=>enabled.has(a.id)).map(stamp).sort()
}
export async function remember(file:string,p:Project,v:Permission){
 assert(!!file&&!!p.id,'工程未保存')
 if(!v.on||!v.remember)return forget(file,p.id)
 const access=grant(p,v)
 assert(access.ids.length===v.ids.length,'素材有变化，请重新选择授权范围')
 const saved:Saved={v:1,id:key(file,p.id),access,sources:selection(p,access)}
 await atomic(location(file,p.id),JSON.stringify(saved))
}
export async function recalled(file:string,p:Project){
 if(!file||!p.id)return
 const s=await readJson<Saved|undefined>(location(file,p.id),undefined)
 if(s?.v!==1||s.id!==key(file,p.id)||s.access?.on!==true||s.access.remember!==true||!Array.isArray(s.access.ids))return
 const access=grant(p,s.access)
 assert(access.ids.length===s.access.ids.length&&JSON.stringify(selection(p,access))===JSON.stringify(s.sources),'原工程的授权素材已移动、离线或变更，请重新选择。')
 return access
}

export type SendScope={epoch:number;host:string;model:string;provider:string;ids:string[];words:boolean;pictures:number;budget:number;reviewSource?:boolean}
export function sendScope(p:Project,epoch:number,c:{url:string;model:string;provider?:string},v:{ids:string[];sendText?:boolean;sendVision?:boolean;budget?:number;reviewSource?:boolean},frames:number):SendScope{
 const chosen=new Set(v.ids)
 const ids=p.media.filter(a=>chosen.has(a.id)&&!a.changed&&!a.offline).map(stamp)
 assert(ids.length>0&&ids.length===chosen.size,'所选素材不可用')
 return {epoch,host:c.url,model:c.model,provider:c.provider||'custom',ids,words:!!v.sendText,pictures:v.sendVision?frames:0,reviewSource:v.reviewSource===true,budget:Math.max(1,Math.min(12,Math.ceil(Number(v.budget)||4)))}
}
export function covers(prev:SendScope|undefined,x:SendScope){
 if(!prev||prev.epoch!==x.epoch||prev.host!==x.host||prev.model!==x.model||prev.provider!==x.provider||x.budget>prev.budget||x.pictures>prev.pictures||x.words&&!prev.words||x.reviewSource&&!prev.reviewSource)return false
 const known=new Set(prev.ids)
 return x.ids.every(id=>known.has(id))
}
