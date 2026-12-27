import {resolveFont} from './fonts'
import {assert,defaultStyle,makeClip,track,end,lengthOf,type Sequence,type Style,type Clip} from './model'
import {emptyInk,newLayer} from './kinetic'
import type {Plate} from './nameplate-art'
import {presetInk,type LookName} from './letter-presets'

export const anchors={left:'左下',right:'右下',upper:'左上',far:'右上',center:'居中'}
export type Anchor=keyof typeof anchors
type Family='名字卡'|'场景'|'标题'
type Card={id:Plate;name:string;family:Family;anchor:Anchor;sample:string;detail:string;accent:string;ink:string;sub:string;font:string;seconds:number;motion:'reveal'|'stamp'|'type'|'sweep'|'float'|'run'}
const yahei='Microsoft YaHei'
const preset=(id:Plate,name:string,family:Family,anchor:Anchor,sample:string,detail:string,accent:string,motion:Card['motion'],font=yahei,ink='#fffcf2',sub=accent):Card=>({id,name,family,anchor,sample,detail,accent,motion,font,ink,sub,seconds:family==='名字卡'?2.6:family==='标题'?3.2:2.2})
export const titleCards:Card[]=[
 preset('court','鎏金列传','名字卡','left','陆沉','北境统领','#efc472','sweep','SimSun'),
 preset('ink','水墨朱印','名字卡','left','沈青山','青崖剑宗 · 掌门','#e6c899','stamp','KaiTi'),
 preset('target','战术识别','名字卡','left','林薇','指挥中心 / 情报分析','#63e9ff','type'),
 preset('jade','碧玉云纹','名字卡','right','白露','司天监 · 观星使','#82f2d3','float','SimSun'),
 preset('enemy','赤焰追缉','名字卡','right','冥鸦','危险等级 · 极高','#ff6254','stamp','KaiTi','#fff3db','#ffb7a1'),
 preset('interview','人物访谈','名字卡','left','梁辰','纪录片导演','#f3bf67','reveal',yahei,'#ffffff','#eeeeee'),
 preset('dispatch','现场连线','名字卡','left','徐言','前线记者','#49b4ff','reveal',yahei,'#ffffff','#d8edff'),
 preset('slate','纸白署名','名字卡','left','方晓','摄影指导','#ed5d35','reveal',yahei,'#18212b','#404950'),
 preset('street','街头节拍','名字卡','left','阿澈','独立音乐人','#ddff75','run','SimHei','#111722','#324028'),
 preset('badge','霓虹玩家','名字卡','left','星芒','先锋小队 · 队长','#db93ff','type'),
 preset('manga','漫画登场','名字卡','right','江小鱼','新晋冒险家','#ffdc50','run','SimHei','#161624','#4a3225'),
 preset('glass','冷调档案','名字卡','left','韩星','项目负责人','#93caff','float'),
 preset('map','坐标定位','场景','upper','夏国 · 指挥中心','凌晨 05:42','#6cf5d7','type'),
 preset('memory','旧日票根','场景','upper','三年前','临海车站','#b3442e','stamp','SimSun','#342417','#724831'),
 preset('record','实时记录','场景','far','北区通道','CAM  04   /   LIVE','#ff6656','type',yahei,'#ffffff','#cad7de'),
 preset('alert','战况警报','场景','upper','防线告急','进入一级戒备','#ff5248','run'),
 preset('epic','山河篇章','标题','center','破晓之时','第 五 集','#ebc678','sweep','SimSun'),
 preset('whisper','片尾微光','标题','center','未完待续','故事仍在继续','#ffd890','float','KaiTi','#fffce9','#fff2dd'),
 preset('frame','取景框','标题','center','逆光而行','城市影像日记','#87d4e1','reveal'),
 preset('reel','胶片序幕','标题','center','夏日放映','一九九八年','#f8cc96','type','SimSun')
]
export function cardClip(s:{fps:number},cmd:Record<string,any>){
 const c=titleCards.find(q=>q.id===cmd.kind)
 assert(c,'未知的文字模板')
 const {start,seconds=c.seconds,anchor=c.anchor}=cmd
 assert(Number.isSafeInteger(start)&&start>=0&&start<1e9,'名字卡起点应为非负整数帧')
 assert(Number.isFinite(seconds)&&seconds>=.25&&seconds<=60&&Object.hasOwn(anchors,anchor),'请核对文字时长和摆放位置')
 const line=(v:unknown,n:number)=>{
   assert(typeof v==='string'&&v.length<=n&&!/[\n\r\0]/.test(v),'主标题和副标题请分别填写单行文字')
   return v.trim()
 }
 const first=line(cmd.text,60),second=line(cmd.detail??'',90)
 assert(first,'请填写人名或主标题')
 const len=Math.round(seconds*s.fps)
 const center=anchor==='center',left=anchor==='left'||anchor==='upper',top=anchor==='upper'||anchor==='far'
 const x=center?.5:left?.088:.912,y=center?.48:top?.16:.697
 const kinetic=emptyInk(),time=Math.max(1,Math.min(Math.round(s.fps*.34),Math.round(len*.28)))
 const swift=c.motion==='stamp'||c.motion==='run',typing=c.motion==='type',sweep=c.motion==='sweep'
 const dark=['manga','street','slate','memory'].includes(c.id)
 kinetic.plate=c.id;kinetic.line=1.24;kinetic.rim=c.accent;kinetic.shadow=dark?0:.036
 kinetic.stack=[newLayer({unit:swift?'all':typing||sweep?'letter':'line',opacity:0,ramp:swift?'back':typing?'hold':'easeOut',length:typing?Math.max(1,Math.round(time*.33)):time,
    delay:swift?0:Math.round(time*(typing?1.32:.55)),dx:c.motion==='reveal'||c.motion==='run'?(left?-.48:.48):0,dy:c.motion==='float'?.4:0,
    sx:swift?135:100,sy:swift?135:100,turn:swift?-3:0,skew:c.motion==='run'?-13:0})]
 if(sweep){kinetic.paint='shine';kinetic.cycle=Math.max(1,Math.round(s.fps*2.5));kinetic.angle=-16;kinetic.top='#f2bf66';kinetic.bottom='#fff4cb';kinetic.glow=.056}
 const style:Style={...defaultStyle(false),size:c.family==='标题'?.091:c.family==='场景'?.049:.064,align:center?'center':left?'left':'right',stroke:dark?0:.017,
    font:cmd.font===undefined?c.font:resolveFont(cmd.font),fill:c.ink,accent:c.sub,spacing:c.motion==='sweep'?.125:swift?.06:.032,bold:c.font!=='KaiTi'}
 return makeClip(undefined,start,s.fps,{text:first+(second?'\n'+second:''),name:c.family+' · '+first,caption:false,style,x,y,len,kinetic,fadeOut:Math.min(Math.floor(len*.16),Math.round(s.fps*.18))})
}
export function addCard(s:Sequence,cmd:Record<string,any>){
 assert(Object.keys(cmd).every(k=>['op','kind','start','seconds','text','detail','anchor','font'].includes(k)),'文字模板只接受 kind、start、seconds、text、detail、anchor 和 font')
 const c=cardClip(s,cmd),total=lengthOf(s),name=titleCards.find(q=>q.id===cmd.kind)!.family
 if(total){
    assert(c.start<total,'起点超出时间线')
    c.len=Math.min(c.len,total-c.start)
    assert(c.len>=Math.min(6,Math.ceil(s.fps*.24)),'播放头太靠近片尾，请向前移动后再加文字')
    c.fadeOut=Math.min(c.fadeOut,Math.floor(c.len*.16))
    for(const part of c.kinetic!.stack){part.length=Math.min(part.length,Math.max(1,Math.floor(c.len*.3)));part.delay=Math.min(part.delay,Math.floor(c.len*.26))}
 }
 let t=s.tracks.find(t=>t.type==='text'&&t.name===name&&!t.hidden&&!t.locked&&t.clips.every(q=>end(q)<=c.start||q.start>=end(c)))
 if(!t){
   t=track('text',name)
   const after=s.tracks.findIndex(item=>item.type!=='text')
   s.tracks.splice(after<0?s.tracks.length:after,0,t)
 }
 t.clips.push(c);t.clips.sort((a,b)=>a.start-b.start)
 return c.id
}

