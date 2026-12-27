import assert from 'node:assert/strict'
import {fieldStyles,fieldStyle,emitter,travel,accel,velocity,altitude,ageAt,seedField,handoff,evaluateField,isFormation,type History3D,type Trail,type Field3D} from '../core/field3d'
import {makeField,feedStyle} from '../core/particle-kit'
import {newThing,startWorld,pose3d} from '../core/world-kit'
import {checkWorld,rescaleWorld} from '../core/world'
import {surfacePoints,sourceTransform} from '../ui/particles3d'
import * as T from 'three'

const history=():History3D=>({age:0,born:0,elapsed:0,fade:0,time:0})
const trace=():Trail=>({x:0,y:0,z:0,vx:0,vy:0,vz:0,size:0,light:0,alpha:0,spin:0})
const near=(a:number,b:number,tol=.001)=>assert(Math.abs(a-b)<tol,a+' != '+b)
async function main(){
  for(const t of [0,.001,.2,.45,1.3,3,15])for(const drag of [0,.00001,.021,.66,2,11]){
    const slope=132,pull=-465
    const position=(u:number)=>travel(drag,u)*slope+accel(drag,u)*pull
    near(velocity(slope,pull,drag,t),(position(t+1e-4)-position(t-1e-4))/2e-4,.004)
  }
  // Drop from 4.9 m, y increases upwards. Flat, attenuated rebounds.
  near(altitude(4.9,0,0,1,-9.8,0,.5),0)
  near(altitude(4.9,0,0,1.5,-9.8,0,.5),1.225)
  near(altitude(4.9,0,0,2,-9.8,0,.5),0)
  near(altitude(4.9,0,0,2.25,-9.8,0,.5),.30625)
  near(altitude(-2,-5,0,12,-9.8,.33,.4),0)
  for(let j=0;j<60;j++)assert(altitude(7,11,0,.04*j,-73,.38,.9)>=0)
  const source=new T.Shape()
  source.moveTo(-10,-8);source.lineTo(10,-8);source.lineTo(10,8);source.lineTo(-10,8);source.closePath()
  const hole=new T.Path()
  hole.moveTo(-3,-3);hole.lineTo(3,-3);hole.lineTo(3,3);hole.lineTo(-3,3);hole.closePath()
  source.holes.push(hole)
  const shape=new T.ExtrudeGeometry(source,{depth:1,bevelEnabled:false})
  const sample=surfacePoints(shape,true)
  assert(sample(()=>.57).nz>.999)
  const world=startWorld(1280,720,30,120)
  const parent=world.nodes[0]
  parent.keys=[pose3d(0,{x:22,ry:90,scale:1.5}),pose3d(119,{x:342,ry:90,scale:1.5})]
  const attached=makeField(world,7)
  attached.keys=[pose3d(0,{x:40,z:64})]
  world.nodes.push(attached)
  checkWorld(world)
  const xform=sourceTransform(world,attached,0)
  near(xform.elements[12],118);near(xform.elements[14],-60)
  assert.equal(attached.parent,parent.id)
  near(sourceTransform(world,attached,119).elements[12],438)
  const centroids=seedField(attached,sample)
  assert.equal(centroids.length,9600)
  for(const v of centroids){
    assert(Math.abs(v.x)>=3||Math.abs(v.y)>=3,'采样点在字腔中')
    assert.equal(v.z,1)
  }
  const count=centroids.filter(v=>v.x<0).length
  assert(count>4610&&count<4990)
  assert(Math.abs(centroids.filter(v=>v.x>3&&v.y>3).length/9600-35/284)<.014)
  const duration=attached.field!.life
  assert.equal(handoff(attached.field!,0),0);assert.equal(handoff(attached.field!,duration),1)
  assert.equal(handoff(emitter({mode:'scatter'}),0),1)
  const doubled=rescaleWorld(world,240)
  assert.equal(doubled.nodes[1].field!.life,duration*2)
  const repeated=structuredClone(world)
  repeated.nodes[1].field!.source='missing'
  assert.throws(()=>checkWorld(repeated),/表面/)
  const twin=makeField(world,7)
  assert(!twin.field!.reveal)
  twin.field!.reveal=true
  assert.throws(()=>checkWorld({...world,nodes:[...world.nodes,twin]}),/交接/)
  assert.throws(()=>checkWorld({...world,nodes:[parent,{...attached,field:{...attached.field!,count:20001}}]}),/count/)
  console.time('全部粒子预设')
  for(let i=0;i<fieldStyles.length;i++){
    const q=makeField({...world,nodes:[parent]},i)
    const cfg=q.field!
    checkWorld({...world,nodes:[parent,q]})
    const grains=seedField(q,sample)
    const test=(t:number)=>{
       const h=history(),out=trace(),frames:number[]=[]
       for(const g of grains){
          if(!ageAt(cfg,g,t,h))continue
          evaluateField(cfg,g,h,g,world.floor,out)
          assert(Object.values(out).every(Number.isFinite))
          if(cfg.bounce)assert(out.y>=world.floor)
          frames.push(out.x,out.y,out.z,out.light,out.alpha)
       }
       return frames
    }
    const x=test(cfg.life*.51)
    assert(x.length>cfg.count,'种子未能按预期产生可见粒子 '+i)
    const start=test(0)
    const end=test(cfg.life)
    if(cfg.mode==='gather')assert(start.length===0&&end.length>0)
    if(cfg.mode==='scatter')assert(start.length>0&&end.length===0)
    assert.deepEqual(test(cfg.life*.51),x)
    const other=seedField({...q,field:{...cfg,seed:cfg.seed+1}},sample)
    assert.notDeepEqual(grains[0],other[0])
    assert.deepEqual(grains.slice(-100),seedField(q,sample).slice(-100))
  }
  console.timeEnd('全部粒子预设')
  console.log('14 组三维粒子，回弹解、稳定种子、乱序定位、形状采样、父级变换、交接和资源上限通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
