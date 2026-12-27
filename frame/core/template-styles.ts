import {type Recipe,type RecipeSlot,checkRecipe} from './templates'
import {type Clip,type Asset,type Track,type Style,sequence,track,makeClip,defaultStyle} from './model'
import {type Move,animate} from './motion'
import {figure} from './figure'
import {mix0} from './sound'

const ivory='#f8f5ed',ink='#131819',sea='#1f4040',red='#e44930',mint='#8af5d4',lime='#dfff57',gold='#dfc495'
function compose(title:string,description:string,w:number,h:number,seconds:number,bg=ink){
 const seq=sequence(title,w,h,30),items:RecipeSlot[]=[]
 seq.bg=bg;seq.tracks=[]
 const d:Recipe={format:'zhenxu.template',version:1,title,description,seq,items}
 const tracks=new Map<string,Track>(),len=Math.round(30*seconds)
 const layer=(name:string,c:Clip)=>{
    let t=tracks.get(name)
    if(!t){t=track(c.type,name);tracks.set(name,t);if(c.type==='audio')seq.tracks.push(t);else seq.tracks.unshift(t)}
    c.id='row'+(1+seq.tracks.reduce((z,t)=>z+t.clips.length,0));t.clips.push(c);return c
 }
 const insert=(v:Omit<RecipeSlot,'id'>)=>{
    const slot={...v,id:'m'+(items.length+1)}
    items.push(slot);return slot
 }
 const media=(name:string,start=0,n=len,extra:Partial<Clip>={},panel?:[number,number],lane='画面')=>{
    const v=insert({name,duration:n/30,w:panel?Math.round(w*panel[0]):w,h:panel?Math.round(h*panel[1]):h,audio:false,kind:'video',window:panel})
    return layer(lane,makeClip(v as Asset,start,30,{len:n,fit:'cover',...extra}))
 }
 const voice=(name='旁白')=>{
    const v=insert({name,duration:seconds,w:0,h:0,audio:true,kind:'audio',role:'人声'})
    const c=layer('人声',makeClip(v as Asset,0,30,{len,fadeIn:3,fadeOut:9,voice:true}))
    tracks.get('人声')!.mix={...mix0,role:'voice',highpass:70,compression:3}
    return c
 }
 const board=(color:string,x:number,y:number,sw:number,sh:number,extra:Partial<Clip>={},lane='色板')=>{
    const v=items.find(a=>a.figure?.fill===color)||insert({name:'色板',kind:'image',duration:seconds,w:1024,h:1024,figure:{...figure('solid'),ratio:1,fill:color},audio:false})
    return layer(lane,makeClip(v as Asset,0,30,{len,muted:true,fit:'stretch',mask:{shape:'rect',x,y,w:sw,h:sh,feather:0,inverse:false},...extra}))
 }
 const titleAt=(text:string,x:number,y:number,size:number,fill=ivory,opt:Partial<Clip>={},st:Partial<Style>={},lane='标题')=>{
    return layer(lane,makeClip(undefined,0,30,{len,text,name:lane,x,y,style:{...defaultStyle(false),size,fill,stroke:0,shade:.02,...st},...opt}))
 }
 const move=(c:Clip,m:Move='push',time=0,amt=.56)=>{c.keys=animate(c,m,time,30,amt);return c}
 const done=()=>{
   seq.tracks.forEach((t,i)=>t.id='lane'+(i+1))
   seq.id='layout'
   return checkRecipe(d)
 }
 return {len,d,seq,media,board,voice,titleAt,move,done}
}
function reel(){
 const {len,media,move,board,titleAt,done}=compose('竖屏开场','四个镜头，开场大标题，收尾定格信息。适合探店、上新和活动预告。',1080,1920,12)
 const span=[0,70,146,216,len]
 for(const [i,name] of ['开场动作','细节','环境','主画面'].entries()){
    const n=span[i+1]-span[i]
    move(media(name,span[i],n,{audioIn:2,audioOut:3,fadeIn:i===2?8:0,inFx:'swipe',fadeOut:i===3?8:0,muted:i!==0}),i%2?'pull':'push',0,.72)
 }
 board(ink,.5,.5,1,1,{opacity:.22,len:85,fadeOut:15},'片头遮光')
 board(ink,.5,.795,1,.41,{start:239,len:121,fadeIn:12,inFx:'rise',opacity:.9},'片尾底板')
 board(lime,.5,.595,.168,.011,{start:7,len:63,fadeIn:9,fadeOut:8},'引导线')
 titleAt('FIELD NOTES    /    01',.5,.354,.034,lime,{len:68,fadeIn:10,fadeOut:6},{spacing:.17},'编号')
 move(titleAt('周末出走',.5,.452,.173,ivory,{start:5,len:65,fadeIn:5,fadeOut:7}),'rise',.45,.45)
 titleAt('去看一场日落',.5,.535,.053,ivory,{start:11,len:59,fadeIn:8,fadeOut:9},{spacing:.08,bold:false},'副题')
 titleAt('下一站',.095,.676,.047,lime,{start:247,len:113,fadeIn:8,fadeOut:8},{align:'left'},'尾注')
 move(titleAt('海边见',.09,.762,.134,ivory,{start:251,len:109,fadeIn:7,fadeOut:8},{align:'left'},'落版'),'rise',.43,.42)
 return done()
}
function trailer(){
 const {len,media,board,titleAt,move,done}=compose('电影预告','建立环境，切到动作与细节，最后落片名。五段宽银幕素材，保留现场声。',1920,804,18,'#090b0e')
 const span=[0,126,197,246,282,len]
 for(const [i,name] of ['环境远景','人物出现','道具特写','动作','结尾全景'].entries()){
   const n=span[i+1]-span[i]
   const c=media(name,span[i],n,{fadeIn:i===0?15:i===4?13:0,fadeOut:i===4?35:i===3?6:0,audioIn:3,audioOut:6,contrast:1.04,saturation:.94})
   if(i===0||i===4)move(c,i===0?'push':'pull',0,.47)
 }
 board('#090b0e',.5,.5,1,1,{start:318,len:222,opacity:.47,fadeIn:57,fadeOut:10},'片尾压暗')
 titleAt('风停之前',.5,.68,.057,ivory,{start:21,len:92,fadeIn:15,fadeOut:25},{bold:false,spacing:.14,shade:.07},'引子')
 const c=titleAt('长夜将明',.5,.47,.164,ivory,{start:351,len:166,fadeIn:27,fadeOut:29},{font:'SimSun',spacing:.29})
 move(c,'push',0,.25)
 titleAt('BEFORE  THE  FIRST  LIGHT',.5,.645,.033,gold,{start:373,len:134,fadeIn:24,fadeOut:19},{spacing:.2},'外文片名')
 return done()
}
function portrait(){
 const {len,media,board,titleAt,move,seq,done}=compose('人物访谈','单机位 20 秒，带姓名条、身份和栏目角标。主画面保留原声，可继续扩剪。',1920,1080,20)
 media('人物访谈',0,len,{fit:'cover',voice:true})
 seq.tracks[0].mix={...mix0,role:'voice',compression:3,highpass:75}
 board(ink,.245,.777,.362,.164,{start:26,len:161,opacity:.79,fadeIn:12,inFx:'mist',fadeOut:12},'姓名底板')
 board(mint,.067,.777,.01,.164,{start:21,len:165,fadeIn:9,fadeOut:11},'强调色')
 move(titleAt('受访者姓名',.09,.749,.063,ivory,{start:31,len:149,fadeIn:10,fadeOut:12},{align:'left'},'姓名'),'rise',.37,.27)
 titleAt('职业与身份',.092,.811,.031,mint,{start:38,len:141,fadeIn:12,fadeOut:11},{align:'left',bold:false,spacing:.12},'身份')
 titleAt('对谈  /  01',.928,.102,.033,ivory,{fadeIn:16,fadeOut:12,opacity:.9},{align:'right',shade:.12},'角标')
 return done()
}
function duel(){
 const {len,media,board,titleAt,done}=compose('双画面对照','两段素材并排，固定窗口自动居中裁切。左侧保留原声，适合对比实拍和处理后画面。',1920,1080,10,'#121619')
 media('左画面',0,len,{x:.27,y:.495},[.432,.635],'左侧')
 media('右画面',0,len,{x:.73,y:.495,muted:true},[.432,.635],'右侧')
 board(mint,.079,.896,.049,.01,{},'横线')
 titleAt('调整前后',.054,.094,.059,ivory,{fadeIn:10},{align:'left'},'页眉')
 titleAt('01   /   02',.945,.1,.037,mint,{fadeIn:14},{align:'right',spacing:.1},'序号')
 titleAt('原始画面',.27,.89,.043,ivory,{fadeIn:15},{},'左标注')
 titleAt('调整结果',.73,.89,.043,mint,{fadeIn:15},{},'右标注')
 return done()
}
function diary(){
 const {len,media,board,titleAt,done}=compose('旅行手记','正方形照片短片，三组图文，保留纸张留白。可替换为静态照片或视频。',1080,1080,12,ivory)
 for(const [i,name] of ['晨光','午后','入夜'].entries()){
    const start=i*120,opts={start,len:120,fadeIn:12,fadeOut:9}
    media('图像 '+(i+1),start,120,{y:.425,muted:true,inFx:'mist',fadeIn:14,fadeOut:8},[.86,.618])
    titleAt(name,.065,.827,.078,ink,opts,{align:'left'},'地点')
    titleAt('0'+(i+1),.926,.837,.103,red,opts,{font:'Georgia',align:'right',bold:false},'编号')
 }
 board(red,.109,.918,.08,.01,{},'横线')
 titleAt('TRAVEL   JOURNAL',.07,.064,.025,ink,{fadeIn:8,fadeOut:8},{align:'left',spacing:.21},'页眉')
 titleAt('沿海旅行日记',.93,.064,.025,ink,{fadeIn:8,fadeOut:8},{align:'right',bold:false},'角标')
 return done()
}
function lecture(){
 const {len,media,voice,board,titleAt,move,done}=compose('旁白图解','一条独立人声轨带三组画面，竖屏知识卡和分段标题。',1080,1920,15,'#132e31')
 voice()
 for(const [i,name] of ['观察','原理','结论'].entries()){
   const start=i*150,opts={start,len:150,fadeIn:9,fadeOut:9}
   media('示例 '+(i+1),start,150,{y:.46,muted:true,fadeIn:9,inFx:'rise',fadeOut:7},[.91,.47])
   move(titleAt(name,.073,.779,.112,ivory,opts,{align:'left'},'小节标题'),'rise',.32,.36)
   titleAt('0'+(i+1),.925,.778,.092,mint,opts,{align:'right',bold:false},'序号')
 }
 board(mint,.089,.122,.04,.024,{},'标识')
 titleAt('把问题说清楚',.149,.121,.05,ivory,{fadeIn:7,fadeOut:9},{align:'left',spacing:.07},'栏目标题')
 titleAt('一分钟知识卡',.073,.174,.029,mint,{fadeIn:8,fadeOut:6},{align:'left',bold:false,spacing:.1},'副题')
 return done()
}
function chapter(){
 const {len,board,titleAt,move,done}=compose('章节标题','无素材也可制作，文字与色板都能改。四秒钟全屏片头。',1920,1080,4,sea)
 board('#223336',.5,.5,1,1,{fadeIn:24,inFx:'diagonal'},'背景')
 board(mint,.127,.279,.064,.012,{start:2,len:109,fadeIn:12,inFx:'wipe',fadeOut:8},'章节线')
 const main=titleAt('第一章',.092,.411,.157,ivory,{start:6,len:105,fadeIn:10,fadeOut:12},{align:'left',spacing:.08})
 move(main,'rise',.5,.46)
 titleAt('从一封信说起',.098,.615,.059,mint,{start:14,len:98,fadeIn:14,fadeOut:11},{align:'left',spacing:.1,bold:false},'章节名')
 titleAt('CHAPTER   /   01',.897,.848,.032,ivory,{start:12,len:98,fadeIn:11,fadeOut:10},{align:'right',spacing:.16},'序号')
 return done()
}
function cards(){
 const {len,media,board,titleAt,move,done}=compose('产品画册','左侧主体图，右侧卖点与编号。三组连续展示，无原声，便于后配解说。',1920,1080,12,'#eeeae1')
 for(let i=0;i<3;i++){
   const start=i*120,opts={start,len:120,fadeIn:9,fadeOut:8}
   media('细节 '+(i+1),start,120,{x:.311,y:.5,inFx:'mist',muted:true,fadeIn:10,fadeOut:8},[.54,.857])
   move(titleAt(['轮廓','材质','触感'][i],.647,.405,.095,ink,opts,{align:'left',spacing:.18}),'rise',.38,.41)
   titleAt(['干净的线条','保留自然肌理','握在手里刚好'][i],.648,.524,.037,ink,opts,{align:'left',bold:false},'要点')
   titleAt('0'+(i+1)+'   /   03',.645,.86,.032,red,opts,{align:'left'},'编号')
 }
 board(red,.676,.311,.056,.01,{},'标识')
 titleAt('OBJECT    STUDY',.647,.15,.028,ink,{fadeIn:9,fadeOut:9},{align:'left',spacing:.14},'系列标题')
 return done()
}
const functions:Record<string,()=>Recipe>={reel,trailer,portrait,duel,diary,lecture,chapter,cards}
export function builtins(){return Object.keys(functions)}
export function builtinRecipe(id:string){
 if(Object.hasOwn(functions,id))return functions[id]()
 throw Error('未找到内置模板')
}
