import {type Field3D,type FieldKey,fieldLimits,fieldStyles,isFormation,supportsSource} from '../core/field3d'
import {makeField,feedStyle} from '../core/particle-kit'
import {pose3d} from '../core/world-kit'
import {assert} from '../core/model'
import {type World} from '../core/world'

const styles:[RegExp,number][]=[
 [/汇聚|聚(?:合|成|字)|成字|粒子(?:聚拢|显字|浮现|凝聚)/,7],[/飞散|飘散|消散|解体|化灰|散开|粒子(?:破碎|消逝|溶解)/,8],
 [/花瓣|落樱|樱花/,3],[/银杏|落叶/,2],[/飘雪|雪花|下雪|风雪/,11],[/雨丝|雨滴|雨线|下雨/,1],
 [/火花|火星|焰火|火屑/,4],[/碎冰|爆裂|冰晶/,5],[/彩纸|礼花/,10],[/轨道|环带/,6],
 [/碎石|悬石|岩石/,12],[/萤火|萤光虫/,9],[/星旋|极光|漩涡/,13],[/浮光|金粉|尘埃|尘粒|微尘/,0]
]
export function particlesFor(t:string){
 const index=fieldStyles.findIndex(k=>t.includes(k))
 if(index!==-1)return index
 if(!/粒子|发射器|三维(?:花瓣|雪花|飘雪|雨丝|碎片|光点|火花|落叶|礼花|萤火)|立体字.*(?:飘散|消散|汇聚|解体)/.test(t))return
 return styles.find(([pat])=>pat.test(t))?.[1]??-1
}
const fields:[FieldKey,string][]=[
 ['count','粒子(?:数量|总数|数|个数)|发射数量'],['seed','随机种子|粒子种子|种子'],['speed','初速度|发射速度|粒子速度'],
 ['size','初始大小|粒子(?:大小|直径|尺寸)'],['end','尾段大小|末尾大小'],['life','寿命|粒子时长|运动时长'],['offset','粒子延时|发射延时'],
 ['lift','垂直加速度|升力'],['drag','空气阻力|阻力系数'],['windZ','纵深风力|纵向风力'],['wind','横向风力|水平风力|横向风'],
 ['spread','扩散角|锥角半径'],['swirl','涡旋速度|绕轴转速|旋涡速度'],['spin','粒子自转|随机自转'],
 ['stagger','发射错开|错开比例'],['spring','反弹系数|回弹系数'],['glow','发光强度|粒子亮度'],['twinkle','闪烁强度|明暗起伏'],
 ['diversity','大小差异'],['variance','速度差异'],['stretch','长度比例|拉伸比例'],['turbulence','扰动大小|扰动距离|扰动强度'],['frequency','扰动频率'],['radial','沿法线']
]
export function sceneParticle(d:World,index:number,raw:string,existing:boolean){
 const rank=Number(raw.match(/第(\d+)(?:组|层|个)?(?:三维)?粒子/)?.[1])||1
 const layers=d.nodes.filter(n=>n.field)
 const item=existing&&!/(?:叠加|新建|新增|加上|添加|增加一层|再加)(?:一层|一组|第二层|1层|1组)?(?:三维)?粒子/.test(raw)?layers[rank-1]:undefined
 if(!item&&rank>1)throw Error('请核对粒子层编号。')
 if(item?.locked)throw Error('该三维粒子层已锁定。')
 const n=Number(raw.match(/(?:使用|取|来源|附着在|从)第(\d+)(?:层|号|个)?(?:物体|文字|节点)/)?.[1])
 const source=n?d.nodes[n-1]:undefined
 if(n)assert(source&&supportsSource(source),'请指定立体字或基本几何体作为粒子来源。')
 const node=item?(index<0?item:feedStyle(d,item,index,source?.id)):makeField(d,Math.max(0,index),source?.id)
 if(source&&node.field!.source!==source.id){
   const current=node.field!
   current.zone='surface'
   current.front=source.kind==='text'
   current.source=source.id
   current.reveal=isFormation(current)&&!source.locked&&!layers.some(a=>a.id!==node.id&&a.field?.source===source.id&&a.field.reveal)
   node.parent=source.id
   node.keys=[pose3d(node.first)]
 }
 const f=node.field!
 const edit=(key:FieldKey,value:number)=>{
    const [low,high]=fieldLimits[key]
    assert(Number.isFinite(value)&&value>=low&&value<=high,'粒子参数超出范围 · '+key+'，允许 '+low+' 至 '+high)
    f[key]=value
 }
 const count=raw.match(/(\d+)(?:颗|粒|个|枚|片)(?:三维)?(?:粒子|花瓣|雪花|火星|碎片|彩纸|光点)/)
 if(count)edit('count',+count[1])
 for(const [key,name] of fields){
   const match=new RegExp('(?:'+name+')(?:调整为|改为|改成|调至|调到|设为|为|到|=|:|：)?([+-]?[0-9]+(?:\\.[0-9]+)?)(%?)','i').exec(raw)
   if(match)edit(key,Number(match[1])/(match[2]?100:1))
 }
 const gravity=raw.match(/重力(?:为|设为|改为|改成)?([+-]?[\d.]+)/)
 if(gravity)edit('lift',-Math.abs(Number(gravity[1])))
 if(/(?:关掉|关闭|取消|去掉)(?:地面)?(?:反弹|碰撞)/.test(raw))f.bounce=false
 else if(/弹跳|反弹|回弹|撞地|地面碰撞/.test(raw))f.bounce=true
 if(/脱离发射器|世界空间/.test(raw)){
    assert(!isFormation(f),'汇聚和解体需要跟随来源。循环和迸发可选脱离发射器。')
    f.space='free'
 }
 if(/随节点运动|局部空间/.test(raw))f.space='local'
 if(/从右向左|从右到左/.test(raw))f.order='right'
 if(/从左向右|从左到右/.test(raw))f.order='left'
 if(/从下往上|从下到上/.test(raw))f.order='up'
 if(/从中间向外|从中心向外/.test(raw))f.order='out'
 if(/(?:保持|保留)(?:原字|原物体)|关闭交接/.test(raw))f.reveal=false
 if(/开启交接|打开交接|自动交接/.test(raw)){
   const target=d.nodes.find(q=>q.id===f.source)
   assert(isFormation(f)&&target&&!target.locked,'交接需要未锁定的物体或文字作为来源。')
   f.reveal=true
 }
 if(/关闭预热|开场无粒子|从零发射/.test(raw))f.prefill=false
 if(/打开预热|开场已有粒子/.test(raw))f.prefill=true
 for(const [k,name] of [['start','出生颜色|起始颜色|粒子颜色'],['middle','中段颜色|中间颜色'],['finish','尾段颜色|结束颜色']] as const){
    const tint=new RegExp('(?:'+name+')(?:为|改为|改成|调至|调到|设为|到|=|:|：)?(#[0-9a-f]{6})','i').exec(raw)?.[1]
    if(tint)f[k]=tint
 }
 if(item)d.nodes[d.nodes.indexOf(item)]=node
 else d.nodes.push(node)
 return node
}
