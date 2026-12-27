import {type Asset,type Clip,type Ease,assert} from '../core/model'
import {type Lattice,type JointKey,createMesh,meshPin,pinPose,poseAtPin,resizeMesh,paint} from '../core/mesh'
import {type Deform,inspectMesh,poseTime} from '../core/deform'
import {instructions,cleanPrompt,numeric,meshWords} from './intents'
type XY=[string,string]
type Action=
 | {kind:'pin';xy:XY;lock:boolean}|{kind:'area';tool:'front'|'behind'|'stiff'|'omit'|'erase';xy:XY;size:number}
 | {kind:'choose';n:number}|{kind:'frame';unit:'seconds'|'frame'|'last';f:number}
 | {kind:'move';xy:XY}|{kind:'shift';axis:'上'|'下'|'左'|'右';by:string}
 | {kind:'pose';patch:Partial<JointKey>}|{kind:'radius';value:number}|{kind:'home'}
export type MeshTask={
 clean:string;actions:Action[];edge?:boolean;count?:number;reset:boolean;fresh:boolean
 periodic?:'sway'|'breathe'|'float';amount:number;cycles:number;allowFold:boolean
}
const marker='网格变形'
const off=/(?:撤下|取消|撤销|移除|清除|关闭|删除|去掉)(?:选中的?|所选|已有|当前|上次的?|原有|片段的?)*(?:网格(?:动画|变形|形变)|木偶(?:动画|变形|形变))|恢复网格变形前的?原片/
const cue=/(?:木偶|网格)(?:局部)?(?:动画|变形|形变|摇摆|摆动|飘动|呼吸)/
const token=/(?:固定点|锚固点|锁定点|变形点|控制点|活动点|运动点|动点|图钉|前置|后置|加硬|裁除|还原单元)\s*(?:设在|放在|设为|为|在|位于|位置|[:=])?\s*\([^)]*\)(?:\s*(?:笔径|画笔半径)\s*[\d.]+\s*格?)?|(?:第\s*\d+\s*个(?:控制点|变形点|图钉)|(?:控制点|变形点|图钉)\s*#?\s*\d+(?![%度]))|(?:片段帧号?|局部帧号?|本段帧号?)\s*:?\s*[-+]?\d+(?:\.\d+)?|(?:第\s*\d+\s*帧)|(?:片段内?|本段|第)\s*\d+(?:\.\d+)?\s*秒|(?:片段)?(?:末帧|最后一帧|最后1帧)|(?:移到|移动到|拖动到|拖到|拉到|挪到|移动至|坐标设为|位移到|位置设为|移至|位置为|位置)\s*\([^)]*\)|(?:向|往)?(?:上|下|左|右)(?:移|挪|拉|推|偏|抬|压|移动|偏移)\s*\d+(?:\.\d+)?\s*(?:%|像素|px)|(?:顺时针|逆时针)?(?:旋转|转动|旋转角度|角度|转角|缩放|影响半径|控制半径|作用半径|半径)\s*(?:为|到|设为|至|[:=])?\s*[-+]?\d+(?:\.\d+)?\s*(?:%|°|度|倍)?|(?:回到?原位|还原姿势|复位姿势|回到?起点|缓入缓出|缓出|缓入|线性插值|保持插值|定格插值)|(?:固定画框|松开画框|固定边缘|边缘自由|自由边缘|解除固定边缘|允许翻折|允许折叠|重建网格|重新布点|重新建网格)|(?:长边格数|网格密度|网格长边)\s*(?:为|到|设为|[:=])?\s*\d+\s*格?|(?:幅度|摆幅|振幅)\s*(?:为|到|设为|[:=])?\s*[\d.]+\s*%|(?:循环|来回)\s*\d+\s*(?:遍|次)|(?:轻轻|轻微|轻柔|缓慢)?(?:左右)?(?:摇摆|摆动|呼吸|飘动)/gi
function coordinate(s:string):XY{
 const text=s.match(/\(([^)]*)\)/)?.[1].trim().split(/\s*[，,、]\s*|\s+/)
 assert(text&&text.length===2&&text.every(v=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:%|px|像素)?$/i.test(v)),'网格坐标请写成 (横坐标,纵坐标)，单位为像素或百分比')
 return text as XY
}
const unit=(v:string,n:number)=>parseFloat(v)/(v.endsWith('%')?100:n)
const val=(v:string)=>Number(v.match(/[-+]?\d+(?:\.\d+)?/)?.[0])
export function meshAction(raw:string):MeshTask|undefined{
 const text=instructions(raw)
 if(!meshWords.test(text)||/只(?:需要|做)?(?:审片|检查)|仅(?:做|需)?(?:审片|检查)|不(?:要|需要)?(?:修改|改动)/.test(cleanPrompt(raw)))return
 const reset=off.test(text),fresh=/重建网格|重新布点|重新建网格/.test(text)
 const task:MeshTask={actions:[],clean:'',reset,fresh,amount:.026,cycles:1,allowFold:false}
 if(/摇摆|摆动/.test(text))task.periodic='sway'
 else if(/呼吸/.test(text))task.periodic='breathe'
 else if(/飘动/.test(text))task.periodic='float'
 const first=text.search(cue)
 let n=0
 const add=(action:Action)=>{task.actions.push(action)}
 for(const m of text.matchAll(token)){
   const v=m[0].trim(),i=m.index||0
   if(i<first&&!/^(?:固定点|控制点|动点|运动点|图钉|变形点|活动点|加硬|前置|后置|重建网格|网格密度|固定画框|允许翻折)/.test(v))continue
   if(/^(?:固定点|锚固点|锁定点|变形点|控制点|活动点|动点|运动点|图钉)/.test(v)&&v.includes('(')){
     add({kind:'pin',lock:/固定|锚固|锁定/.test(v),xy:coordinate(v)});n++
   }else if(/^(?:加硬|前置|后置|裁除|还原单元)/.test(v)){
     const radius=v.match(/(?:笔径|画笔半径)\s*([\d.]+)/)
     const size=radius?Number(radius[1]):1
     assert(Number.isFinite(size)&&size>=0&&size<=9,'网格画笔半径需在 0 到 9 格')
     add({kind:'area',tool:v.startsWith('加硬')?'stiff':v.startsWith('后置')?'behind':v.startsWith('前置')?'front':v.startsWith('还原')?'erase':'omit',xy:coordinate(v),size})
   }else if(/(?:控制点|变形点|图钉)/.test(v))add({kind:'choose',n:val(v)-1})
   else if(/末帧|最后/.test(v))add({kind:'frame',unit:'last',f:0})
   else if(/帧|秒/.test(v))add({kind:'frame',unit:v.includes('秒')?'seconds':'frame',f:val(v)-Number(v.startsWith('第')&&v.includes('帧'))})
   else if(v.includes('('))add({kind:'move',xy:coordinate(v)})
   else if(/^(?:向|往)?[上下左右]/.test(v)&&/[像素%]|px/i.test(v))add({kind:'shift',axis:v.match(/[上下左右]/)![0] as '上'|'下'|'左'|'右',by:v.match(/\d+(?:\.\d+)?\s*(?:%|像素|px)/i)![0].replace(/\s/g,'')})
   else if(/转|角度|转角/.test(v))add({kind:'pose',patch:{turn:(v.startsWith('逆')?-1:1)*val(v)}})
   else if(/缩放/.test(v))add({kind:'pose',patch:{scale:val(v)/(v.endsWith('倍')?1:100)}})
   else if(/半径/.test(v))add({kind:'radius',value:val(v)/100})
   else if(/原位|还原姿势|复位姿势|起点/.test(v))add({kind:'home'})
   else if(/插值|缓入|缓出/.test(v)){
      const ease:Ease=v==='缓入缓出'?[0,1]:v==='缓入'?[0,.36]:v==='缓出'?[.64,1]:v.startsWith('线性')?[1/3,2/3]:'hold'
      add({kind:'pose',patch:{ease}})
   }else if(/画框|边缘/.test(v))task.edge=/^固定/.test(v)
   else if(/长边|密度/.test(v))task.count=val(v)
   else if(/允许/.test(v))task.allowFold=true
   else if(/幅/.test(v))task.amount=val(v)/100
   else if(/循环|来回/.test(v))task.cycles=val(v)
 }
 assert(n<=64&&task.actions.length<=500,'网格指令过长，请减少控制点或关键帧')
 if(task.count!=null)assert(task.count>=4&&task.count<=46,'网格长边格数需在 4 到 46')
 assert(task.amount>0&&task.amount<=.4&&task.cycles>=1&&task.cycles<=50,'循环次数需在 1 至 50，动作幅度要大于 0 且不超过 40%')
 assert(!reset||!task.actions.length&&!task.periodic,'请将撤下网格与修改姿势分开处理')
 // Only the mesh interpreter receives local coordinates. Keep unrelated
 // editorial requests (including quoted titles) intact for the main planner.
 const clean=(section:string)=>{
   const pos=section.search(cue)
   if(pos<0)return section
   const left=section.slice(0,pos),tail=numeric(section.slice(pos))
   const head=left.replace(/(?:撤下|取消|撤销|移除|清除|关闭|删除|去掉|恢复)(?:选中的?|所选|已有|当前|上次的?|原有|片段的?)*$/,'').replace(token,v=>/固定点|控制点|前置|后置|加硬|网格|图钉/.test(v)?' ':v)
   const body=tail.replace(cue,'').replace(token,' ').replace(/前的?原片/g,' ')
   return head+marker+' '+body
 }
 const quotes:string[]=[]
 const source=raw.replace(/[“「『"‘']([^”」』"’'\n]*)[”」』"’']/g,v=>{quotes.push(v);return '\u0001'+(quotes.length-1)+'\u0002'})
 task.clean=clean(source).replace(/\u0001(\d+)\u0002/g,(_,n)=>quotes[Number(n)]).replace(/\s+/g,' ').trim()
 return task
}
export function applyMeshPlan(task:MeshTask,o:Deform,c:Clip,source:Asset,fps:number){
 const {actions,edge,count}=task
 const aspect=source.w/source.h,base=task.fresh?createMesh(aspect):structuredClone(o.mesh)
 let m:Lattice=count?resizeMesh(base,aspect,count):base
 if(edge!==undefined)m.edge=edge
 let active=-1,frame=0,hasPose=false,modified=edge!=null||count!=null
 const key=()=>poseTime(o,frame,fps,c.speed)
 function pin(){
    if(active<0&&m.pins.filter(x=>!x.locked).length===1)active=m.pins.findIndex(x=>!x.locked)
    assert(active>=0&&active<m.pins.length,'请指定控制点，如「控制点 (50%,35%)，片段帧 15 移到 (55%,38%)」或「控制点 2」')
    assert(!m.pins[active].locked,'控制点 '+(active+1)+' 已锁定，未改变原姿势。')
    return m.pins[active]
 }
 function pose(patch:Partial<JointKey>){
    const p=pin(),next=pinPose(p,key(),patch)
    if((patch.turn||patch.scale!=null&&patch.scale!==1)&&!p.radius)next.radius=.13
    m.pins[active]=next;hasPose=modified=true
 }
 function put(x:number,y:number,lock:boolean){
    assert(x>=0&&x<=1&&y>=0&&y<=1,'控制点原位需落在画面上，百分比请带 %')
    assert(!m.pins.some(v=>Math.hypot((v.x-x)*source.w,(v.y-y)*source.h)<.01),'原位已有图钉，请按控制点序号指定修改，或写「重新布点」。')
    const q=meshPin(x,y,(lock?'固定点 ':'控制点 ')+(m.pins.length+1),o.first)
    if(lock)q.locked=true
    m.pins.push(q);modified=true
    if(!lock)active=m.pins.length-1
 }
 for(const a of actions){
    switch(a.kind){
      case 'pin':put(unit(a.xy[0],source.w),unit(a.xy[1],source.h),a.lock);frame=0;break
      case 'area':{
         const x=unit(a.xy[0],source.w),y=unit(a.xy[1],source.h)
         assert(x>=0&&y>=0&&x<=1&&y<=1,'加硬与前后区域需位于画面内')
         m=paint(m,x,y,a.size,a.tool);modified=true;break
      }
      case 'choose':assert(a.n>=0&&a.n<m.pins.length,'控制点不存在，序号从 1 起算');active=a.n;frame=0;break
      case 'frame':{
         frame=a.unit==='seconds'?Math.round(a.f*fps):a.unit==='last'?c.len-1:a.f
         assert(Number.isInteger(frame)&&frame>=0&&frame<c.len,'片段帧超出范围，请使用从 0 到 '+(c.len-1)+' 的整数')
         break
      }
      case 'pose':pose(a.patch);break
      case 'radius':{const p=pin();p.radius=a.value;modified=true;break}
      case 'home':{const p=pin();pose({x:p.x,y:p.y,scale:1,turn:0});break}
      case 'move':pose({x:unit(a.xy[0],source.w),y:unit(a.xy[1],source.h)});break
      case 'shift':{
        const p=pin(),at=poseAtPin(p,key()),x=a.axis==='左'||a.axis==='右'
        const n=unit(a.by,x?source.w:source.h)*(a.axis==='左'||a.axis==='上'?-1:1)
        pose(x?{x:at.x+n}:{y:at.y+n});break
      }
    }
 }
 if(task.periodic){
    assert(!hasPose,'循环动作和指定姿势请分别设置，避免覆盖关键帧。')
    assert(c.len>=task.cycles*4+1,'没有足够帧数完成循环，请减少循环次数')
    if(!m.pins.length||m.pins.every(x=>x.locked)){
      if(!m.pins.length){
       put(.34,.76,true);put(.66,.76,true)
      }
      put(.5,.36,false)
    }
    const p=pin()
    assert(!p.keys.some(k=>k.time>o.first+1e-6&&k.time<o.first+o.count/o.fps),'该点已有姿势，请新建控制点，或写「重新布点」。')
    p.radius||=.16
    const n=task.cycles*4,kind=task.periodic
    for(let i=0;i<=n;i++){
       frame=Math.round((c.len-1)*i/n)
       const t=[0,1,0,-1][i%4]*task.amount
       pose({x:p.x+(kind==='sway'?t:0),y:p.y-(kind==='float'?t:kind==='breathe'?t*.35:0),turn:kind==='sway'?t*115:0,scale:kind==='breathe'?1+t:1,ease:i%2===1?[0,.52]:[.48,1]})
    }
 }
 assert(modified&&m.pins.length,'请说明要如何移动，如「网格变形，控制点 (50%,36%)，末帧右移 4%」。')
 assert(hasPose||o.mesh.pins.length&&!task.fresh,'至少设置一个姿势或循环动作')
 inspectMesh(m)
 return {...o,mesh:m}
}
