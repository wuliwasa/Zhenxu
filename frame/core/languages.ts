export const languages={zh:'简体中文',en:'英语',ja:'日语',ko:'韩语',fr:'法语',es:'西班牙语',de:'德语',ru:'俄语',it:'意大利语',pt:'葡萄牙语',th:'泰语',vi:'越南语'}
export type Lang=keyof typeof languages
export type TranslationPlan={to:Lang;dual:boolean;targetFirst:boolean;glossary?:string}
const specs:[RegExp,Lang][]=[
 [/(?:翻成|翻译成|翻译为|译为|译成|翻|译|转成|转为|改为)(?:成)?(?:简体)?中[文语]?|英中双语|英文转中/,'zh'],
 [/中英|英文|英语|译英|翻英/,'en'],[/日文|日语|中日|译日/,'ja'],[/韩文|韩语|中韩|译韩/,'ko'],
 [/西班牙|西语|中西双语/,'es'],[/俄语|俄文|中俄/,'ru'],[/法语|法文|中法/,'fr'],[/德语|德文|中德/,'de'],[/泰语|泰文|中泰/,'th'],
 [/意大利文|意大利语/,'it'],[/葡萄牙|葡语/,'pt'],[/越南文|越南语/,'vi'],[/简体中文|中文|汉语/,'zh']
]
export function translationRequest(text:string){
 if(/不(?:要|做|用|需|再)?(?:做)?(?:翻译|双语)|保留原文不翻/.test(text)||!/(双语|字幕.{0,18}(?:翻|译|转成|转换)|翻译|译成|译为|英译中|中译英|日译中|中译日|中英文字幕|中英字幕)/.test(text))return
 const to=specs.find(([r])=>r.test(text))?.[1]
 const dual=/双语|中英(?:文)?字幕|原文.{0,6}译文|保留原文|加上译文/.test(text)&&!/仅译文|只要译文|不要双语/.test(text)
 return {to,dual,targetFirst:/译文(?:放)?在(?:上|前)|先译文|英文在上/.test(text)}
}
