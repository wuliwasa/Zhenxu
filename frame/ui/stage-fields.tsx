import React from 'react'
import {Diamond,Plus,Trash2,ChevronLeft,ChevronRight,Dices} from 'lucide-react'
import {clamp,curveNames} from '../core/model'
import {type Element,type Vector,type Emitter,type Pose,type Swatch,type Program,type Knot,sample,keyOn,emitters,grains,glyphs,composites,retimeLayer} from '../core/stage'
import {bezierOutline,setShapeKey,removeShapeKey,reverseVertices,shapeAt} from '../core/morph'
import {lettering,pathFonts,wordFit,wordAlign,wordAngle,wordIntro,type Lettering} from '../core/path-type'
import {Button,Icon,Switch,NumberBox,Text,Select} from './common'

export type Change=Partial<Omit<Vector,'type'>&Omit<Emitter,'type'>>
export type Patch=(value:Change,label?:string)=>void
type Shared={row:Element;update:Patch;f:number;d:Program;seek:(f:number)=>void}
type SliderProps={label:string;value:number;lo:number;hi:number;step?:number;unit?:string;set:(v:number)=>void;scale?:number;rmin?:number;rmax?:number}
export function Dial({label,value,lo,hi,set,step=1,unit='',scale=1,rmin,rmax}:SliderProps){
  const v=Number((value*scale).toFixed(5))
  return <div className="art-dial">
    <span>{label}</span>
    <input type="range" aria-label={label+'滑杆'} min={rmin??lo} max={rmax??hi} step={step} value={clamp(v,rmin??lo,rmax??hi)} onChange={e=>set(+e.target.value/scale)}/>
    <NumberBox label={label} value={v} min={lo} max={hi} step={step} unit={unit} digits={step<.1?3:step<1?2:1} onChange={v=>set(v/scale)}/>
  </div>
}
export function poseAt(row:Element,frame:number){
 const f=clamp(frame-row.first,0,row.len-1)
 return {...sample(row.keys,f),f}
}
export function animate(row:Element,frame:number,o:Partial<Pose>,write:boolean){
 const k=poseAt(row,frame)
 return {keys:row.keys.length===1&&!write?[{...row.keys[0],...o}]:keyOn(row,k.f,o)}
}
function Colors({row,update}:{row:Element;update:Patch}){
 const colors=row.colors
 return <div className="art-colors"><span>{row.type==='shape'?'渐变填充':'粒子色组'}</span><div>
 {colors.map((color,i)=><input key={i} type="color" aria-label={'颜色 '+(i+1)} value={color} title={'颜色 '+(i+1)+' · 右键移除'} onChange={e=>update({colors:colors.map((c,n)=>n===i?e.target.value:c) as Swatch},'color'+i)} onContextMenu={e=>{e.preventDefault();if(colors.length>1)update({colors:colors.filter((c,n)=>n!==i) as Swatch})}}/>)}
 <Icon icon={Plus} size={14} title="添加颜色" disabled={colors.length===8} onClick={()=>update({colors:[...colors,'#ffffff']})}/>
 <Icon icon={Trash2} size={13} title="移除末色" disabled={colors.length<=1} onClick={()=>update({colors:colors.slice(0,-1) as Swatch})}/>
 </div></div>
}
export function MotionFields({row,update,f,seek,write,toggle}:{row:Element;update:Patch;f:number;seek:(i:number)=>void;write:boolean;toggle:(w:boolean)=>void}){
 const k=poseAt(row,f),current=row.keys.find(key=>key.f===k.f)
 const prev=row.keys.findLast(key=>key.f<k.f),next=row.keys.find(key=>key.f>k.f)
 const modify=(value:Partial<Pose>,key?:string)=>update(animate(row,f,value,write),key)
 const slider=(prop:Exclude<keyof Pose,'ease'>,label:string,lo:number,hi:number,step=1,unit='',scale=1,rmin?:number,rmax?:number)=>
   <Dial label={label} value={k[prop]} set={v=>modify({[prop]:v},'key-'+prop)} {...{lo,hi,step,unit,scale,rmin,rmax}}/>
 const ease=Object.keys(curveNames).find(n=>JSON.stringify(curveNames[n][1])===JSON.stringify(k.ease))||'custom'
 const out=f<row.first||f>=row.first+row.len
 return <>
  <div className="between"><Switch checked={write} onChange={toggle}>自动加帧</Switch><small>局部第 {k.f} 帧</small></div>
  <div className="between">
   <Icon icon={ChevronLeft} title="上一个动效关键帧" disabled={!prev} onClick={()=>seek(row.first+prev!.f)}/>
   <Button icon={Diamond} className={current?'sub':''} size={14} disabled={!!current&&row.keys.length===1||out} onClick={()=>update({keys:current?row.keys.filter(key=>key.f!==k.f):keyOn(row,k.f)})}>{current?'移除关键帧':'添加关键帧'}</Button>
   <Icon icon={ChevronRight} title="下一个动效关键帧" disabled={!next} onClick={()=>seek(row.first+next!.f)}/>
  </div>
  {out&&<button className="link" onClick={()=>seek(row.first+k.f)}>已在图层范围外，回到图层</button>}
  <fieldset disabled={out} className="art-stack">
   <div className="between"><span>至下一帧</span><Select label="关键帧曲线" value={ease} onChange={k=>modify({ease:k==='custom'?[.22,.86]:curveNames[k][1]})} items={[...Object.entries(curveNames).map(([k,[s]])=>[k,s] as [string,string]),['custom','自定义曲线']]}/></div>
   {Array.isArray(k.ease)&&<><Dial value={k.ease[0]} label="出点斜率" set={v=>modify({ease:[v,(k.ease as number[])[1]]},'out')} lo={0} hi={1} step={.01}/>
    <Dial value={k.ease[1]} label="入点控制" set={v=>modify({ease:[(k.ease as number[])[0],v]},'in')} lo={0} hi={1} step={.01}/></>}
   <h4>{row.type==='shape'?'位置与变换':'发射器运动'}</h4>
   {slider('x','水平位置',-400,500,.1,'%',100,0,100)}
   {slider('y','垂直位置',-400,500,.1,'%',100,0,100)}
   {slider('scale','整体缩放',0,2000,.1,'%',100,0,200)}
   {slider('rot','旋转',-36000,36000,.1,'°',1,-360,360)}
   {slider('alpha','透明度',0,100,.1,'%',100)}
   {row.type==='shape'&&<><h4>修剪路径</h4>
    {slider('start','起始',0,100,.1,'%',100)}
    {slider('end','结束',0,100,.1,'%',100)}
    {slider('offset','路径偏移',-36000,36000,.1,'°',360,-360,360)}
    <small>首尾相接时，偏移可驱动光环绕行。起始与结束相同会隐藏图形。</small>
   </>}
  </fieldset>
  <small>已有两帧以上的动画会按当前位置插入关键帧。时间轴可拖动菱形调整时点。</small>
 </>
}
export function LayerFields({row,update,f,d,seek}:Shared){
 return <>
   <label>图层名称<Text value={row.name} label="图层名称" limit={80} onCommit={name=>update({name:name.trim()||row.name})}/></label>
   <div className="between"><span>内部混合</span><Select value={row.mix} label="动效内部混合" items={Object.entries(composites)} onChange={x=>update({mix:x as Element['mix']})}/></div>
   <h4>图层时间</h4>
   <Dial value={row.first} label="开始帧" lo={0} hi={d.frames-row.len} set={v=>update({first:v},'first')}/>
   <Dial value={row.len} label="持续帧数" lo={1} hi={d.frames-row.first} set={v=>update(retimeLayer(row,v),'length')}/>
   <div className="row"><Button onClick={()=>seek(row.first)}>到首帧</Button><Button onClick={()=>seek(row.first+row.len-1)}>到尾帧</Button></div>
   <Button disabled={f<1||f>=d.frames-1} onClick={()=>update({...retimeLayer(row,d.frames-f),first:f})}>从当前帧开始</Button>
   <Button disabled={f<row.first} onClick={()=>update(retimeLayer(row,f-row.first+1))}>在当前帧结束</Button>
   <Button onClick={()=>update({...retimeLayer(row,d.frames),first:0})}>铺满动效时长</Button>
   <small>调整图层时长会同步缩放该层的关键帧间距，粒子速度和生命周期按物理秒保留。</small>
 </>
}
export function DesignFields({row,update,edit,changePoint,f,seek}:{row:Element;update:Patch;edit:boolean;changePoint:()=>void;f:number;seek:(n:number)=>void}){
 const dial=(key:keyof Change,label:string,lo:number,hi:number,step=1,unit='',scale=1,rmin?:number,rmax?:number)=>
    <Dial value={Number(row[key as keyof Element])} set={v=>update({[key]:v},key)} {...{lo,hi,step,unit,scale,rmin,rmax,label}}/>
 const percent=(key:keyof Change,label:string,hi=100)=>dial(key,label,0,hi,1,'%',100)
 const extent=<>{dial('w','宽度',0,12000,1,'',1,0,2500)}{dial('h','高度',0,12000,1,'',1,0,2500)}</>
 return row.type==='shape'?<>
   <div className="between"><span>图形</span><Select value={row.glyph} label="路径形状" items={Object.entries(glyphs)} onChange={x=>update({glyph:x as Vector['glyph']})}/></div>
   {row.glyph!=='path'&&<Button disabled={row.glyph==='star'&&row.sides>64} onClick={()=>{update(bezierOutline(row));if(!edit)changePoint()}}>转换为曲线</Button>}
   {row.glyph==='path'&&<>
    <div className="between"><Button className={edit?'sub':''} onClick={changePoint}>{edit?'退出路径':'编辑节点'}</Button><Switch checked={row.closed} onChange={closed=>update({closed})}>闭合路径</Switch></div>
    {edit&&<small>点线条加点，点空白追加。拖圆柄调切线，Alt 拖动解开两侧。右键删点，双击切换圆滑。</small>}
    <ShapeFields row={row} update={update} f={f} seek={seek} edit={edit} changePoint={changePoint}/>
   </>}
   {extent}
   {row.glyph==='rect'&&dial('round','圆角',0,5000,1,'',1,0,400)}
   {(row.glyph==='star'||row.glyph==='poly')&&dial('sides','顶点数',3,96)}
   {row.glyph==='star'&&percent('inner','内半径')}
   <h4>描边与填充</h4>
   <div className="between"><label className="row">描边色<input aria-label="描边颜色" type="color" value={row.stroke} onChange={e=>update({stroke:e.target.value},'stroke')}/></label>
    <Select label="连接方式" value={row.join} items={[['round','圆角'],['miter','尖角'],['bevel','斜角']]} onChange={v=>update({join:v as Vector['join']})}/></div>
   {dial('weight','线宽',0,2000,.25,'',1,0,100)}
   {dial('dash','虚线长度',0,2000,.5,'',1,0,150)}{dial('gap','虚线间隔',0,2000,.5,'',1,0,150)}
   <Colors row={row} update={update}/>
   {percent('fill','填充浓度')}{dial('angle','渐变角度',-720,720,1,'°',1,-180,180)}
   <h4>重复器</h4>
   {dial('copies','总份数',1,160)}
   {dial('cx','轴心偏移 X',-8000,8000,1,'',1,-600,600)}
   {dial('cy','轴心偏移 Y',-8000,8000,1,'',1,-600,600)}
   {row.copies>1&&<>
    {dial('dr','每份旋转',-3600,3600,.1,'°',1,-180,180)}
    {dial('dx','水平间距',-8000,8000,1,'',1,-400,400)}
    {dial('dy','垂直间距',-8000,8000,1,'',1,-400,400)}
    {dial('ds','缩放比例',0,400,.1,'%',100,70,130)}
    {percent('da','透明比例')}{dial('delay','延迟帧数',-3600,3600,1,'',1,-45,45)}
    <Button onClick={()=>update({dr:360/row.copies,dx:0,dy:0,ds:1})}>均分一周</Button>
   </>}
 </>:<>
   <div className="between"><span>粒子形态</span><Select value={row.grain} label="粒子形态" items={Object.entries(grains)} onChange={g=>update({grain:g as Emitter['grain']})}/></div>
   <div className="between"><span>发射区域</span><Select value={row.area} label="发射区域" items={Object.entries(emitters)} onChange={a=>update({area:a as Emitter['area']})}/></div>
   {row.area!=='point'&&extent}
   <div className="between"><Switch checked={row.burst} onChange={burst=>update({burst})}>一次迸发</Switch><Switch checked={row.warm} disabled={row.burst} onChange={warm=>update({warm})}>提前发射</Switch></div>
   {dial('count',row.burst?'发射量':'每秒发射',1,4000,1,'',1,1,1000)}
   {dial('life','生命周期',.01,60,.01,'秒',1,.01,12)}
   {percent('vary','寿命差异',95)}
   <div className="between"><label>随机种子</label><NumberBox label="随机种子" value={row.seed} max={2147483647} min={0} digits={0} onChange={seed=>update({seed})}/><Icon title="换一个随机种子" icon={Dices} onClick={()=>update({seed:Math.floor(Math.random()*2147483646)})}/></div>
   <h4>外观与生命周期</h4>
   <Colors row={row} update={update}/>
   <Switch checked={row.shift} onChange={shift=>update({shift})}>随年龄渐变</Switch>
   {dial('size','出生大小',.1,1800,.1,'',1,.1,180)}
   {dial('final','结束比例',0,1500,1,'%',100,0,200)}
   {percent('spread','大小差异')}{percent('shimmer','闪烁')}{percent('glow','光晕')}{percent('depth','远近变化')}
   {percent('fadeIn','渐入寿命')}{percent('fadeOut','渐出寿命')}
   <h4>运动与碰撞</h4>
   {dial('heading','发射方向',-720,720,1,'°',1,-180,180)}
   {dial('arc','发散角度',0,360,1,'°')}
   {dial('speed','初始速度',0,8000,1,'',1,0,2000)}{percent('scatter','速度差异')}
   {dial('gx','水平加速',-8000,8000,1,'',1,-1200,1200)}
   {dial('gy','重力加速',-8000,8000,1,'',1,-2000,2000)}
   {dial('drag','空气阻力',0,18,.01,'',1,0,4)}
   {dial('noise','扰动幅度',0,3000,1,'',1,0,300)}
   {dial('frequency','扰动频率',0,30,.01,'Hz',1,0,4)}
   {dial('spin','自转速度',-7200,7200,1,'°/s',1,-900,900)}
   {dial('trail','拖尾时长',0,5,.001,'秒',1,0,.35)}
   {percent('bounce','反弹系数')}
   {row.bounce>0&&percent('floor','地面高度',200)}
   <small>尺寸和加速度按画面短边 1080 单位换算。正重力向下，发射方向 0° 向右。粒子数量按最多 8000 个同时存活计算。</small>
 </>
}

