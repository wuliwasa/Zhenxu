
/** Stateful 48 kHz track insert processing shared by the monitor and render worker.
 * Input is always existing stereo PCM. No oscillator or synthetic source. */
import {clamp} from './model'
type Param=[label:string,initial:number,min:number,max:number,unit:string,step:number]
const fx=(label:string,help:string,...params:Param[])=>({label,help,params})
const hz=(value:number):Param=>['中心频率',value,24,20000,'Hz',1]
const amount=(label:string,v:number):Param=>[label,v,0,100,'%',1]
const attack:Param=['启动',5,.2,100,'ms',.1],release:Param=['释放',150,8,1500,'ms',1]
export const rackSpecs={
 peak:fx('参数均衡','选择中心频率，Q 值越大影响的频段越窄。',hz(1250),['增益',3,-24,18,'dB',.1],['Q 值',1.35,.2,24,'',.05]),
 lowpass:fx('低通','保留截止频率以下的声音，模拟远处声或电话。',hz(3800),['Q 值',.71,.3,6,'',.01]),
 highpass:fx('高通','削弱低频振动或录音中的风噪。',hz(95),['Q 值',.71,.3,6,'',.01]),
 notch:fx('陷波','压制单个持续的啸叫或蜂鸣频率。',hz(1000),['Q 值',9,.5,50,'',.1]),
 hum:fx('工频抑制','按本地电源频率抑制基频与倍频。',['基频',50,50,60,'Hz',10],['谐波数量',4,1,8,'',1],['Q 值',18,4,50,'',1]),
 gate:fx('噪声门','低于阈值时逐渐衰减，避免突然切断句尾。',['开门阈值',-38,-75,-10,'dB',1],['衰减',24,0,72,'dB',1],attack,['保持',56,0,500,'ms',1],release),
 comp:fx('动态压缩','左右声道联动，按阈值与比例压缩动态。',['阈值',-20,-60,0,'dB',.5],['压缩比',3,1,20,'∶1',.1],attack,release,['补偿',2,-12,18,'dB',.1]),
 deess:fx('齿音抑制','跟踪高频齿音，只在超过阈值时压低该频段。',['检测频率',5700,2400,12000,'Hz',10],['阈值',-28,-60,-6,'dB',1],['最大衰减',7,0,18,'dB',.5],['释放',65,10,300,'ms',1]),
 drive:fx('软饱和','对峰值做平滑削波，让已有声音更密实。',['推动',7,0,30,'dB',.5],amount('混合',35),['输出',-2,-24,6,'dB',.5]),
 width:fx('立体声宽度','100% 为原声，0% 折叠至单声道。',['宽度',125,0,200,'%',1],['中置信号',0,-24,6,'dB',.5]),
 delay:fx('立体声延迟','按给定毫秒数回放输入，反馈控制衰减，交叉控制左右跳动。',['延迟',210,5,1500,'ms',1],['反馈',29,0,88,'%',1],amount('交叉',70),amount('混合',22)),
 hall:fx('空间混响','使用四路扩散延迟模拟早反射与尾音。',['预延迟',12,0,220,'ms',1],['空间尺寸',63,10,100,'%',1],['衰减时间',1.35,.12,7,'秒',.01],amount('高频阻尼',42),amount('混合',17))
}
export type AudioKind=keyof typeof rackSpecs
export type Insert={kind:AudioKind;off?:boolean;v:number[]}
export type Rack={off?:boolean;effects:Insert[]}
export const hasRack=(rack?:Rack):rack is Rack=>!!rack&&!rack.off&&rack.effects.some(x=>!x.off)
export function insert(kind:AudioKind,params?:number[]):Insert{
 return {kind,v:rackSpecs[kind].params.map(([,v,lo,hi],i)=>clamp(params?.[i]??v,lo,hi))}
}
export const soundPresets:{label:string;effects:Insert[]}[]=[
 {label:'采访清理',effects:[insert('highpass',[75]),insert('gate',[-46,16,2,97,205]),insert('deess'),insert('comp',[-17,2.7,11,180,2])]},
 {label:'电话听筒',effects:[insert('highpass',[400]),insert('lowpass',[3200]),insert('peak',[1650,4,2]),insert('drive',[7,20,-1]),insert('width',[0])]},
 {label:'小房间',effects:[insert('hall',[5,34,.65,54,18])]},
 {label:'大厅回声',effects:[insert('delay',[165,18,78,14]),insert('hall',[37,91,2.6,34,28])]},
 {label:'远景环境声',effects:[insert('lowpass',[3900]),insert('width',[141,-1]),insert('hall',[19,74,1.72,65,21])]}
]
export function validRack(r?:Rack){
 return r==null||typeof r==='object'&&(r.off==null||typeof r.off==='boolean')&&Array.isArray(r.effects)&&r.effects.length<=12&&r.effects.every(x=>x&&Object.hasOwn(rackSpecs,x.kind)&&(x.off==null||typeof x.off==='boolean')&&Array.isArray(x.v)&&x.v.length===rackSpecs[x.kind].params.length&&x.v.every((v:number,i:number)=>{
    const [,base,lo,hi]=rackSpecs[x.kind].params[i]
    return Number.isFinite(v)&&v>=lo&&v<=hi
 }))
}
const rate=48000
const db=(n:number)=>Math.pow(10,n/20)
const pole=(ms:number)=>Math.exp(-1/(.001*rate*ms))
const n=(ms:number)=>Math.round(rate*ms/1000)
type Process=(l:Float32Array,r:Float32Array,len:number)=>void
export function biquad(kind:AudioKind,f:number,q:number,gain=0){
 const a=Math.pow(10,gain/40),angle=2*Math.PI*f/rate,alpha=Math.sin(angle)/(2*q),c=Math.cos(angle)
 if(kind==='peak')return [1+alpha*a,-2*c,1-alpha*a,1+alpha/a,-2*c,1-alpha/a]
 if(kind==='lowpass')return [(1-c)/2,1-c,(1-c)/2,1+alpha,-2*c,1-alpha]
 if(kind==='highpass')return [(1+c)/2,-1-c,(1+c)/2,1+alpha,-2*c,1-alpha]
 return [1,-2*c,1,1+alpha,-2*c,1-alpha]
}
export function filters({kind,v}:Insert){
 if(kind==='hum')return Array.from({length:Math.round(v[1])},(_,i)=>biquad('notch',v[0]*(i+1),v[2]))
 if(kind==='peak')return [biquad(kind,v[0],v[2],v[1])]
 return ['lowpass','highpass','notch'].includes(kind)?[biquad(kind,v[0],v[1])]:[]
}
function section(params:number[]):Process{
 const [a,b,c,one,d,e]=params.map(v=>v/params[3])
 let u=0,v=0,h=0,j=0
 return (l,r,len)=>{
   for(let i=0;i<len;i++){
     const x=l[i],y=r[i],left=x*a+u,right=y*a+h
     u=b*x+v-d*left;v=c*x-e*left
     h=b*y+j-d*right;j=c*y-e*right
     l[i]=left;r[i]=right
   }
   if(Math.abs(u)+Math.abs(v)+Math.abs(h)+Math.abs(j)<1e-22)u=v=h=j=0
 }
}
function effect(x:Insert):Process{
 const [a,b,c,d,e]=x.v
 if(x.kind==='width'){
   const side=a*.005,mid=db(b)*.5
   return (l,r,len)=>{for(let i=0;i<len;i++){const m=(l[i]+r[i])*mid,s=(l[i]-r[i])*side;l[i]=m+s;r[i]=m-s}}
 }
 if(x.kind==='drive'){
   const drive=db(a),level=db(c),wet=.01*b/Math.tanh(drive),dry=1-.01*b
   return (l,r,len)=>{for(let i=0;i<len;i++){l[i]=level*(l[i]*dry+Math.tanh(l[i]*drive)*wet);r[i]=level*(r[i]*dry+Math.tanh(r[i]*drive)*wet)}}
 }
 if(x.kind==='gate'){
   const open=db(a),floor=db(-b),up=pole(c),down=pole(e),hold=n(d)
   let level=floor,count=0
   return (l,r,len)=>{
     for(let i=0;i<len;i++){
       const value=Math.max(Math.abs(l[i]),Math.abs(r[i]))
       if(value>=open||count&&value>=open*.63)count=hold+1
       if(count){level=1-(1-level)*up;count--}else level=floor+(level-floor)*down
       l[i]*=level;r[i]*=level
     }
   }
 }
 if(x.kind==='comp'){
   const threshold=db(a),ratio=1/b-1,up=pole(c),down=pole(d),trim=db(e)
   let level=1
   return (l,r,len)=>{
     for(let i=0;i<len;i++){
       const peak=Math.max(Math.abs(l[i]),Math.abs(r[i]))/threshold
       const g=peak>1?Math.pow(peak,ratio):1
       level=g+(level-g)*(g<level?up:down)
       l[i]*=trim*level;r[i]*=trim*level
     }
   }
 }
 if(x.kind==='deess'){
   const threshold=db(b),min=db(-c),down=pole(d),up=pole(.36)
   const [a0,a1,a2,k,b1,b2]=biquad('highpass',a,.65)
   let level=1,m=0,u=0,v=0,h=0
   return (l,r,len)=>{for(let i=0;i<len;i++){
     const left=(l[i]*a0+m)/k,right=(r[i]*a0+u)/k
     m=a1*l[i]+v-b1*left;u=a1*r[i]+h-b1*right;v=a2*l[i]-b2*left;h=a2*r[i]-b2*right
     const peak=Math.max(Math.abs(left),Math.abs(right)),g=peak>threshold?Math.max(min,threshold/peak):1
     level=g+(level-g)*(g<level?up:down)
     l[i]-=left*(1-level);r[i]-=right*(1-level)
   }}
 }
 if(x.kind==='delay'){
   const left=new Float32Array(n(a)),right=new Float32Array(n(a)),wet=d*.01,repeat=b*.01,cross=c*.01
   let j=0
   return (l,r,len)=>{for(let i=0;i<len;i++){
      const ml=left[j],mr=right[j],sl=ml+cross*(mr-ml),sr=mr+cross*(ml-mr)
      left[j]=l[i]+sl*repeat;right[j]=r[i]+sr*repeat
      l[i]=l[i]*(1-wet)+sl*wet;r[i]=r[i]*(1-wet)+sr*wet
      if(++j===left.length)j=0
   }}
 }
 if(x.kind==='hall'){
   const pre=new Float32Array(n(a)),wet=e*.01,damp=.92*d*.01
   const delays=[1447,1747,2011,2333].map(z=>new Float32Array(Math.round(z*(.4+b*.009))|1))
   const decay=delays.map(v=>Math.pow(10,-3*v.length/(c*rate)))
   const ptr=[0,0,0,0],last=[0,0,0,0]
   let j=0
   return (l,r,len)=>{for(let i=0;i<len;i++){
      let clean=(l[i]+r[i])*.5
      if(pre.length){const q=pre[j];pre[j]=clean;clean=q;if(++j===pre.length)j=0}
      let sum=0
      for(let k=0;k<4;k++){last[k]=last[k]*damp+delays[k][ptr[k]]*(1-damp);sum+=last[k]}
      // Orthogonal feedback matrix. Decay is specified at -60 dB.
      for(let k=0;k<4;k++){
         delays[k][ptr[k]]=clean*.52+(last[k]-sum*.5)*decay[k]
         if(++ptr[k]===delays[k].length)ptr[k]=0
      }
      l[i]=l[i]*(1-wet)+wet*(last[0]+last[1]-last[2])
      r[i]=r[i]*(1-wet)+wet*(last[2]+last[3]-last[0])
   }}
 }
 const sections=filters(x).map(section)
 return (l,r,len)=>{for(const q of sections)q(l,r,len)}
}
export class StereoRack{
 private process:Process[]
 constructor(r?:Rack){this.process=hasRack(r)?r.effects.filter(v=>!v.off).map(effect):[]}
 run(l:Float32Array,r:Float32Array,len=l.length){
   for(const fx of this.process)fx(l,r,len)
   for(let i=0;i<len;i++){
     const x=l[i],y=r[i]
     if(!Number.isFinite(x)||!Number.isFinite(y))l[i]=r[i]=0
   }
 }
}

export function preRoll(rack?:Rack){
 if(!hasRack(rack))return 0
 let seconds=.72
 for(const x of rack.effects)if(!x.off){
   const [a,b,c,d,e]=x.v
   switch(x.kind){
    case 'delay':seconds+=a*.001*(b>0?Math.ceil(Math.log(1e-6)/Math.log(.01*b)):1);break
    case 'hall':seconds+=a*.001+c*2.2;break
    case 'gate':seconds+=d*.001+e*.014;break
    case 'comp':case 'deess':seconds+=d*.014;break
    case 'hum':seconds+=c*4.5/a;break
    case 'notch':seconds+=b*4.5/a;break
    case 'peak':seconds+=c*4.5/a;break
    default:seconds+=.15
   }
 }
 return seconds
}
