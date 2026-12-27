import {letterNames,letterLooks} from '../core/letter-presets'
export const titleMatch=/(?:标题|文字|片名|加一行字|片头字|大字)(?:为|是|叫|写|写上|内容|[:：]|\s)*[“「『"'‘]([^”」』"'’]+)[」』”"'’]/
export const explicit=/(?:逐字|逐词|逐行|标题|字幕|文字|片名)(?:的)?(?:动效|动画|特效)|动(?:态|效)(?:文字|字幕|标题|片名)/
export function hasAnimatedTitle(prompt:string){
 if(!titleMatch.test(prompt))return false
 const clean=prompt.replace(titleMatch,'标题')
 return explicit.test(clean)||letterNames.some(k=>clean.includes(letterLooks[k].name))
}
