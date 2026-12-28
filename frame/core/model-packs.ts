import catalog from '../assets/model-packs.json'
export type PackId=keyof typeof catalog
export type PackState=Record<PackId,boolean>
export const packKeys=Object.keys(catalog) as PackId[]
export const packs=packKeys.map(id=>({id,label:catalog[id].label,description:catalog[id].description,bytes:catalog[id].files.reduce((total,f)=>total+f.size,0)}))
export const packLabel=(id:PackId)=>catalog[id].label
export const withoutPack=(id:PackId)=>'未安装「'+packLabel(id)+'」。可在设置 → 模型与授权中添加对应的 .zxmodel 离线包。不会自动下载。'
export const labelEngine=(v:{modelReady?:boolean;engine:string})=>v.modelReady===false?'快速剪辑':v.engine==='fast'?'快速剪辑':'本机模型'
