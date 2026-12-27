import assert from 'node:assert/strict'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {passHeader} from '../desktop/light'
import {type Optic,cutOptics,freshEffect,validOptics} from '../core/optics'
import {uniforms,passes} from '../core/light'

// Synthetic still with gradients and hard edges. Probe the actual packaged
// renderer protocol including scrubs, off-centre placement and single shots.
const w=320,h=180,rate=30
const image=Buffer.alloc(w*h*8)
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*8
  image.writeUInt16LE(2000+Math.round(42000*x/w),i)
  image.writeUInt16LE(3800+Math.round(25000*y/h),i+2)
  image.writeUInt16LE(5200+15000*((x>>4)&1)+10400*((y>>4)&1),i+4)
  image.writeUInt16LE(65535,i+6)
}
function draw(effects:Optic[],base:number,count:number,gpu=false){
  assert(validOptics(effects,300))
  const header=passHeader({w,h,base,count,rate,fps:String(rate),effects,hold:true,alpha:false,dir:__dirname,decode:[]})
  const child=spawnSync(path.join(__dirname,'lumen.exe'),[path.resolve(__dirname,'../../deps/electron'),gpu?'gpu':'cpu'],{
    input:Buffer.concat([header,image]),windowsHide:true,timeout:25000,maxBuffer:count*image.length+65536
  })
  assert.equal(child.status,0,child.stderr?.toString()||child.error?.message)
  assert.equal(child.stdout.length,count*image.length)
  return Array.from({length:count},(_,i)=>child.stdout.subarray(i*image.length,(i+1)*image.length))
}
function difference(a:Buffer,b:Buffer){
  let n=0
  for(let i=0;i<a.length;i+=2)n+=Math.abs(a.readUInt16LE(i)-b.readUInt16LE(i))
  return 2*n/(a.length*257)
}
for(const kind of ['shockwave','speedlines','embers','glints','arcBolt','seal','rainfall','blade','scanner','portal'] as const){
  const fx=freshEffect(kind)
  fx.v[1]=31
  fx.v[2]=42
  const seq=draw([fx],0,9)
  const shift=cutOptics([fx],8,12)
  assert.deepEqual(uniforms(passes([fx],false)[0],w,h,8,rate),uniforms(passes(shift,false)[0],w,h,0,rate))
  const [seek]=draw(shift,0,1)
  const [hw]=draw([fx],8,1,true)
  const first=difference(seq[0],image),motion=difference(seq[0],seq[8]),delta=difference(hw,seek)
  console.log(kind,'首帧、动态、软硬件平均通道差异',first.toFixed(3),motion.toFixed(3),delta.toFixed(3))
  assert(first>.08 && motion>.08)
  assert(difference(seq[8],seek)<.01)
  assert(delta<1.)
  fx.v[3]=0
  assert(difference(draw([fx],8,1)[0],image)<.05)
}
const pulse=freshEffect('shockwave')
pulse.v[4]=.3
pulse.at=-1
const samples=draw([pulse],0,13)
assert(difference(samples[0],image)<.05)
assert(difference(samples[1],image)>1.)
assert(difference(samples[5],image)>.2)
assert(difference(samples[10],image)<.05)
assert(difference(draw([pulse],64,1)[0],image)<.05)
console.log('冲击波起点、时长和尾帧通过，未重复触发')