type VectorField={row:Vector;update:Patch;f:number;seek:(n:number)=>void}
function ShapeFields({row,update,f,seek,edit,changePoint}:VectorField&{edit:boolean;changePoint:()=>void}){
 const age=f-row.first,active=age>=0&&age<row.len
 const keys=row.morph||[]
 const k=shapeAt(row,age),exists=keys.some(key=>key.f===age)
 const previous=keys.findLast(key=>key.f<age),next=keys.find(key=>key.f>age)
 const ease=Object.keys(curveNames).find(n=>JSON.stringify(curveNames[n][1])===JSON.stringify(k.ease))||'custom'
 const add=()=>{
    update(setShapeKey(row,age))
    if(!edit)changePoint()
 }
 return <>
  <div className="between">
    <span>形状动画</span>
    {keys.length?<small>{keys.length} 个形状帧</small>:<Button disabled={!active} icon={Diamond} onClick={add}>记录形状</Button>}
  </div>
  {keys.length>0&&<>
    <div className="between">
      <Icon icon={ChevronLeft} title="上一形状帧" disabled={!previous} onClick={()=>seek(row.first+previous!.f)}/>
      <Button size={14} icon={Diamond} className={exists?'sub':''} disabled={!active||!exists&&keys.length>=256} onClick={exists?()=>update(removeShapeKey(row,age)):add}>{exists?'移除形状帧':'添加形状帧'}</Button>
      <Icon icon={ChevronRight} title="下一形状帧" disabled={!next} onClick={()=>seek(row.first+next!.f)}/>
    </div>
    {active?<div className="between">
      <span>形状缓动</span><Select label="形状缓动" value={ease} onChange={v=>update(setShapeKey(row,age,{ease:v==='custom'?[.22,.86]:curveNames[v][1]}))} items={[...Object.entries(curveNames).map(([k,[s]])=>[k,s] as [string,string]),['custom','自定义曲线']]}/>
    </div>:<button className="link" onClick={()=>seek(row.first+clamp(age,0,row.len-1))}>回到图层范围</button>}
    {active&&ease==='custom'&&Array.isArray(k.ease)&&<>
      <Dial label="形状出点" value={k.ease[0]} set={v=>update(setShapeKey(row,age,{ease:[v,(k.ease as number[])[1]]}),'shape-out')} lo={0} hi={1} step={.01}/>
      <Dial label="形状入点" value={k.ease[1]} set={v=>update(setShapeKey(row,age,{ease:[(k.ease as number[])[0],v]}),'shape-in')} lo={0} hi={1} step={.01}/>
    </>}
    <small>拖动节点自动记录当前帧。橙色虚线为上一形状，蓝色圆点可拖动改时间。加点和删点会同步到各帧。</small>
  </>}
  {edit&&<div className="between">
    <Button onClick={()=>update(reverseVertices(row))}>反转路径</Button>
    {!!keys.length&&<Button disabled={!active} onClick={()=>update({morph:undefined,knots:k.knots})}>定格当前形状</Button>}
  </div>}
 </>
}
export function LetterFields({row,update,f,seek,go}:VectorField&{go:()=>void}){
 const data=row.lettering
 if(!data)return <>
   <h4>沿路径排字</h4>
   <small>让文字沿圆环、曲线或任意图形排布。可以让标题随曲线一起变形，或设置路径偏移让文字绕行。</small>
   <Button className="primary" onClick={()=>update({lettering:lettering()})}>添加路径文字</Button>
 </>
 const set=(patch:Partial<Lettering>,label?:string)=>update({lettering:{...data,...patch}},label)
 const dial=(key:'gap'|'weight'|'anchor'|'size'|'range'|'baseline',label:string,lo:number,hi:number,step=1,scale=1,rmin?:number,rmax?:number)=>
    <Dial value={data[key]} set={v=>set({[key]:v},'text-'+key)} {...{lo,hi,step,scale,rmin,rmax,label}} unit={scale===100?'%':''}/>
 const options=(key:'align'|'angle'|'intro'|'fit'|'font',label:string,items:object)=><div className="between"><span>{label}</span><Select label={label} value={data[key]} items={Object.entries(items)} onChange={v=>set({[key]:v})}/></div>
 const k=poseAt(row,f),out=f<row.first||f>=row.first+row.len
 return <>
   <label>路径文字<Text value={data.text} limit={256} label="路径文字内容" onCommit={text=>set({text:text.trim()||data.text})}/></label>
   {options('font','字体',pathFonts)}
   <div className="between">
    <Switch checked={data.bold} onChange={bold=>set({bold})}>加粗</Switch>
    <label className="row">字色<input aria-label="路径字色" type="color" value={data.fill} onChange={e=>set({fill:e.target.value},'text-color')}/></label>
    <label className="row">描边<input aria-label="路径字边" type="color" value={data.stroke} onChange={e=>set({stroke:e.target.value},'text-outline')}/></label>
   </div>
   {dial('size','字号',1,1200,1,1,12,320)}
   {dial('gap','字距',-400,1000,.5,1,-40,140)}
   {dial('weight','描边宽',0,256,.5,1,0,16)}
   <h4>沿线排版</h4>
   {options('fit','字宽适配',wordFit)}
   {options('angle','朝向',wordAngle)}
   {options('align','对齐',wordAlign)}
   {dial('anchor','锚点',-500,500,.1,100,0,100)}
   {dial('baseline','法线偏移',-3000,3000,.5,1,-320,320)}
   <div className="between">
     <Switch checked={data.reverse} onChange={reverse=>set({reverse})}>反向排列</Switch>
     <Switch checked={data.drawPath} onChange={drawPath=>set({drawPath})}>显示图形</Switch>
   </div>
   <h4>逐字动画</h4>
   {options('intro','入场方式',wordIntro)}
   {data.intro!=='none'&&dial('range','同时入场',1,64,1,1,1,12)}
   {out?<button className="link" onClick={()=>seek(row.first+k.f)}>回到图层范围</button>:<>
    <Dial label="显示终点" value={k.end} set={v=>update(animate(row,f,{end:v},true),'visible-end')} lo={0} hi={100} step={.1} unit="%" scale={100}/>
    <Dial label="绕行角度" value={k.offset} set={v=>update(animate(row,f,{offset:v},true),'text-spin')} lo={-36000} hi={36000} step={.1} unit="°" scale={360} rmin={-360} rmax={360}/>
   </>}
   <small>显示终点和绕行角度会写入当前帧，与「动画」中的结束和路径偏移共用关键帧。开放路径两端以外的字会隐藏。</small>
   <div className="between"><Button onClick={go}>调整关键帧</Button><Button onClick={()=>update({lettering:undefined})}>移除文字</Button></div>
 </>
}
