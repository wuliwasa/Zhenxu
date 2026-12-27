import assert from 'node:assert/strict'
import {DecoderPool} from '../core/decoder-pool'
function spawn(cores:number,rate=30){
 const p=new DecoderPool(cores),open=()=>p.request(3840,2160,rate,'h264')
 const clients=Array.from({length:9},open)
 const s=clients.filter(x=>x?.soft)
 for(const c of clients){c?.release();c?.release()}
 assert(!open()?.soft)
 return s.length
}
assert.equal(spawn(28),3)
assert.equal(spawn(16),2)
assert.equal(spawn(12),1)
assert.equal(spawn(6),0)
assert.equal(spawn(28,60),0)
assert.equal(new DecoderPool(28).request(1280,720,30,'h264'),undefined)
assert.equal(new DecoderPool(28).request(3840,2160,24,'hevc'),undefined)
for(const [cores,count] of [[28,6],[24,5],[20,4],[16,3],[12,1],[8,0]]){
  const pool=new DecoderPool(cores)
  const photo=()=>pool.request(3840,2160,60,'h264',true)
  const shots=Array.from({length:9},photo)
  assert.equal(shots.filter(x=>x?.soft).length,count)
  const motion=Array.from({length:9},()=>pool.request(3840,2160,30,'h264'))
  assert.equal(motion.filter(x=>x?.soft).length,spawn(cores))
  for(const x of shots){x?.release();x?.release()}
  assert.equal(Array.from({length:9},photo).filter(x=>x?.soft).length,count)
}
console.log('多路 H.264 分配、低并发保护和重复释放通过')
