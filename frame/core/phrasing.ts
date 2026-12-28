export const closing=/[。！？!?…；;][”’」》）)]*$/u
const pause=/[，,、：:；;。！？!?…][”’」》）)]*$/u
export const open=/[（「《【“‘]$/u
export const tail=/^[，。、：；！？,.!?）”’》】]/u
export const digit=/[\d零〇一二三四五六七八九十百千万亿两]$/u
export const units=/^[\d年月日时分秒万千百亿点元个岁层公里米倍%％]/u
const continuity=/^(?:的|地|得|了|着|过|所|之|们|和|与|而|或|吗|呀|啊|吧|么|是|来着)/u
const breakAfter=/(?:把|被|将|从|到|对着|和|向|跟|给|这个|这样一|因为|这座|还有|于是|虽然|怎么|第|叫作|来自|如果|或者|原来|已经|一位|一条|一座|一下子|当时的|有个|这是|那是)$/u
export const speaker=/^(?:[-—·•]|[^，。？！…]{1,10}[：:])/u
export function boundaryCost(a:string,b:string,gap:number){
 const left=a.trimEnd(),right=b.trimStart()
 if(!left||!right)return 0
 if(tail.test(right)||open.test(left)||digit.test(left)&&units.test(right))return 19
 if(closing.test(left))return -12
 if(pause.test(left))return -6
 if(gap>=.34)return -4
 if(/(?:《[^》]*|“[^”]*|「[^」]*)$/.test(left))return 9
 if(continuity.test(right)||breakAfter.test(left))return 6
 if(/^(?:但是|可是|所以|后来|原来|这时|接着|不过|于是|然而|而且|然后|可你)/.test(right))return -2
 return gap>=.16?-1:0
}
