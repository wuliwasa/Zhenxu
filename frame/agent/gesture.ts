import {type Axis,limit} from '../core/curve-math'
import {type Clip,clamp,assert} from '../core/model'
import {put,sample,shape,shapeNames,unpack,axes,pack,type Knot} from '../core/spline'
const travel=/(?:沿|走|呈|按|做|画|用)?(?:一条|一个)?(?:抛物线|弧形路径|弧线路径|弧线移动|弧线运动)/
const offset=/(?:向|往|朝)(左|右|上|下)(?:侧|方|边)?(?:缓慢|慢慢|平滑|平稳|横向|垂直|水平|匀速|线性|渐渐|移动|平移|横移|位移|运动|偏移|挪动|移|走|滑行|推|滚动|挪)*([+-]?\d+(?:\.\d+)?)(%|px|像素)/i
const cues=/(?:缓动|逐步|逐渐|渐渐|渐变|匀速|线性|缓入|缓出|回弹|预备动作|平滑衔接|关键帧|动画曲线|独立曲线|慢慢|缓慢|延迟|延后|\d+(?:\.\d+)?(?:秒|帧)(?:后|内|时|才|开始)|(?:开头|最后|片头|片尾|末尾|结尾|前|后)\d+(?:\.\d+)?(?:帧|秒))/
const prop=/(?:放大|推近|缩放|缩小|透明度|旋转|逆时针|顺时针|音量|增益|位置)(?!转场)/
const duration=/(?:在|从|于)?(?:片段内|片内|局部)?(?:第)?(\d+(?:\.\d+)?)(帧|秒)?(?:起)?(?:到|至|~|—|-)(?:第)?(\d+(?:\.\d+)?)(帧|秒)/
const moveTime=/(\d+(?:\.\d+)?)(秒|帧)/
const shapeName=(s:string):keyof typeof shapeNames=>/回弹|过冲/.test(s)?'spring':/预备动作|蓄力/.test(s)?'back':/匀速|线性/.test(s)?'linear':/保持关键帧|阶跃/.test(s)?'hold':/缓入(?!缓出)/.test(s)?'slow':/缓出/.test(s)&&!/缓入/.test(s)?'quick':'smooth'
export function gestureHint(input:string){
 const text=input.replace(/\s/g,'')
 return travel.test(text)||offset.test(text)||prop.test(text)&&(
  /推近(?:到|为|至|画面|幅度|增加)*\d+(?:\.\d+)?(?:%|倍)/.test(text)&&!/转场|运镜|控制层|空对象/.test(text)||
  /(?:从|由)\d+(?:\.\d+)?(?:%|度|°|dB|分贝)(?:逐渐|慢慢|缓慢|变|调|升|降|增加|减少|放大|转|降低|提升|提高|变化|增长)*(?:到|为|至)/i.test(text)||
  cues.test(text)&&/[0-9](?:%|像素|dB|分贝|度|°|倍|px)/i.test(text)&&!/转场|运镜|控制层|空对象|立体声|声像/.test(text))
}
export function gesture(c:Clip,input:string,w:number,h:number,fps:number,audio:boolean){
 const text=input.replace(/\s/g,'')
 if(!gestureHint(text)||c.len<2)return
 const l=unpack(c),used=new Set<Axis>(),last=c.len-1
 const timing=(s:string)=>{
   const stamp=(v:string,unit:string)=>Math.round(+v*(unit==='帧'?1:fps))
   const b=duration.exec(s)
   let start=0,stop=last
   if(b){start=stamp(b[1],b[2]||b[4]);stop=stamp(b[3],b[4])}
   else {
      const t=moveTime.exec(s),n=t&&stamp(t[1],t[2])
      if(t&&n!=null){
        const prefix=s.slice(0,t.index),suffix=s.slice(t.index+t[0].length)
        if(/末尾|片尾|结尾|最后|结尾处|(?<!延)后$/.test(prefix))start=Math.max(0,c.len-n)
        else if(/^(?:以后|之后|后|才|开始)/.test(suffix)||/延迟|延后|从第?$/.test(prefix)){
          start=n
          const u=moveTime.exec(suffix)
          if(u)stop=n+stamp(u[1],u[2])
        }else if(/^(?:内|钟内)/.test(suffix)||/持续|用时|开头|片头|前|头|开始/.test(prefix))stop=n
      }
   }
   assert(start<last&&stop>start,'动画时间超出「'+c.name+'」的长度，请缩短延迟或增加画面时长。')
   return [start,Math.min(stop,last)]
 }
 const segments=text.split(/[，；。！,;、\n]|(?:然后|同时)(?=(?:音量|旋转|向|往|放大|再|缩放|透明度))/).filter(Boolean)
 if(segments.some(x=>travel.test(x))&&segments.some(x=>offset.test(x))){
    const i=segments.findIndex(x=>travel.test(x)),j=segments.findIndex(x=>offset.test(x))
    if(i!==j){segments[j]+=segments[i];segments[i]=''}
 }
 let carry=''
 for(const phrase of segments){
   if(!phrase)continue
   if(!offset.test(phrase)&&!travel.test(phrase)&&!prop.test(phrase)&&cues.test(phrase)&&!/(?:淡入|淡出|剪辑|剪掉|剪去|转场|过渡|标题|特效|原声|裁掉|保留|删除|片长)/.test(phrase)){
     carry=phrase;continue
   }
   const clause=carry+phrase
   carry=''
   if(!clause||/保护|保留原样|不改变|保持不变|不要|不许|不动|不改|不调/.test(clause))continue
   const draw=(k:Axis,to:(v:number)=>number,from?:number,spline?:[number,number],durationClause=clause)=>{
     if(k==='db'?!audio:c.type==='audio')return
     const [start,stop]=timing(durationClause)
     const pts=l[k],a=limit(k,from??sample(pts,k,start,c[k])),b=limit(k,to(a))
     let rows=put(pts,k,start,a)
     rows=put(rows,k,stop,b).filter(p=>p.f<=start||p.f>=stop)
     rows=shape(rows,k,[start],shapeName(clause))
     if(spline)rows=rows.map(p=>p.f===start?{...p,arc:spline}:p)
     l[k]=rows;used.add(k)
   }
   const off=offset.exec(clause),curve=travel.test(clause)
   if(off||curve){
     const rel=off?Math.abs(Number(off[2]))/(off[3]==='%'?100:/左|右/.test(off[1])?w:h):.23
     const direction=off?.[1]||(/向左|往左/.test(clause)?'左':'右')
     const dx=/左|右/.test(direction),sign=/左|上/.test(direction)?-1:1
     draw(dx?'x':'y',v=>v+rel*sign,undefined,curve?[rel*sign/3,-rel*sign/3]:undefined)
     if(curve){
       const amount=/(?:弧高|弧顶|拱起|高度)(?:是|为|到)?([\d.]+)%/.exec(clause)?.[1]
       const arc=(/向下弯|向下拱|向下凹|下凸|向右拱/.test(clause)?1:-1)*(amount?clamp(+amount/100,0,1):.18)*4/3
       draw(dx?'y':'x',v=>v,undefined,[arc,arc])
     }
   }
   const scale=/(放大|缩小|缩放|推近)(?:系数|画面|比例|幅度|倍率|从|由|到|变为|为|至|调到|调至|增加|减少|到达|变到|逐步|逐渐|缓慢|慢慢|线性|匀速|动画|关键帧|成|到原来|的)*(\d+(?:\.\d+)?)(%|倍)(?:(?:逐渐|变|调|放大|缩小|增大|缩放|慢慢|增加|缓慢|匀速)*(?:至|到|为)(\d+(?:\.\d+)?)(%|倍))?/.exec(clause)
   if(scale){
     const from=Number(scale[2])/(scale[3]==='%'?100:1),to=scale[4]?Number(scale[4])/(scale[5]==='%'?100:1):from
     const relative=to<1&&scale[3]==='%'&&!/到|至|为|缩放|成/.test(scale[0])
     draw('scale',v=>relative?v*(1+(/缩小/.test(scale[1])?-to:to)):to,scale[4]?from:undefined)
   }
   const spin=/(逆时针|顺时针|旋转|转动)(?:旋转|转动|角度|逐渐|线性|慢慢|缓慢|匀速|至|到|为|从|由)*([+-]?[\d.]+)(?:度|°)(?:(?:逐渐|再|变|转|旋转|增加|调)*(?:至|到|为)([+-]?[\d.]+)(?:度|°))?/.exec(clause)
   if(spin){
     const sign=spin[1]==='逆时针'?-1:1
     draw('rotation',v=>(/到|至|为/.test(spin[0])?0:v)+sign*Number(spin[3]??spin[2]),spin[3]?Number(spin[2])*sign:undefined)
   }
   if(/透明度/.test(clause)){
     const values=Array.from(clause.slice(clause.indexOf('透明度')).matchAll(/([\d.]+)%/g),m=>Number(m[1])/100)
     if(values.length)draw('opacity',()=>values.at(-1)!,values.length>1?values[0]:undefined)
   }
   if(/音量|声音|增益/.test(clause)){
     const values=Array.from(clause.matchAll(/([+-]?[\d.]+)(?:dB|分贝)/ig),m=>Number(m[1]))
     const relative=!/(?:到|至|为)[+-]?[\d.]/.test(clause)&&/降低|增加|调高|调低|减少|减小|增大|升高|压低|减弱|增强/.test(clause)
     if(values.length)draw('db',v=>relative?v+(/降低|调低|减小|减少|压低|减弱/.test(clause)?-1:1)*Math.abs(values.at(-1)!):values.at(-1)!,values.length>1?values[0]:undefined)
   }
 }
 if(!used.size)return
 return {keys:pack(c,l),used,detail:[...used].map(k=>axes[k][0]+' '+l[k].length+' 点').join('、')}
}
