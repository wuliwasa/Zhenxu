import {emitter,vector,knot,pose,stageSize,type Program,type Pose,type Element,type Vector,type Emitter} from './stage'
import {clamp} from './model'
import {lettering} from './path-type'
import type {ShapeKey} from './morph'
export const atmospheres={snow:'缓落雪花',rain:'斜风骤雨',fire:'上升余烬',blow:'火花迸发',dust:'浮尘微光',paper:'彩纸喷射',leaf:'飘落枫叶',starfall:'流星划过',glow:'焦外光斑',firefly:'萤火漂移',trail:'流光轨迹',water:'气泡上浮'}
export const drawings={path:'曲线描边',ring:'倒计时环',reticle:'跟焦标记',rays:'放射线',echo:'扩散涟漪',panel:'字幕衬条',orbit:'轨道星环',star:'星芒闪现',line:'强调下划线',iris:'六边光圈',guide:'虚线引导',stack:'叠影卡片',bend:'弧形标题',roundText:'环绕文字',ribbon:'波浪字带',polyMorph:'方圆变形',fluid:'律动曲线'}
export const stagePresets={...atmospheres,...drawings}
export type Preset=keyof typeof stagePresets
export const presetNames=Object.keys(stagePresets) as Preset[]
const cool=['#8ee5ff','#bfdcff','#ffffff'] as const
const flame=['#fffbd6','#ffb444','#ff7a25','#c72d0a'] as const
const fiesta=['#ff7356','#ffe98b','#64decd','#9581fa','#ff97d1'] as const
const gold='#ffc365'
export function presetParts(kind:Preset,m:{w:number;h:number;fps:number;frames:number}):Element[]{
 const n=m.frames,{w,h}=stageSize(m)
 const name=stagePresets[kind]
 const e=(grain:Emitter['grain'],o:Partial<Emitter>={})=>emitter(n,grain,{w:1.5*w,h:1.5*h,name,...o})
 const v=(glyph:Vector['glyph'],o:Partial<Vector>={})=>vector(n,glyph,{name,...o})
 const keys=(...list:[number,Partial<Pose>][])=>{
   const points=new Map<number,Pose>()
   for(const [t,k] of list){
      const f=clamp(Math.round(t*(n-1)),0,n-1)
      points.set(f,pose(f,k))
   }
   return [...points.values()].sort((a,b)=>a.f-b.f)
 }
 const on=keys([0,{end:0,ease:[.03,.95]}],[.72,{end:1}])
 const pulse=keys([0,{scale:.01,alpha:0,ease:[.6,1]}],[.19,{scale:1.15}],[.32,{scale:1}],[.8,{scale:1}],[1,{alpha:0,scale:.75}])
 const shapes=(...list:[number,ShapeKey['knots']][])=>{
    const store=new Map<number,ShapeKey>()
    for(const [t,knots] of list){
      const f=Math.round(t*(n-1))
      store.set(f,{f,knots,ease:[.1,.92]})
    }
    return [...store.values()]
 }
 switch(kind){
   case 'bend':{
      const knots=[knot(0,1,.26,-1.25),knot(.5,0,.18,0),knot(1,1,.26,1.25)]
      const flat=[knot(0,.68,.25,-.42),knot(.5,.42,.18,0),knot(1,.68,.25,.42)]
      const morph=shapes([0,flat],[.4,knots],[.75,knots],[1,flat])
      return [v('path',{w:w*.72,h:210,knots:flat,morph,lettering:lettering('山海之间 · 第一章',{size:118,weight:4,intro:'rise',range:3}),
        keys:keys([0,{end:0,scale:.84,ease:[.2,1]}],[.45,{}],[.82,{ease:[.25,.7]}],[1,{alpha:0,scale:1.07}])})]
   }
   case 'roundText':return [
      v('ellipse',{w:718,h:718,lettering:lettering('星球漫游  ·  ORBITAL TOUR  ·  星球漫游  ·  ORBITAL TOUR  ·  ',{size:78,font:'Microsoft YaHei',fit:'spread',fill:'#b5f8eb',intro:'none'}),
        keys:keys([0,{offset:0}],[1,{offset:1}])}),
      v('ellipse',{w:598,h:598,name:'内环',dash:3,gap:20,weight:5,stroke:'#65cde3',keys:keys([0,{rot:0}],[1,{rot:-128}])})
   ]
   case 'ribbon':case 'fluid':{
      const a=[knot(0,.5,.1,-.62),knot(.25,.08,.085,0),knot(.75,.92,.085,0),knot(1,.5,.1,-.62)]
      const b=a.map(p=>({...p,y:1-p.y,ay:-p.ay,by:-p.by}))
      const flat=a.map(p=>({...p,y:.5,ay:0,by:0}))
      const morph=shapes([0,a],[.25,b],[.5,a],[.75,b],[1,a])
      if(kind==='fluid')return [v('path',{w:w*.74,h:400,knots:a,morph,weight:5,stroke:'#7deacc',copies:16,dy:10,delay:Math.max(1,Math.round(n*.004)),da:.9,ds:.984,cy:-60})]
      return [v('path',{w:w*.79,h:260,knots:flat,morph:shapes([0,flat],[.29,b],[.63,a],[1,flat]),lettering:lettering('风吹过，海面有了形状',{size:124,weight:3,fill:'#f3f8ff',intro:'scale',range:3}),
        keys:keys([0,{end:0}],[.31,{}],[.81,{}],[1,{start:1}])})]
   }
   case 'polyMorph':{
      const p=.276142375
      const a=[knot(.5,0),knot(1,.5),knot(.5,1),knot(0,.5)]
      const b=[knot(.5,0,p,0),knot(1,.5,0,p),knot(.5,1,-p,0),knot(0,.5,0,-p)]
      return [v('path',{w:550,h:550,closed:true,knots:a,morph:shapes([0,a],[.33,b],[.66,b],[1,a]),fill:1,weight:0,angle:36,colors:['#5cceb7','#1872ec','#be91ff'],
        keys:keys([0,{rot:45,scale:.75,ease:[.15,.86]}],[.5,{rot:180,scale:1.15,ease:[.2,.8]}],[1,{rot:405,scale:.75}])})]
   }
   case 'snow':return [
     e('snow',{colors:[...cool],count:5,size:22,speed:142,heading:85,arc:18,scatter:.24,gy:5,drag:.08,glow:.15,shimmer:.27,noise:32,spin:72,life:6,final:.8,seed:427}),
     e('soft',{name:'远景飘雪',colors:[...cool],count:94,speed:123,heading:85,gy:9,arc:14,noise:32,frequency:.14,scatter:.4,shimmer:.15,glow:.33,depth:.79,life:4.8,size:9,final:.92,keys:[pose(0,{alpha:.83})]})
   ]
   case 'rain':return [
     e('line',{colors:[...cool],count:680,size:2.1,heading:103,arc:1.3,scatter:.05,gy:128,drag:.02,life:1.1,vary:.1,speed:1480,shimmer:.15,trail:.052,glow:0,depth:.44,noise:3,w:w*1.8,h:h*1.4,keys:[pose(0,{y:-.11,alpha:.46})]})
   ]
   case 'fire':return [
     e('spark',{colors:[...flame],shift:true,area:'line',keys:[pose(0,{y:1.08})],count:87,heading:-88,arc:53,gx:28,gy:-85,speed:348,scatter:.57,drag:.58,noise:31,frequency:.8,spin:110,size:5.5,glow:.8,shimmer:.42,final:.1,trail:.024,life:3.5,depth:.63}),
     e('soft',{name:'余光',colors:['#ff6d2e','#ffad59'],count:15,area:'line',keys:[pose(0,{y:1.05,alpha:.4})],heading:-78,arc:64,speed:137,gy:-43,noise:31,spin:110,size:31,glow:.58,final:.01,life:2.7})
   ]
   case 'blow':return [
     e('spark',{colors:[...flame],area:'point',count:360,burst:true,warm:false,life:1.72,vary:.52,speed:1130,scatter:.77,heading:-90,arc:303,gy:877,drag:1.1,noise:9,frequency:.5,spin:240,glow:.94,fadeIn:0,fadeOut:.64,depth:.25,trail:.049,shift:true,final:.1,bounce:.43,floor:.93,keys:[pose(0,{y:.62})]}),
     e('soft',{name:'闪光',colors:['#fff8da','#ff993b'],area:'point',count:18,burst:true,warm:false,life:.22,speed:130,arc:360,gy:0,noise:3,size:160,glow:1,shift:true,fadeIn:0,fadeOut:.8,keys:[pose(0,{y:.62})]})
   ]
   case 'dust':return [e('soft',{count:78,size:9,glow:.66,depth:.74,frequency:.12,noise:13,arc:120,speed:47,life:4.6,keys:[pose(0,{alpha:.79})]})]
   case 'paper':return [-1,1].map((k,i)=>e('paper',{name:i?'右侧彩纸':'左侧彩纸',colors:[...fiesta],area:'point',count:152,burst:true,warm:false,life:3.34,vary:.31,speed:1810,scatter:.37,heading:-90-24*k,arc:44,gy:1320,drag:.45,noise:51,frequency:.78,spin:720,size:26,glow:0,shimmer:.12,depth:.34,final:.84,seed:157+i*67,keys:[pose(0,{x:i ? .92 : .08,y:1.06})]}))
   case 'leaf':return [
      e('leaf',{colors:['#b64517','#e78a27','#eec25b','#9d3415'],count:16,size:52,heading:102,arc:27,gy:19,speed:108,noise:119,frequency:.23,spin:123,glow:0,shimmer:.18,life:6.2,final:.77,keys:[pose(0,{y:.1})]})
   ]
   case 'starfall':return [
     e('spark',{colors:[...cool],count:7,size:5,heading:144,arc:5,speed:1040,scatter:.22,drag:.04,noise:1,life:1.2,glow:.84,trail:.33,shimmer:.08,w:2*w,keys:[pose(0,{x:.88,y:.13})]}),
     e('glint',{name:'远星',colors:[...cool],count:36,size:8,speed:0,noise:0,life:4,glow:.4,shimmer:.94,final:1})
   ]
   case 'glow':return [e('mist',{colors:['#388cd8','#ff995d','#fff3b6','#de89a9'],count:18,size:125,life:5.7,speed:84,noise:43,shimmer:.23,glow:.29,depth:.89,spread:.87,final:.58,keys:[pose(0,{alpha:.34})]})]
   case 'firefly':return [e('soft',{colors:['#ffe860','#eaff98','#92f788'],count:24,life:5,speed:36,arc:270,noise:72,frequency:.17,glow:.85,shimmer:.89,depth:.61,size:15,spread:.53,final:.61})]
   case 'trail':return [e('soft',{area:'point',colors:[...flame],count:390,life:.82,size:13,heading:130,arc:240,speed:76,gy:117,drag:.85,noise:7,glow:.63,fadeIn:0,fadeOut:.75,shift:true,warm:false,depth:.15,final:.1,keys:keys([0,{x:.04,y:.76}],[.28,{x:.28,y:.28,ease:[.07,.92]}],[.64,{x:.68,y:.65}],[.86,{x:.94,y:.23}],[1,{x:1.25,y:.1}])})]
   case 'water':return [e('ring',{colors:[...cool],count:22,speed:244,arc:16,noise:40,size:15,final:2.6,life:4.5,depth:.63,shimmer:.28,glow:.17,keys:[pose(0,{alpha:.58,y:1.05})]})]
   case 'path':return [v('path',{w:w*.6,h:h*.48,stroke:gold,weight:9,keys:on})]
   case 'ring':return [
     v('ellipse',{w:440,h:440,weight:18,keys:keys([0,{end:0}],[1,{}])}),
     v('ellipse',{w:440,h:440,weight:18,stroke:'#d1eaff',keys:[pose(0,{alpha:.23})],name:'底环'})
   ]
   case 'reticle':return [
     v('path',{w:88,h:88,knots:[knot(0,1),knot(0,0),knot(1,0)],weight:9,stroke:'#66f4cb',cx:-184,cy:-184,copies:4,dr:90,keys:keys([0,{scale:1.6,alpha:0,ease:[.8,1]}],[.23,{}],[.74,{}],[1,{alpha:0}])}),
     v('line',{name:'中心十字',w:60,weight:4,copies:2,dr:90,stroke:'#e7fff5',keys:pulse})
   ]
   case 'rays':return [v('line',{w:310,weight:6,cx:380,dr:10,copies:36,keys:keys([0,{scale:.2,alpha:0,end:0,ease:[.22,.95]}],[.31,{scale:.76,end:1}],[1,{scale:1.33,start:1,alpha:0}])})]
   case 'echo':return [v('ellipse',{w:380,h:380,weight:5,stroke:'#80dfff',copies:5,delay:Math.max(1,Math.round(n*.11)),keys:keys([0,{scale:.1,alpha:0}],[.08,{scale:.41}],[.55,{scale:2.6,alpha:0}],[1,{alpha:0}])})]
   case 'panel':return [
     v('rect',{w:w*.7,h:110,round:12,fill:1,weight:0,colors:['#132032','#2d536d'],keys:keys([0,{x:-.46,y:.82,ease:[.73,1]}],[.24,{x:.43,y:.82}],[.81,{x:.43,y:.82,ease:[.1,.4]}],[1,{x:-.46,y:.82}])}),
     v('rect',{name:'衬条色边',w:w*.7,h:110,round:12,fill:1,weight:0,colors:[gold],keys:keys([0,{x:-.46,y:.827,ease:[.56,1]}],[.19,{x:.437,y:.827}],[.77,{x:.437,y:.827,ease:[.1,.4]}],[1,{x:-.46,y:.827}])})
   ]
   case 'orbit':return [
     v('ellipse',{w:40,h:40,fill:1,weight:0,cy:-292,colors:[gold,'#fc7451'],keys:keys([0,{}],[1,{rot:360}])}),
     v('ellipse',{name:'轨道',w:584,h:584,weight:3,stroke:'#caefff',dash:12,gap:9,keys:[pose(0,{alpha:.73})]}),
     v('ellipse',{name:'内核',w:194,h:194,weight:0,fill:1,angle:55,keys:pulse})
   ]
   case 'star':return [v('star',{w:512,h:512,sides:4,inner:.14,fill:1,weight:0,colors:['#ffcd86','#fff4c4','#ffd984'],keys:pulse.map(k=>({...k,rot:120*k.f/n}))})]
   case 'line':return [v('line',{w:w*.58,weight:14,stroke:gold,keys:keys([0,{y:.8,end:0,ease:[.09,.92]}],[.37,{y:.8}],[.71,{y:.8,ease:[.08,.92]}],[1,{y:.8,start:1}])})]
   case 'iris':return [v('poly',{w:860,h:860,sides:6,weight:6,stroke:'#b4f5ff',copies:21,dr:9,ds:.88,da:.945,keys:keys([0,{end:0,rot:-15,ease:[.02,.98]}],[.41,{rot:23}],[1,{rot:102,start:1}])})]
   case 'guide':return [v('path',{w:w*.61,h:h*.42,stroke:'#9ee4ff',weight:7,dash:17,gap:24,keys:keys([0,{end:0}],[.43,{offset:-.16}],[1,{offset:-.45}])})]
   case 'stack':return [v('rect',{w:434,h:245,round:26,fill:.7,colors:['#30c9b2','#365cca'],stroke:'#a4ece3',weight:2,copies:9,dr:-3,dx:18,dy:-14,da:.87,ds:.97,delay:Math.max(1,Math.round(n*.034)),keys:keys([0,{scale:.22,alpha:0,rot:12,ease:[.66,1]}],[.22,{x:.44,y:.53}],[.68,{x:.44,y:.53}],[1,{x:.33,y:.66,alpha:0}])})]
 }
}
export function preset(kind:Preset,m:{w:number;h:number;fps:number;frames:number}):Program{
 return {version:1,name:stagePresets[kind],w:m.w,h:m.h,fps:m.fps,frames:m.frames,layers:presetParts(kind,m)}
}
