import assert from 'node:assert/strict'
import {prefixSize,nonReference} from '../core/seek-avc'
const data=(...v:number[])=>new Uint8Array(v)
const test=(n:number,...xs:number[])=>nonReference(data(...xs),n)
assert.equal(prefixSize(data(1,100,0,51,255,225,0)),4)
assert.equal(prefixSize(data(1,100,0,51,254,225,0)),0)
assert.equal(prefixSize(data(1,100,0,51,253,225,0)),2)
assert.equal(prefixSize(data(0,100,0,51,255,225,0)),0)
assert.equal(prefixSize(data(1,100,0)),0)
assert(test(4,0,0,0,3,6,44,56,0,0,0,3,1,17,8))
assert(test(2,0,2,9,8,0,3,1,3,2,0,2,1,2,0,2,12,0))
assert(test(1,3,1,44,33))
for(const header of [0,2,3,4,5,7,8,16,19,24,26,33,65,97,129,255]){
 assert(!test(2,0,3,1,3,2,0,3,header,0,1))
}
assert(!test(4,255,255,255,255,1,38))
assert(!test(4,0,0,0,0,1))
assert(!test(4,0,0,0,2,1,23,0))
assert(!test(1,1,1))
assert(!test(0,1,1))
assert(!test(1,2,6,12))
assert(!test(2))
console.log('AVC 原画定位 · 保留参考帧、参数集、未知格式和异常数据，仅允许跳过明确的非参考画面')
