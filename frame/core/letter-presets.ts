import {type Kinetic,type KineticLayer,emptyInk,newLayer,scaleInk} from './kinetic'
import {clamp} from './model'

type Layer=Partial<KineticLayer>
type Paint=Partial<Omit<Kinetic,'stack'|'version'>>
type Preset={name:string;group:string;intro:string;parts:Layer[];paint:Paint}
const look=(group:string,name:string,intro:string,parts:Layer[],paint:Paint={}):Preset=>({group,name,intro,parts,paint})
const fade:Layer={driver:'leave',order:'reverse',length:6,delay:5,ramp:'soft',opacity:0}
const raised:Layer={dy:.82,opacity:0,delay:15,length:14}
const gold:Paint={paint:'shine',cycle:66,angle:-12,top:'#ffda89',bottom:'#fff9d1',rim:'#ff9d42',glow:.14}
const lit:Layer={driver:'spoken',mix:100,length:5,color:'#ffdd5a',unit:'word'}
export const letterLooks={
 glide:look('标题','逐字浮现','从下方进入，尾字先离场',[raised,fade]),
 rise:look('标题','弹跳入场','错开出现，在基线上回弹',[{...raised,ramp:'spring',length:21,dy:1.32,sy:46,sx:132,origin:[50,100]}]),
 fall:look('标题','落版','逐词下落，带轻微挤压',[{...raised,ramp:'back',dy:-1.45,sx:78,sy:125,unit:'word',delay:16,origin:[50,100]},fade]),
 expand:look('标题','聚拢','从两侧向中间收紧字距',[{tracking:.95,unit:'all',length:28,ramp:'soft'},{opacity:0,order:'middle',delay:14,length:12},{...fade,unit:'all',tracking:.26,length:12}]),
 wipe:look('标题','行间滑入','各行从左侧进入，右侧淡出',[{dx:-1.5,unit:'line',opacity:0,delay:12,length:16},{...fade,order:'forward',dx:1,unit:'line'}]),
 card:look('标题','翻页','绕侧边转入，文字从左到右展开',[{yaw:95,skew:-8,dx:.1,opacity:4,origin:[0,50],length:14,delay:21,ramp:'soft'},fade],{depth:.04,side:'#537485'}),
 swing:look('标题','摆入','从左上角摆入并回正',[{turn:-92,dy:-.48,opacity:0,origin:[13,-35],length:22,delay:20,ramp:'spring'}]),
 focus:look('标题','由虚到实','从轻微放大和虚焦中浮现',[{blur:.18,opacity:0,sx:150,sy:150,order:'middle',length:24,delay:21,ramp:'soft'},{...fade,blur:.06}]),
 flash:look('标题','随机显影','打乱出场顺序，由亮色回落到原色',[{opacity:0,mix:100,color:'#68fffb',order:'shuffle',delay:21,length:8,ramp:'linear'},{...fade,order:'shuffle'}]),
 type:look('标题','打字机','保持排版位置，按顺序显示文字',[{opacity:0,ramp:'hold',length:1,delay:34}]),
 sweep:look('质感','鎏金扫光','金色细边，光线沿标题经过',[{...raised,dy:.27,delay:11,length:24,blur:.06,order:'middle'},fade],{...gold,depth:.058,side:'#8a5225',shadow:.04}),
 glass:look('质感','冰蓝折光','冷色渐变和清晰立体边缘',[{pitch:100,opacity:0,origin:[50,0],length:20,delay:15,ramp:'back'}],{paint:'gradient',top:'#ecfcff',bottom:'#64bfdc',depth:.085,side:'#2b547e',direction:90,glow:.09,rim:'#60c6ff'}),
 neon:look('质感','霓虹轮廓','轮廓连续发光，明暗循环',[{order:'shuffle',opacity:0,delay:17,length:2,ramp:'hold'},{driver:'wave',opacity:62,length:32,delay:36}],{paint:'outline',glow:.26,rim:'#55f6ee'}),
 stamp:look('质感','朱砂落印','从近处压下，错开每个词',[{sx:300,sy:300,turn:-24,opacity:0,unit:'word',length:10,delay:16,ramp:'back'},fade],{paint:'gradient',top:'#ff7857',bottom:'#d4301b',depth:.04,side:'#5f1914',shadow:.09}),
 film:look('质感','宽银幕片名','细微字距变化与慢淡入淡出',[{unit:'all',tracking:.24,sx:110,sy:110,opacity:0,delay:0,length:36,ramp:'soft'},{...fade,ramp:'soft',unit:'all',length:18,tracking:.06}],{paint:'gradient',top:'#fff8e1',bottom:'#cfbd91',angle:75,shadow:.025}),
 poster:look('质感','立体海报','浓色挤压阴影，逐字落到基线',[{...raised,sy:140,sx:80,turn:-13,dy:-1.5,ramp:'spring',length:20,delay:12}],{paint:'gradient',top:'#fffaa1',bottom:'#ffcb46',depth:.18,side:'#ce3f2b',direction:55}),
 bounce:look('字幕','跟读弹字','按对白时间，逐词略微放大',[{...lit,sx:120,sy:120,dy:-.08,ramp:'back'}]),
 yellow:look('字幕','跟读变色','每个说到的词独立变色',[{...lit,ramp:'hold',length:1}]),
 jump:look('字幕','跟读上扬','逐词上扬，带浅蓝色强调',[{...lit,color:'#77ecff',dy:-.23,sy:110}]),
 pop:look('字幕','短句跳入','一行一行快速进入，在句末收回',[{...raised,unit:'line',length:7,delay:3,ramp:'back',sx:65,sy:65,dy:.26},{...fade,length:3,unit:'all',dy:.16}]),
 ripple:look('循环','字浪','沿基线上下波动',[{driver:'wave',dy:.18,turn:5,length:42,delay:41}]),
 breath:look('循环','呼吸','整行收放，轻微拉开字距',[{driver:'wave',sx:105,sy:105,tracking:.027,unit:'all',length:78}]),
 taxi:look('循环','追光','明亮色带在各字之间流动',[{driver:'wave',length:28,delay:31,mix:100,color:'#9ff4c8',dy:-.054}]),
 signal:look('循环','错位跳动','有节奏地改变基线和倾角',[{driver:'wave',dy:.078,dx:.08,turn:4,order:'shuffle',delay:9,length:9},{driver:'wave',skew:8,sx:108,length:13,order:'reverse',delay:13}])
}
export type LookName=keyof typeof letterLooks
export const letterNames=Object.keys(letterLooks) as LookName[]
export function presetInk(id:LookName,frames:number,fps:number){
 const p=letterLooks[id]
 const k:Kinetic={...emptyInk(),...p.paint,stack:p.parts.map(q=>newLayer(q))}
 const ink=scaleInk(k,fps/30)
 const extent=(what:'enter'|'leave')=>Math.max(0,...ink.stack.filter(a=>a.driver===what).map(a=>a.length+(a.unit==='all'?0:a.delay)+a.start))
 const fit=clamp((frames-1)/Math.max(1,extent('enter')+extent('leave')+Math.round(fps*.2)),0,1)
 for(const a of ink.stack)if(a.driver==='enter'||a.driver==='leave'){
   a.length=Math.max(1,Math.floor(a.length*fit))
   a.delay=Math.floor(a.delay*fit)
 }
 if(frames<=2)ink.stack=ink.stack.filter(a=>a.driver!=='enter'&&a.driver!=='leave')
 return ink
}
