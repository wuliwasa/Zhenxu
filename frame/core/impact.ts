import {type Sequence, type Clip, end, clamp, assert} from './model'
import {freshEffect, type Optic, type LensKind, optical, validOptics} from './optics'

export const impactPresets=[
 {id:'shockwave',name:'冲击波',group:'冲击',seconds:.7,description:'从命中点向外推开一圈折射光波。'},
 {id:'thunder',name:'分叉雷电',group:'冲击',seconds:0.65,description:'闪电劈向命中点，支线随主干分叉。'},
 {id:'saber',name:'弧形刀光',group:'冲击',seconds:0.52,description:'橙金刀芒斜向掠过，带出火花。'},
 {id:'cutIce',name:'寒冰斩',group:'冲击',seconds:0.58,description:'蓝色刀锋反向扫过，伴随短促震动。'},
 {id:'circle',name:'星轨法阵',group:'能量',seconds:3,description:'内外双向转动的金色刻度与星形阵纹。'},
 {id:'gravity',name:'引力星环',group:'能量',seconds:2.6,description:'扭曲背景，冷光沿星环卷入。'},
 {id:'breakseal',name:'灵印解封',group:'能量',seconds:1.65,description:'青色阵纹放大，露出光心和上升的星屑。'},
 {id:'warp',name:'时空裂口',group:'能量',seconds:1.2,description:'扭曲、收束并消退的偏心引力场。'},
 {id:'chill',name:'冰霜震荡',group:'能量',seconds:1.1,description:'冰蓝色折射波伴随细小冰晶。'},
 {id:'ruby',name:'灼热脉冲',group:'能量',seconds:0.95,description:'深红光圈配合空气扰动。'},
 {id:'aura',name:'紫气升腾',group:'能量',seconds:3.2,description:'紫色光焰和轻雾向上升起。'},
 {id:'rain',name:'斜风密雨',group:'氛围',seconds:4.8,description:'远近三层雨线穿过冷色雨雾。'},
 {id:'drizzle',name:'暮色细雨',group:'氛围',seconds:5,description:'低密度细雨与街边余光。'},
 {id:'fly',name:'林间萤火',group:'氛围',seconds:4.5,description:'低饱和的黄绿光点浮动。'},
 {id:'evening',name:'日落余晖',group:'氛围',seconds:4,description:'斜向光束叠上琥珀色漏光。'},
 {id:'scan',name:'全息扫描',group:'风格',seconds:1.9,description:'青色扫描带划过主体，显出边线和网格。'},
 {id:'scanRed',name:'红外侦测',group:'风格',seconds:2.4,description:'反向扫描与双调色的红外图像。'},
 {id:'dream',name:'梦境失焦',group:'镜头',seconds:2.3,description:'由外缘渐次虚化，在主体周围形成柔光。'},
 {id:'stun',name:'眩晕回神',group:'镜头',seconds:1.4,description:'短暂的旋转拖影逐渐稳定，恢复清晰。'},
 {id:'rush',name:'疾速推进',group:'镜头',seconds:0.78,description:'先快后慢的径向推镜和速度线。'},
 {id:'mirror',name:'万象流转',group:'镜头',seconds:2.6,description:'折叠的棱镜里映出多个旋转画面。'},
 {id:'tide',name:'水面倒影',group:'镜头',seconds:3.1,description:'浅水波与横向微风扰动画面。'},
 {id:'retro',name:'怀旧胶片',group:'风格',seconds:4.5,description:'门片轻晃、细尘与琥珀色边光。'},
 {id:'drawing',name:'铅笔记忆',group:'风格',seconds:2.7,description:'线条和铅笔排线渐渐浮现。'},
 {id:'comic',name:'热血漫格',group:'风格',seconds:1.75,description:'赛璐璐色块、拱形速度线与印刷网点。'},
 {id:'punch',name:'重击震屏',group:'冲击',seconds:.47,description:'短促推拉、震动和边缘分色，适合落拳。'},
 {id:'speedlines',name:'漫画速度线',group:'冲击',seconds:.8,description:'运动线指向主体，保留中心的清晰画面。'},
 {id:'charge',name:'蓄力聚焦',group:'冲击',seconds:1.1,description:'速度线向内收紧，蓄力后迅速回落。'},
 {id:'rift',name:'故障冲击',group:'冲击',seconds:.4,description:'瞬间错位、彩边与信号撕裂。'},
 {id:'burst',name:'闪光爆发',group:'冲击',seconds:.6,description:'金色光核伴随热浪扩散，适合能量爆发。'},
 {id:'embers',name:'浮空余烬',group:'氛围',seconds:4,description:'暖色火星向上飘散，点亮战场暗部。'},
 {id:'glints',name:'星尘光斑',group:'氛围',seconds:5,description:'细小流光随景深交错，适合回忆和夜景。'},
 {id:'mist',name:'流动薄雾',group:'氛围',seconds:5,description:'冷雾在暗处缓缓流动，带一点柔光。'},
 {id:'rays',name:'晨曦光束',group:'氛围',seconds:4,description:'从左上逆光位置透出斜向暖光。'},
 {id:'snow',name:'冰蓝星雪',group:'氛围',seconds:5,description:'冰蓝微光顺风飘落，叠加薄薄的寒雾。'},
 {id:'inferno',name:'烈焰风暴',group:'氛围',seconds:3,description:'高密度余烬卷起，暖光由画面边缘渗入。'}
] as const
export type ImpactPreset=typeof impactPresets[number]
export type ImpactId=ImpactPreset['id']
export type ImpactOptions={seconds?:number;strength?:number;x?:number;y?:number}
export function impactEffects(kind:ImpactId,len:number,fps:number,opts:ImpactOptions={}):Optic[]{
 const seconds=clamp(len/fps,.05,30)
 const make=(id:LensKind,v?:number[],mix=100,colors?:string[])=>{
   const fx=freshEffect(id,v,mix)
   if(colors)fx.colors=colors
   return fx
 }
 // Percent envelope points are converted once at insertion. Cuts keep the original time origin.
 const animate=(fx:Optic,i:number,points:[number,number][])=>{
   if(len<3)return fx
   const m=new Map<number,number>()
   for(const [at,value] of points)m.set(Math.round(at*(len-1)),value)
   fx.keys={...fx.keys,[i]:[...m].map(([f,v])=>({f,v}))}
   return fx
 }
 const decay=(fx:Optic)=>animate(fx,0,[[0,fx.v[0]],[.28,fx.v[0]*.54],[.65,fx.v[0]*.16],[1,0]])
 const drift=(fx:Optic)=>{
   const ramp=Math.min(.21,.33/seconds)
   return animate(fx,0,[[0,0],[ramp,fx.v[0]],[1-ramp,fx.v[0]],[1,0]])
 }
 const center=(fx:Optic,x:number,y:number)=>{fx.v[1]=x;fx.v[2]=y;return fx}
 const transient=(kind:'arcBolt'|'blade'|'shockwave',v?:number[],colors?:string[])=>{
   const fx=make(kind,v,100,colors);fx.v[4]=seconds;return fx
 }
 let stack:Optic[]
 switch(kind){
 case 'shockwave':{
   const wave=make('shockwave')
   wave.v[4]=seconds
   stack=[wave];break
 }
 case 'thunder':stack=[transient('arcBolt'),decay(make('handheld',[9,7,.52,11,3],48))];break
 case 'saber':stack=[transient('blade')];break
 case 'cutIce':stack=[transient('blade',[130,seconds,12,-148,-23,74],['#459cff','#c9fff4']),decay(make('handheld',[13,8,.6,11,4],65))];break
 case 'circle':stack=[drift(make('seal'))];break
 case 'gravity':stack=[drift(make('portal'))];break
 case 'breakseal':stack=[
    animate(animate(make('seal',[135,41,-1.02,8,46,78],100,['#23c39a','#d0fff7']),4,[[0,9],[.41,37],[.67,33],[1,72]]),0,[[0,0],[.27,95],[.69,100],[1,0]]),
    drift(make('glints',[78,46,80,-1.37,65,69],83,['#64ffe4','#faffdc']))];break
 case 'warp':stack=[animate(drift(make('portal',[138,28,-1.17,84,91,44],96,['#b54cff','#edd6ff'])),4,[[0,48],[.72,25],[1,5]]),drift(make('chroma',[21,66,46],74))];break
 case 'chill':stack=[transient('shockwave',[98,seconds,121,19,78,21],['#548dff','#c7f7ff']),drift(make('glints',[102,73,64,.82,34,67],80,['#c3e9ff','#ecfdff']))];break
 case 'ruby':stack=[transient('shockwave',[122,seconds,86,46,82,16],['#ff381e','#ff9e57']),decay(make('wind',[15,361,1.5,69,-8],54))];break
 case 'aura':stack=[drift(make('embers',[85,68,116,1,-86,54],84,['#ae59f7','#f1ccff'])),drift(make('haze',[54,390,.5,92,39,62],69,['#8119b8','#d660e9']))];break
 case 'rain':stack=[drift(make('rainfall'))];break
 case 'drizzle':stack=[drift(make('rainfall',[65,41,46,-9,.56,14],84,['#7f9bb6','#f2f0e3'])),drift(center(make('leak',[55,31,7,.14,24],38,['#ffa147','#bc6237']),92,33))];break
 case 'fly':stack=[drift(make('glints',[96,33,126,.32,-62,91],82,['#9bc552','#ffed8d']))];break
 case 'evening':stack=[drift(center(make('shafts',[124,51,42,71,41],63,['#ffa75d']),86,33)),drift(center(make('leak',[87,29,-6,.19,22],73,['#ff6441','#f7c15b']),98,12))];break
 case 'scan':stack=[drift(make('scanner'))];break
 case 'scanRed':stack=[drift(make('dual',[48,58,7],56,['#211139','#ffde83'])),drift(make('scanner',[137,-.42,90,39,84,57],100,['#ff3a27','#ffefc8']))];break
 case 'dream':stack=[drift(make('iris',[26,36,41,7,21,78],74)),drift(make('bloom',[67,74,62,58,77],72,['#ede1f8']))];break
 case 'stun':stack=[decay(make('spin',[17,11,25,47],89)),decay(make('chroma',[22,53,26],62))];break
 case 'rush':stack=[animate(make('dive',[31,16,27,57],82),0,[[0,0],[.29,95],[.78,34],[1,0]]),drift(make('speedlines',[82,162,38,28,2,4],67))];break
 case 'mirror':stack=[drift(make('crystal',[8,33,114,.13],100))];break
 case 'tide':stack=[drift(make('ripple',[9,135,.54,39,7],82)),drift(make('wave',[11,277,87,.21,36],65))];break
 case 'retro':stack=[drift(make('vintage',[79,17,28,34,14,15],78)),drift(make('leak',[67,19,17,.28,55],52))];break
 case 'drawing':stack=[drift(make('hatch',[9,-38,84,12],92)),drift(make('ink',[1.3,32,0,22],48))];break
 case 'comic':stack=[drift(make('toon',[6,1.4,59,138,15],83)),drift(make('print',[8,28,48,48],39)),drift(make('speedlines',[64,158,21,27,.97,3],73,['#fff5ee','#f4d391']))];break
 case 'punch':stack=[decay(make('dive',[19,8,24,64],83)),decay(make('handheld',[34,24,1.8,14,6])),decay(make('chroma',[18,45,68],65))];break
 case 'speedlines':stack=[animate(make('speedlines'),0,[[0,76],[.13,100],[.62,93],[1,0]])];break
 case 'charge':stack=[
    animate(animate(make('speedlines',[115,212,42,32,-1.65,0],92,['#faf9ff','#a49bff']),5,[[0,50],[.87,13],[1,32]]),0,[[0,0],[.7,83],[.9,100],[1,0]]),
    animate(make('dive',[-22,12,24,60],64),0,[[0,0],[.84,72],[1,0]])];break
 case 'rift':stack=[decay(make('broken',[96,38,31,38,22],91)),decay(make('chroma',[27,45,46],78))];break
 case 'burst':stack=[make('shockwave',[135,seconds,117,44,88,35],94,['#ff9e40','#fff5bd']),decay(center(make('flare',[130,228,18,44,0,36],90,['#ffeac0','#ff9f49']),50,50))];break
 case 'embers':case 'glints':stack=[drift(make(kind))];break
 case 'mist':stack=[drift(make('haze',[56,670,.16,14,33,73],78,['#a0bed9','#d9e4ff'])),drift(make('bloom',[45,49,61,35,64],32))];break
 case 'rays':stack=[drift(center(make('shafts',[138,72,53,61,20],83),22,12)),drift(center(make('flare',[48,206,34,17,-12,30],66),22,12))];break
 case 'snow':stack=[drift(make('glints',[102,78,102,.85,76,44],90,['#e8fbff','#a0d7ff'])),drift(make('haze',[43,572,.22,26,39,73],50,['#acd7fb','#cee8ff']))];break
 case 'inferno':stack=[drift(make('embers',[145,93,137,2.35,-58,79],100,['#ff9b31','#ffeb95'])),drift(center(make('leak',[74,19,22,.66,41],56),6,90))];break
 default:throw Error('没有找到这个特效')
 }
 const strength=(opts.strength??100)/100
 for(const x of stack){
    if(optical[x.kind].pos){if(opts.x!=null)x.v[1]=opts.x;if(opts.y!=null)x.v[2]=opts.y}
    x.v[0]*=strength
    for(const k of x.keys?.[0]||[])k.v*=strength
 }
 assert(validOptics(stack,len),'特效参数超出范围')
 return stack
}
// A compound, a still or the main picture can supply the image. Stop at the first real gap.
export function coveredUntil(s:Sequence,from:number){
 let stop=from
 const shots:Clip[]=[]
 for(const t of s.tracks)if(!t.hidden&&t.type==='video')for(const c of t.clips)if(!c.hidden&&!c.adjustment&&end(c)>from)shots.push(c)
 shots.sort((a,b)=>a.start-b.start)
 for(const c of shots){if(c.start>stop)break;stop=Math.max(stop,end(c))}
 return stop
}
export function impactOp(s:Sequence,kind:ImpactId,start:number,opts:ImpactOptions={}){
 const spec=impactPresets.find(k=>k.id===kind)
 assert(spec&&Number.isSafeInteger(start)&&start>=0,'特效名称或起始帧不正确')
 const seconds=opts.seconds??spec.seconds
 assert(Number.isFinite(seconds)&&seconds>=.1&&seconds<=30,'特效时长请设为 0.1 到 30 秒')
 for(const v of [opts.strength,opts.x,opts.y])assert(v==null||Number.isFinite(v)&&v>=0&&v<=100,'强度和中心位置请使用 0 到 100 的数值')
 const len=Math.min(Math.round(seconds*s.fps),coveredUntil(s,start)-start)
 assert(len>=2,'请把播放头移到有画面的位置，至少留出两帧')
 const optics=impactEffects(kind,len,s.fps,opts)
 return {op:'adjustment' as const,impactLane:true,start,len,patch:{name:spec.name,color:spec.group==='冲击'?'#ad6245':'#42779a',optics}}
}
