/** Detection and spatial tracking only. The editor never tries to establish a person's identity. */
const labels=/(?:人脸|面部|脸部|脸上|露脸|脸打|脸遮|脸做|脸加|脸都|人的脸|张脸)/
const actions=/(?:打上?码|马赛克|像素化|遮挡|遮住|遮黑|黑块|盖住|模糊|虚化|匿名化|打黑条)/
export function faceIntent(clean:string){
 const parts=clean.split(/[，,。！；;\n]/)
 const idx=parts.findIndex(x=>labels.test(x)&&actions.test(x))
 if(idx===-1)return
 const clause=parts[idx]+(/^\s*(?:强度|程度)/.test(parts[idx+1]??'')?' '+parts[idx+1]:'')
 const remove=/移除|取消|删掉|删除|清除|去掉|关闭/.test(clause)
 const kind=/遮黑|黑块|盖住|遮住|遮挡|打黑条/.test(clause)?'cover':/模糊|虚化/.test(clause)?'frost':'mosaic'
 const amt=clause.match(/(?:强度|程度|打码|模糊|马赛克|像素化|虚化)(?:设置|调到|调至|设为|为|到|至|\s)*(\d+)%/)?.[1]
 const specific=/(?:左侧|右侧|左边|右边|只遮其中|给其中|男生|女生|男士|女士|小孩|儿童|孩子|路人|除了|主角|配角|背景中|特定|某人|第\s*\d+\s*(?:个|张)人?脸)/.test(clause)&&!/(?:全部|所有|每[一张个]|全体)/.test(clause)
 return {clause,kind:kind as 'cover'|'frost'|'mosaic',remove,specific,amount:amt?Math.max(.05,Math.min(1,+amt/100)):kind==='cover'?1:.79}
}
export function unscopedEffects(clean:string){
 return clean.split(/([，,。！；;\n])/).map(x=>faceIntent(x)?x.replace(/(?:打上?码|马赛克|像素化|遮挡|遮住|遮黑|黑块|盖住|模糊|虚化|匿名化|打黑条)/g,''):x).join('')
}
