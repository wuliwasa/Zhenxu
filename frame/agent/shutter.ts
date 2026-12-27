
import {clamp,type Clip} from '../core/model'
import {type Shutter,shutter0} from '../core/shutter'
export function shutterPatch(c:Clip,text:string){
 const pattern=/(?:运动模糊|动态模糊|快门角度|运动拖影)/
 if(!pattern.test(text)||c.type!=='video')return
 const z=c.shutter||shutter0
 if(/(?:不|不要|别|停用|删除|取消|关闭|清除|移除|去掉)(?:用|加|做|启用|开启|添加)?(?:运动模糊|动态模糊|运动拖影)/.test(text))return {...z,off:true}
 const level=text.match(/(?:快门(?:角度|角)?|运动模糊|动态模糊)(?:设为|调到|为|到|角度|强度|\s)*(\d+)\s*(?:度|°)/)?.[1]
 const times=text.match(/(?:采样|取样)\s*(3|5|9|15)(?!\d)/)?.[1]||text.match(/(3|5|9|15)\s*次(?:采样|取样)/)?.[1]
 const angle=level?clamp(Number(level),1,360):/轻微|微弱/.test(text)?90:/强烈|重度/.test(text)?320:z.angle
 const samples=times?Number(times):/精细|高精度/.test(text)?15:z.samples
 const bias=/拖尾|后拖/.test(text)?-1:/前置/.test(text)?1:/居中/.test(text)?0:z.bias
 return {angle,bias,samples,off:false} as Shutter
}
