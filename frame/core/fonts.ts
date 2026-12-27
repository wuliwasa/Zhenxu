import catalog from '../assets/open-fonts/catalog.json'

/** Persist stable family names in projects. The translated labels and tags
 * are for discovery only. No project path or URL can enter the font loader. */
export const openFonts=catalog
export type OpenFamily=typeof openFonts[number]
const byFamily=new Map(openFonts.map(x=>[x.family,x]))
export const openFamily=(name?:string)=>name?byFamily.get(name):undefined
export function resolveFont(name:unknown){
 if(typeof name==='string'){
   const normalized=clean(name)
   const family=openFonts.find(x=>[x.family,x.label,...aliases[x.id]||[]].some(v=>clean(v)===normalized))
   if(family)return family.family
 }
 throw Error('请指定字库中的开源字体。使用 zx_styles 查看 fonts 列表。')
}
export const fontLabel=(name:string)=>openFamily(name)?.label||systemLabels.get(name)||name
export const openNames=Object.fromEntries(openFonts.map(x=>[x.family,x.label]))
export const systemLabels=new Map([
 ['Microsoft YaHei','微软雅黑'],['Microsoft YaHei UI','微软雅黑 UI'],['SimHei','黑体'],['SimSun','宋体'],
 ['KaiTi','楷体'],['FangSong','仿宋'],['Microsoft JhengHei','微软正黑体'],['Arial','Arial'],['Segoe UI','Segoe UI'],['Times New Roman','Times New Roman'],['Consolas','Consolas']
])
export const fontChoices=(value:string,extra:string[]=[])=>Array.from(new Set([...byFamily.keys(),...systemLabels.keys(),value,...extra])).map(x=>[x,fontLabel(x)] as [string,string])
const clean=(s:string)=>s.toLowerCase().replace(/[\s\-_·]+/g,'')
const aliases:Record<string,string[]>={sourcehansans:['思源黑'],sourcehanserif:['思源宋'],wenkai:['霞鹜','文楷','霞雾文楷'],mashanzheng:['马善政'],zhimangxing:['志莽行书'],longcang:['龙藏'],liujianmaocao:['流江毛笔','流江草体'],zcoolkuaile:['站酷快乐'],zcoolqingkehuangyou:['庆科黄油','站酷黄油'],zcoolxiaowei:['站酷小薇','站酷小微']}
export function matchFont(text:string){
 const query=clean(text)
 return openFonts.find(x=>[x.family,x.label,...aliases[x.id]||[]].some(v=>query.includes(clean(v))))
}
export function searchFont(family:string,text:string){
 const x=openFamily(family)
 return !text.trim()||clean([family,fontLabel(family),x?.kind,x?.tags,...aliases[x?.id||'']||[]].join(' ')).includes(clean(text))
}
