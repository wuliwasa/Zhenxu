import {clamp,easing,sliceEase,type Ease} from './model'
export type Knob=[label:string,value:number,min:number,max:number,unit:string,step:number]
const dial=(name:string,v:number=50,min=0,max=100,unit='%',step=1):Knob=>[name,v,min,max,unit,step]
const length=(v:number,max=360,label='长度')=>dial(label,v,0,max,'px',max<=16?.1:1)
const angle=(v=0)=>dial('方向',v,-360,360,'°')
const count=(name:string,v:number,min:number,max:number)=>dial(name,v,min,max,'')
const rate=(v:number)=>dial('速度',v,-5,5,'×',.05)
const scale=(v:number,max=800)=>dial('尺度',v,2,max,'px')
const power=(v=50)=>dial('强度',v,0,200)
const cutoff=(v=70)=>dial('亮部阈值',v)
const soft=(v=35)=>dial('柔和度',v,1)
const item=(group:string,label:string,description:string,dials:Knob[],options:{colors?:string[];pos?:[number,number];mix?:number;motion?:boolean}={})=>({group,label,description,dials,...options})
const azure='#81c4ff',gold='#ffb768'
const motes=(direction:number)=>[power(100),dial('密度',55),dial('尺寸',100,5,400),rate(1),dial('风向',direction,-360,360,'°'),dial('辉光',60)]
export const optical={
  bloom:item('光线','高光辉光','在高光周围铺开柔和的光，保留阴影层次。',[power(68),length(46,240,'半径'),cutoff(62),soft(),dial('原色',82)],{colors:['#ffe9bf']}),
  halo:item('光线','胶片光晕','让明暗交界处泛出暖色漏光。',[power(90),length(15,90,'半径'),cutoff(63),dial('红边',48)],{colors:['#ff6434']}),
  beam:item('光线','变形宽银幕光斑','高光拉成细长的彩色眩光。',[power(92),length(440,1600),angle(0),cutoff(65),length(4,36,'厚度'),dial('色散',20)],{colors:[azure]}),
  star:item('光线','星芒','从高亮细节引出成组的衍射光线。',[power(155),length(106,620),angle(17),cutoff(74),count('光轴',3,2,6),dial('色散',36)],{colors:['#fff1cb']}),
  shafts:item('光线','体积光','从指定光源向外采样，受画面明暗遮挡。',[power(88),dial('伸展',62),cutoff(52),dial('衰减',53),dial('原色',25)],{colors:['#ffdd99'],pos:[34,14]}),
  flare:item('光线','镜头耀斑','拖动光源，观察透镜鬼影与光环的反向位移。',[power(67),length(145,720,'光源半径'),dial('鬼影',56),dial('条纹',55),angle(-5),dial('光环',35)],{colors:['#fff0c8',azure],pos:[28,24]}),
  leak:item('光线','漏光','在边缘引入随时间漂移的多色光雾。',[power(77),dial('范围',42),angle(5),rate(.4),dial('纹理',34)],{colors:['#ff571f','#ffcd78'],pos:[5,50],motion:true}),
  haze:item('光线','雾气','多层流动噪声和逆光叠加，暗处保留轮廓。',[power(51),scale(510,1800),rate(.22),angle(8),dial('遮挡',35),dial('光照',64)],{colors:['#cee0ec',gold],pos:[58,26],motion:true}),
  focus:item('镜头','移轴虚化','保留一条清晰焦平面，远处逐渐失焦。',[length(21,96,'模糊半径'),dial('清晰范围',24),angle(0),soft(33),dial('光斑',67)],{pos:[50,55]}),
  iris:item('镜头','光圈散景','焦点外按距离模拟多边形光圈与高光散景。',[length(19,96,'光圈半径'),dial('清晰范围',26),soft(33),count('叶片',6,3,12),angle(0),dial('光斑',66)],{pos:[50,50]}),
  streak:item('镜头','方向模糊','沿指定角度均匀拖影。',[length(36,320),angle(28),dial('收束',31)]),
  dive:item('镜头','放射模糊','朝焦点推拉，适合转场和速度变化。',[dial('距离',16,-100,100),dial('内圈',6),soft(18),dial('尾部衰减',70)],{pos:[50,50]}),
  spin:item('镜头','旋转模糊','围绕中心沿圆弧采样。',[dial('角度',13,-90,90,'°',.5),dial('内圈',12),soft(16),dial('尾部衰减',40)],{pos:[50,50]}),
  chroma:item('镜头','棱镜分色','按镜心距离折射光谱，边缘带彩色散射。',[length(14,100,'偏移'),dial('曲率',44),dial('锐利度',38)],{pos:[50,50]}),
  handheld:item('镜头','手持抖动','连续噪声驱动水平、垂直和滚转，镜边镜像填补。',[length(15,160,'横移'),length(8,160,'纵移'),dial('滚转',1.4,0,14,'°',.1),dial('频率',3,.05,25,'Hz',.05),dial('放大',4,0,40)],{motion:true}),
  swirl:item('扭曲','漩涡','围绕中心旋转变形，控制影响半径。',[dial('旋转',98,-720,720,'°'),length(610,2300,'半径'),soft(53)],{pos:[50,50]}),
  ripple:item('扭曲','水波纹','从中心扩散同心波纹。',[length(12,156,'波幅'),scale(100),rate(1),dial('衰减',40),angle()],{pos:[50,50],motion:true}),
  wind:item('扭曲','湍流置换','多尺度噪声连续扰动画面。',[length(33,320,'位移'),scale(160,1600),rate(.6),dial('细节',37),angle(0)],{motion:true}),
  wave:item('扭曲','波浪变形','沿一个方向产生偏移，控制波长和相位。',[length(31,320,'波幅'),scale(260,1800),angle(7),rate(.42),dial('相位',0,0,360,'°')],{motion:true}),
  crystal:item('扭曲','万花筒','按扇形镜像折叠，可用中心和角度做动画。',[count('分区',7,2,32),angle(0),dial('尺寸',95,10,350),rate(0)],{pos:[50,50],motion:true}),
  bulge:item('扭曲','局部放大镜','球面放大或内凹，边缘渐变到原像。',[dial('放大',74,-90,250),length(410,2400,'半径'),soft(66)],{pos:[50,50]}),
  broken:item('风格','信号错位','水平切片随机偏移，叠加局部颜色错位。',[length(54,440,'错位'),dial('密度',31),scale(34,300),dial('色差',33),dial('更新',9,1,60,'Hz')],{motion:true}),
  tape:item('风格','模拟磁带','逐行漂移、带噪与色度拖尾。',[power(70),dial('错行',31),dial('雪花',12),dial('色溢',51),rate(.55)],{motion:true}),
  dual:item('风格','双色映射','用两种颜色重绘亮暗层次。',[dial('中间调',50),dial('反差',40),dial('保留原色',4)],{colors:['#19214b','#ffe5a3']}),
  ink:item('风格','描线','从明暗和色彩边缘提取轮廓。',[length(1.6,12,'粗细'),dial('阈值',24,1),dial('原色',0),dial('柔和度',22)],{colors:['#18171b','#eee9db']}),
  toon:item('风格','赛璐璐','分组明暗，压平小色差并勾出暗线。',[count('明暗阶数',5,2,20),length(1.4,9,'线宽'),dial('线条',76),dial('饱和',116,0,200),dial('平滑',35)],{colors:['#17111c']}),
  print:item('风格','印刷网点','按亮度铺设圆形网点，控制方向和网距。',[scale(12,160),angle(25),dial('网点',55),dial('原色',0)],{colors:['#122033','#eed7ae']}),
  hatch:item('风格','铅笔排线','叠加不同角度的线条，暗处自动加密。',[scale(8,48),angle(-33),dial('线条',52),dial('纸纹',28),dial('原色',6)],{colors:['#272431','#f1efe3']}),
  bleach:item('风格','漂白旁路','叠加银色反差，降低颜色浓度。',[power(55),dial('褪色',55),dial('保留高光',50),dial('黑位',4,0,25)]),
  vintage:item('风格','旧放映机','片门漂移、闪烁、划痕与灰尘随时间变化。',[dial('做旧',72),dial('闪动',22),dial('划痕',32),dial('灰尘',37),dial('抖动',12),dial('更新',18,2,30,'Hz')],{colors:['#ffde99'],motion:true}),
  shockwave:item('动感','冲击波','从击中点爆发一次，波前折射、色散与余辉逐渐消退。拖动中心对准落点。',[power(100),dial('持续时间',.7,.05,30,'s',.01),dial('扩散半径',95,10,300),length(30,160,'折射'),dial('辉光',65),dial('色散',28)],{colors:['#6adeff','#eafaff'],pos:[50,50],motion:true}),
  speedlines:item('动感','漫画速度线','围绕焦点抽出长短交错的放射线，留出主体轮廓。',[power(85),count('线数',180,24,480),dial('留白',23),dial('线宽',40),rate(1),angle()],{colors:['#e7faff','#81aeef'],pos:[50,50],motion:true}),
  embers:item('动感','浮空余烬','多层火星随热流翻滚升起，较近的火星拖出亮尾。',motes(-74),{colors:['#ff5b19','#ffda76'],pos:[50,50],motion:true}),
  glints:item('动感','星尘光斑','微光随风轻移，远处的星芒和近处的散景交替闪烁。',motes(-110),{colors:['#8dd9ff','#fff1c4'],pos:[50,50],motion:true}),
  arcBolt:item('动感','分叉雷电','蓝白电弧从画外落向指定位置，主干和支线独立闪动。',[power(108),dial('持续时间',.65,.05,30,'s',.01),length(2.8,24,'线宽'),angle(-103),dial('分叉',60),dial('辉光',82)],{colors:['#558aff','#d4f5ff'],pos:[52,62],motion:true}),
  seal:item('动感','星轨法阵','内外环反向转动，细分刻度沿光环亮起。',[power(115),dial('半径',31,3,140),rate(.67),count('星角',6,3,12),dial('透视',22,0,82),dial('辉光',55)],{colors:['#e88127','#fff2ae'],pos:[50,51],motion:true}),
  rainfall:item('动感','斜风密雨','三层景深的雨线以不同速度穿过画面。',[power(85),dial('密度',59),length(85,350),angle(17),rate(1.1),dial('雨雾',36)],{colors:['#a3bddb','#e9f7ff'],motion:true}),
  blade:item('动感','弧形刀光','带有弯曲轨迹的亮刃扫过画面，尾焰向两侧分散。',[power(115),dial('持续时间',.52,.05,30,'s',.01),length(10,110,'刃宽'),angle(-24),dial('弯曲',21,-100,100),dial('飞溅',58)],{colors:['#ff7932','#fff7ca'],pos:[50,50],motion:true}),
  scanner:item('动感','全息扫描','扫描带扫过时显出边缘与稀疏的栅格。',[power(100),rate(.52),angle(0),dial('宽度',27,2,90),dial('线条',65),dial('网格',38)],{colors:['#17b8d0','#86ffff'],pos:[50,50],motion:true}),
  portal:item('动感','引力星环','沿旋转的光环偏折背景，星屑卷入中心。',[power(105),dial('半径',31,5,135),rate(.52),dial('扭曲',53),dial('光流',61),dial('辉光',64)],{colors:['#615afa','#9edcff'],pos:[50,50],motion:true})
}
export type LensKind=keyof typeof optical
export const bank=Object.keys(optical) as LensKind[]

