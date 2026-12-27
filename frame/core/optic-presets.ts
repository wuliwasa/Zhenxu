import {freshEffect as fx,type Optic} from './optics'
const choose=(x:Optic,light:string,dark?:string)=>({...x,colors:dark?[light,dark]:[light]})
const pair=(name:string,description:string,...effects:Optic[])=>({name,description,effects})
export const opticSets=[
 pair('逆光清晨','柔化高光，从左上角透入金色日光。',fx('bloom',[56,62,74,39,70],48),fx('shafts',[40,60,65,62,12],29),fx('haze',[22,650,.15,10,63,70],44)),
 pair('蓝调夜景','冷色细光斑与微弱漫射辉光。',choose(fx('beam',[42,515,-2,84,3,29],41),'#569aff'),fx('bloom',[50,76,76,40,95],60),fx('chroma',[3,42,53],28)),
 pair('旧电影','胶片漏光、红色光晕与轻微片门偏移。',fx('halo',[65,12,67,53],60),fx('leak',[42,23,4,.21,45],48),fx('vintage',[27,21,18,14,6,20],32)),
 pair('追逐手持','小幅快速抖动、短方向拖影与去色反差。',fx('handheld',[9,12,1.1,5,3]),fx('streak',[11,17,66],23),fx('bleach',[48,41,68,2],46)),
 pair('水下折射','缓慢湍流、散射冷光和上下波动。',fx('wind',[19,175,.22,26,5]),fx('wave',[6,535,0,.19,0]),choose(fx('shafts',[38,64,64,45,18],44),'#6edaff')),
 pair('迷你街景','窄幅移轴焦平面，叠加细小星芒。',fx('focus',[32,27,-5,33,69]),fx('star',[90,52,11,82,3,24],47)),
 pair('彩色铅笔','淡彩底色，排线加暗边缘。',fx('toon',[7,1,65,90,48],58),fx('hatch',[6,-39,66,34,52],83)),
 pair('复古海报','双色套印和印刷网点。',choose(fx('dual',[42,61,12]),'#3c2344','#f5a561'),choose(fx('print',[9,28,60,0],41),'#3e1a30','#ffe5c9')),
 pair('监视器故障','短暂错行、彩色信号分离和条带扰动。',fx('tape',[54,33,12,34,.6],84),fx('broken',[83,23,36,34,12],57),fx('chroma',[13,45,48],66)),
 pair('幻境','紫色镜头光晕、雾和浅焦散景。',fx('iris',[31,33,36,7,21,72],75),choose(fx('haze',[42,550,.12,8,36,68],62),'#a996de','#ffa470'),choose(fx('flare',[39,164,38,23,3,24],67),'#d8c2ff','#ffc2b0'))
]
export type OpticSet=typeof opticSets[number]
