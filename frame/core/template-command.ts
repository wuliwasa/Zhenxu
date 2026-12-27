export const recipeNames:Record<string,string>={reel:'竖屏开场',trailer:'电影预告',portrait:'人物访谈',duel:'双画面对照',diary:'旅行手记',lecture:'旁白图解',chapter:'章节标题',cards:'产品画册'}
const aliases:Record<string,string>={'访谈':'portrait','人物采访':'portrait','片头':'chapter','章节片头':'chapter','产品展示':'cards','预告片':'trailer','旅行图文':'diary','对比':'duel','双画面':'duel','竖屏':'reel'}
const byName=new Map([...Object.entries(recipeNames).map(([key,name])=>[name,key] as const),...Object.entries(aliases)])
const replaceQuotes=(raw:string)=>raw.replace(/[「“『"‘']([^”」』"’'\n]*)[”」』"’']/g,'「」')
export type TemplateOrder={title:string;id?:string;repeat:boolean;ordered:boolean}
export function templateCommand(raw:string):TemplateOrder|undefined{
 if(!/模板|套版/.test(raw))return
 for(const line of raw.split(/[，,。；;！\n]/)){
    const compact=replaceQuotes(line)
    if(!/模板|套版/.test(compact)||/不要|不用|别用|不许|禁止|不能|不需要|不套|不使用|无需|不可|切勿|移除|取消|保存模板|另存为|存为模板/.test(compact))continue
    const q=line.match(/(?:套用|应用|采用|使用|选用|套|用|按|照|选择|调用|基于|根据|套版(?:到)?)[\s「“『"‘']*(?:本机|自存|本地|内置)?(?:的)?\s*(?:时间线)?模板\s*[为是:：]?\s*[「“『"‘']([^」”』"’'\n]{1,90})[」”』"’']/)
      ||line.match(/(?:套用|应用|采用|使用|选用|套|用|按|照|选择|调用|基于|根据)?\s*[「“『"‘']([^」”』"’'\n]{1,90})[」”』"’']\s*(?:的)?(?:时间线)?模板/)
      ||line.match(/^\s*(?:模板|套版)\s*[为是:：]?\s*[「“『"‘']([^」”』"’'\n]{1,90})[」”』"’']/)
    const known=[...byName.keys()].find(k=>compact.includes(k+'模板')||compact.includes('模板'+k)||compact.includes('套版'+k))
    const title=q?.[1].trim()||known
    if(!title)continue
    const clean=replaceQuotes(raw)
    return {title,id:byName.get(title),repeat:/允许(?:重复|复用)|可以(?:复用|重复)|不足.*(?:复用|重复)|重复使用|循环使用/.test(clean)&&!/不(?:要|能|得|允许)?(?:复用|重复)/.test(clean),ordered:/按(?:导入|选择|素材|原|文件)?顺序|顺序填/.test(clean)}
 }
}