export type OptKey={f:number;v:number;ease?:Ease}
export type Optic={kind:LensKind;v:number[];colors:string[];at:number;fixed?:boolean;off?:boolean;local?:0|1|2|-1|-2;keys?:Record<number,OptKey[]>}
export const opticalLimit=10
const xy=(name:string,v:number)=>dial(name,v,-100,200,'%',.1)
export function controls(kind:LensKind){
 const item=optical[kind]
 return [dial('混合',item.mix??100),xy('中心 X',item.pos?.[0]??50),xy('中心 Y',item.pos?.[1]??50),...item.dials,xy('区域 X',50),xy('区域 Y',50),dial('宽度',52,.1,300,'%',.1),dial('高度',52,.1,300,'%',.1),dial('区域旋转',0,-360,360,'°'),dial('羽化',38)]
}
const allDials=Object.fromEntries(bank.map(k=>[k,controls(k)])) as Record<LensKind,Knob[]>
export function freshEffect(kind:LensKind,values?:number[],mix=100):Optic{
 const v=allDials[kind].map(a=>a[1])
 v[0]=mix
 values?.forEach((x,i)=>{v[i+3]=x})
 return {kind,v,colors:[...(optical[kind].colors||[])],at:0}
}
export const hasOptics=(c:{optics?:Optic[]})=>!!c.optics?.some(x=>!x.off&&(x.v[0]>0||x.keys?.[0]?.length))
export const wheel=(name:LensKind,index:number)=>allDials[name][index]
export function validOptics(a:Optic[]|undefined,len:number){
 if(a==null)return true
 if(!Array.isArray(a)||a.length>opticalLimit)return false
 let total=0
 for(const fx of a){
    if(!fx||typeof fx.kind!=='string'||!Object.hasOwn(optical,fx.kind)||!Number.isFinite(fx.at)||Math.abs(fx.at)>1e9||fx.fixed!=null&&typeof fx.fixed!=='boolean'||fx.off!=null&&typeof fx.off!=='boolean'||fx.local!=null&&![-2,-1,0,1,2].includes(fx.local))return false
    const knobs=allDials[fx.kind]
    const allowed=(v:number,i:number)=>Number.isFinite(v)&&knobs[i]&&v>=knobs[i][2]&&v<=knobs[i][3]
    if(!Array.isArray(fx.v)||fx.v.length!==knobs.length||!knobs.every((_,i)=>allowed(fx.v[i],i))||!Array.isArray(fx.colors)||fx.colors.length!==(optical[fx.kind].colors?.length||0)||!fx.colors.every(c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c)))return false
    if(fx.keys==null)continue
    if(Array.isArray(fx.keys)||typeof fx.keys!=='object')return false
    for(const [id,keys] of Object.entries(fx.keys)){
       if(!/^(?:0|[1-9]\d?)$/.test(id)||!knobs[+id]||!Array.isArray(keys)||keys.length>1500||(total+=keys.length)>20000)return false
       for(const [i,k] of keys.entries()){
         if(!k||!Number.isInteger(k.f)||k.f<0||k.f>=len||(i&&keys[i-1].f>=k.f)||!allowed(k.v,+id))return false
         if(k.ease!=null&&k.ease!=='hold'&&!(Array.isArray(k.ease)&&k.ease.length===2&&k.ease.every(n=>Number.isFinite(n)&&n>=0&&n<=1)))return false
       }
    }
 }
 return true
}
function after(list:OptKey[],f:number){
 let lo=0,hi=list.length
 while(lo<hi){const m=(lo+hi)>>>1;if(list[m].f<=f)lo=m+1;else hi=m}
 return lo
}
export function lensAt(x:Optic,i:number,f:number){
 const nodes=x.keys?.[i]
 if(!nodes?.length)return x.v[i]
 const j=after(nodes,f)
 if(!j)return nodes[0].v
 if(j===nodes.length)return nodes[j-1].v
 const l=nodes[j-1],r=nodes[j]
 return l.v+(r.v-l.v)*easing(l.ease,(f-l.f)/(r.f-l.f))
}
export function valuesAt(x:Optic,f:number){return x.v.map((v,i)=>x.keys?.[i]?.length?lensAt(x,i,f):v)}
export function lensPoint(x:Optic,i:number,f:number,v:number,record=false):Optic{
 const list=x.keys?.[i]||[],d=allDials[x.kind][i]
 v=clamp(v,d[2],d[3])
 if(list.length===0&&!record){
   const a=x.v.slice();a[i]=v;return {...x,v:a}
 }
 const j=after(list,f),left=list[j-1],right=list[j]
 const keys=list.slice()
 if(left?.f===f)keys[j-1]={...left,v}
 else {
    const k:OptKey={f,v}
    if(left?.ease&&right){
       const t=(f-left.f)/(right.f-left.f)
       keys[j-1]={...left,ease:sliceEase(left.ease,0,t)}
       k.ease=sliceEase(left.ease,t,1)
    }
    keys.splice(j,0,k)
 }
 return {...x,keys:{...x.keys,[i]:keys}}
}
export function removeLensPoint(x:Optic,i:number,f:number){
 const keys={...x.keys},v=x.v.slice()
 v[i]=lensAt(x,i,f)
 keys[i]=(keys[i]||[]).filter(q=>q.f!==f)
 if(!keys[i].length)delete keys[i]
 return {...x,keys,v}
}
export function cutOptics(fx:Optic[],delta:number,len:number){
 const last=delta+len-1
 return fx.map(x=>{
   const changed:Optic={...x,at:x.fixed?x.at:x.at+delta}
   if(!x.keys)return changed
   const keys:Record<number,OptKey[]>={}
   for(const [id,list] of Object.entries(x.keys)){
      if(!list.length)continue
      // Keep points that already lie in the new span. A constant tail/head
      // doesn't need an additional key just because its clip has been cut.
      if(delta<=list[0].f&&last>=list.at(-1)!.f){
         keys[+id]=list.map(k=>({...k,f:k.f-delta}))
         continue
      }
      const points=list.filter(k=>k.f>=delta&&k.f<=last).map(k=>k.f)
      if(!points.length||delta>list[0].f&&delta<points[0])points.unshift(delta)
      if(last>points.at(-1)!&&last<list.at(-1)!.f)points.push(last)
      keys[+id]=points.map((f,i)=>{
         const d=allDials[x.kind][+id],v=clamp(lensAt(x,+id,f),d[2],d[3]),out:OptKey={f:f-delta,v}
         const j=after(list,f),l=list[j-1],r=list[j]
         if(l?.ease&&r&&i+1<points.length)out.ease=sliceEase(l.ease,(f-l.f)/(r.f-l.f),(points[i+1]-l.f)/(r.f-l.f))
         return out
      })
   }
   changed.keys=keys
   return changed
 })
}
export function scaleOptics(fx:Optic[],ratio:number,len:number){
 return fx.map(x=>{
   const keys:Record<number,OptKey[]>={}
   for(const [id,list] of Object.entries(x.keys||{})){
     const map=new Map<number,OptKey>()
     for(const k of list){
       const f=clamp(Math.round(k.f*ratio),0,len-1)
       map.set(f,{...k,f})
     }
     keys[+id]=[...map.values()]
   }
   return {...x,at:x.at*ratio,keys:x.keys?keys:undefined}
 })
}
export function renameClock(fx:Optic[],from:number,to:number){
 return scaleOptics(fx,(to-1)/Math.max(1,from-1),to)
}