type CaptionLook={id:string;name:string;style:Partial<Style>;ink?:LookName}
export const captionLooks:CaptionLook[]=[
 {id:'dialogue',name:'电影对白',style:{size:.047,stroke:.055,shade:.043}},
 {id:'ivory',name:'暖白细边',style:{fill:'#fff2cf',stroke:.045,shade:.042,bold:false}},
 {id:'action',name:'热血金字',style:{fill:'#ffdb6c',outline:'#31160d',stroke:.074,shade:.058,italic:true}},
 {id:'classic',name:'古风宋韵',style:{font:'SimSun',stroke:.041,shade:.059,spacing:.068,fill:'#ffeac6'}},
 {id:'brush',name:'江湖手书',style:{font:'KaiTi',stroke:.038,shade:.066,size:.055,fill:'#eeffeb'}},
 {id:'quiet',name:'纪录片',style:{font:yahei,bold:false,fill:'#f3f6f7',box:.62,stroke:0,size:.042}},
 {id:'note',name:'便笺旁白',style:{fill:'#332214',bg:'#fff3d9',box:.95,stroke:0,spacing:.03,size:.045}},
 {id:'cyan',name:'全息通讯',style:{fill:'#c4fff6',outline:'#0c2e34',stroke:.048,shade:.034,bg:'#122433',box:.8}},
 {id:'verse',name:'金色逐词',style:{light:'moving',accent:'#ffd244',stroke:.067,shade:.037}},
 {id:'wave',name:'青蓝跟读',style:{light:'sweep',accent:'#65fce5',stroke:.072,shade:.048}},
 {id:'focus',name:'重点跳字',style:{size:.053,stroke:.074},ink:'yellow'},
 {id:'bouncy',name:'活力口播',style:{size:.056,stroke:.082,fill:'#fff3dc'},ink:'bounce'},
 {id:'jump',name:'节奏抬字',style:{size:.049,stroke:.068},ink:'jump'},
 {id:'pop',name:'漫画强调',style:{size:.056,stroke:.072,fill:'#ffda54'},ink:'pop'},
 {id:'neon',name:'霓虹夜话',style:{fill:'#e0fdff',stroke:.041,bg:'#07151e',box:.78},ink:'neon'},
 {id:'poster',name:'立体海报',style:{size:.051,stroke:.031},ink:'poster'}
]
export function subtitlePatch(id:string,c:Clip,fps:number){
 const look=captionLooks.find(t=>t.id===id)
 assert(look,'字幕样式不存在')
 assert(c.type==='text'&&c.caption,'字幕样式仅用于对白字幕')
 return {style:{...defaultStyle(),...look.style,align:c.style?.align||'center'},kinetic:look.ink?presetInk(look.ink,c.len,fps):undefined}
}
