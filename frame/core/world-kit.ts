
import {type NodeKey,type CameraKey,type LightKey,type World,type Kind3D,type Thing,type Light3D,type Surface3D,solids,key3d} from './world'
import {fieldStyle} from './field3d'
import {uid,clamp} from './model'
export const finishes=[
 ['香槟金','#efbf72','#966135',.88,.32,.24,0],
 ['拉丝银','#cadaea','#68798d',.9,.39,.17,0],
 ['珊瑚漆','#ee6639','#ae2f15',.18,.24,.75,0],
 ['青瓷','#a1f6de','#58ac9b',.06,.29,.61,0],
 ['冰蓝','#97e1ff','#185cad',.62,.22,.52,.1],
 ['红铜','#d88755','#6f3321',.94,.37,.2,0],
 ['炭黑','#242932','#191d24',.3,.42,.06,0],
 ['象牙白','#eee9e1','#acaba0',.1,.53,.11,0],
 ['琉璃紫','#aa8bfa','#513187',.63,.25,.65,0],
 ['黑铬','#6f757e','#232b31',.98,.16,.36,0],
 ['霓虹青','#6affe5','#21c8da',.28,.25,.38,1.4],
 ['磨砂蓝','#235ab5','#0b334a',.36,.53,.07,0]
] as const
export function finish(i:number):Surface3D{
 const [,front,edge,metal,rough,clear,glow]=finishes[i]||finishes[0]
 return {front,edge,metal,rough,clear,glow,wire:false}
}
export function pose3d(f=0,v:Partial<NodeKey>={}):NodeKey{
 return {x:0,y:0,z:0,rx:0,ry:0,rz:0,scale:1,opacity:1,ease:[0,1],...v,f}
}
export function camera3d(f=0,v:Partial<CameraKey>={}):CameraKey{
 return {x:0,y:0,z:0,yaw:0,pitch:0,roll:0,distance:1800,lens:40,focus:0,iris:0,ease:[0,1],...v,f}
}
export function light3d(v:Partial<LightKey>={},color='#fff2dc',name='主光',shadow=true):Light3D{
 return {id:uid(),name,kind:'direction',color,shadow,keys:[{x:-620,y:840,z:520,tx:0,ty:0,tz:0,intensity:2.3,angle:32,f:0,ease:[0,1],...v}]}
}
export function newThing(kind:Kind3D,n:number,material=0,pose:Partial<NodeKey>={}):Thing{
 const o:Thing={id:uid(),name:solids[kind],kind,first:0,last:n-1,keys:[pose3d(0,pose)],w:460,h:460,d:460,round:32,cast:true,receive:true,material:finish(material)}
 if(kind==='text')Object.assign(o,{name:'帧序',d:48,text:{text:'帧序',family:'Microsoft YaHei UI',bold:true,italic:false,size:280,align:'center',leading:1.28,bevel:3}})
 if(kind==='particles'){
    const {field,w,h,d,x,y,z,name}=fieldStyle(0)
    Object.assign(o,{field,w,h,d,name,cast:false,receive:false,keys:[pose3d(0,{x,y,z})]})
 }
 if(kind==='model')o.h=640
 if(kind==='torus'){o.d=36;o.w=640}
 if(kind==='knot'){o.d=68;o.w=510}
 if(kind==='plane'){o.w=912;o.h=514;o.d=1}
 return o
}
export const sequences3=['光影片名','双环装置','陶瓷展台','微光轨迹','旋转标识','字牌入场','极简片尾'] as const
export function startWorld(w:number,h:number,fps:number,frames:number,preset=0,title?:string):World{
 const last=frames-1,r=Math.min(1,w/h*1.1),fit=Math.min(1,w/h*.82)
 const d:World={w,h,fps,frames,bg:'#101722',name:sequences3[preset]||'三维合成',transparent:true,ambient:.35,studio:1.7,exposure:1.05,shutter:0,samples:1,
    ground:'off',floor:-350,floorColor:'#32383e',nodes:[],camera:[camera3d()],lights:[light3d(),light3d({x:480,y:460,z:-720,intensity:3.1},'#b5d4ff','轮廓光',false),light3d({x:800,y:-260,z:600,intensity:.9},'#fff7ee','辅光',false)]}
 const add=(kind:Kind3D,index:number,values:Partial<NodeKey>={})=>{
    const item=newThing(kind,frames,index,values);d.nodes.push(item);return item
 }
 const text=(word:string,index:number,values:Partial<NodeKey>={},size=300)=>{
   const item=add('text',index,values),t=item.text!
   t.text=title||word;item.name=t.text.split('\n')[0].trim().slice(0,44)||'立体字'
   const len=Math.max(...t.text.split('\n').map(a=>a.replace(/[^\x00-\xff]/g,'--').length/2))
   t.size=Math.max(8,Math.min(size,880*w/h/Math.max(1,len),800/t.text.split('\n').length));t.bevel=Math.min(t.size/130,3.6)
   item.d=t.size*.164
   return item
 }
 const end=(item:Thing,to:Partial<NodeKey>)=>{item.keys=key3d(item.keys,{...item.keys[0],...to,f:last})}
 const pan=(a:Partial<CameraKey>,b:Partial<CameraKey>)=>d.camera=key3d([camera3d(0,a)],camera3d(last,b))
 if(preset===0){
   const item=text('帧 序',0,{rx:5,ry:-18,y:0},358)
   const t=item.text!
   t.family='SimSun';t.bold=true
   end(item,{ry:4,rx:-3})
   pan({yaw:-9,distance:2240,pitch:2},{yaw:-3,distance:1730,pitch:3})
   d.lights[0].keys=key3d(d.lights[0].keys,{...d.lights[0].keys[0],x:1100,y:300,f:last})
 }else if(preset===1){
   const root=add('empty',0,{scale:r,ry:-18})
   end(root,{ry:342})
   const cube=add('brick',4,{rx:25,ry:32,rz:3})
   cube.parent=root.id;cube.w=cube.h=cube.d=350;cube.round=59
   for(const [i,k] of [1,0].entries()){
     const hoop=add('torus',k,{rx:i===0?59:-51,ry:i===1?-38:16,rz:12})
     hoop.parent=root.id;hoop.w=760+116*i;hoop.d=44
   }
   d.camera=[camera3d(0,{pitch:8})]
 }else if(preset===2){
   const root=add('empty',0,{scale:fit})
   const disc=add('tube',6,{y:-325})
   disc.w=disc.d=950;disc.h=104;disc.parent=root.id
   const trim=add('tube',0,{y:-287});trim.parent=root.id;trim.w=trim.d=960;trim.h=13
   const knot=add('knot',3,{rx:25,ry:-18,y:105})
   knot.parent=root.id;knot.d=94;knot.w=422
   end(knot,{ry:342})
   d.ground='solid';d.floor=-377*fit;d.floorColor='#253542';d.bg='#101d24';d.transparent=false
   d.exposure=.82;d.studio=1.1
   pan({pitch:13,yaw:18,distance:2270},{pitch:20,yaw:-12,distance:2130})
 }else if(preset===3){
   const a=add('empty',6,{scale:r,rx:-12,ry:22})
   const b=add('sphere',9);b.parent=a.id
   b.w=340
   const hoop=add('torus',10,{rx:68});hoop.parent=a.id;hoop.d=9;hoop.w=746
   for(let i=0;i<5;i++){
      const ring=add('empty',0,{rx:68,rz:72*i})
      ring.parent=a.id
      const seed=add('sphere',[1,10,0,1,10][i],{x:370})
      seed.parent=ring.id;seed.w=[66,30,110,47,38][i]
      ring.keys[0].ease=undefined;end(ring,{rz:72*i+360})
   }
   pan({yaw:-15,pitch:-20},{yaw:12,pitch:38})
 }else if(preset===4){
   const a=add('crystal',5,{rx:13,ry:-8,scale:r*1.38})
   a.keys[0].ease=undefined
   end(a,{rx:373,ry:712})
 }else if(preset===5){
   const a=add('empty',0,{rx:72,rz:-9,y:-380,scale:.75})
   const tag=add('brick',2)
   tag.parent=a.id;tag.w=1130*fit;tag.d=90;tag.h=364*fit;tag.round=42;d.exposure=.82;d.studio=.86
   const word=text('新章',7,{z:45},218*fit);word.parent=a.id
   a.keys[0].ease=[.5,1.14]
   end(a,{rx:0,rz:0,y:0,scale:1})
   if(last>6)a.keys=key3d(a.keys,pose3d(Math.round(last*.44),{rx:-6,rz:2,y:12}))
 }else{
   const word=text('未完待续',1,{scale:.96,opacity:0},178)
   end(word,{scale:1.08,opacity:0})
   if(last>4)word.keys=[word.keys[0],pose3d(Math.round(last*.23),{scale:.99}),pose3d(Math.round(last*.77),{scale:1.04}),word.keys[1]]
   else word.keys=[pose3d(0)]
   d.bg='#0f1622';d.transparent=false
 }
 return d
}
