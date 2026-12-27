import assert from 'node:assert/strict'
import {writeInk,readInk,limitInk,adaptRig} from '../core/letter-packet'
import {letterNames,presetInk} from '../core/letter-presets'
import {field,characters,type Outline} from '../core/stage-text'
import {validKinetic} from '../core/kinetic'
import {makeClip} from '../core/model'
const pack={rig:presetInk('jump',49,24),name:'同行',len:49}
for(const id of letterNames){
 const orig={...pack,rig:presetInk(id,49,24)}
 const payload=writeInk({...orig,text:'台词正文'} as typeof pack)
 assert(!payload.includes('台词正文'))
 const v=readInk(payload)
 assert.deepEqual(v,orig)
 assert(validKinetic(adaptRig(v,120)))
}
assert.throws(()=>readInk(writeInk(pack).replace('"version":1','"version":12')))
assert.throws(()=>readInk(' '.repeat(limitInk+1)))
assert.throws(()=>readInk(writeInk(pack).replace('"color":','"extra":"hi","color":')))
assert.throws(()=>readInk(writeInk(pack).replace('"spoken"','["spoken"]')))
assert.throws(()=>writeInk({...pack,len:0}))
const c=makeClip(undefined,0,24,{text:'你好世界',kinetic:pack.rig,len:49})
const table=new Map<string,Outline>()
for(const [id] of characters(c,3840,2160))table.set(id,{d:'',w:512,baseline:180})
const before=field(c,3840,2160,3,table).cells[0].token
c.cues=[{from:0,to:2,at:11,end:13}]
const after=field(c,640,360,3,table,{w:3840,h:2160}).cells[0].token
assert.notEqual(before.light?.[0],after.light?.[0])
assert.equal(after.light?.[0],11)
console.log('24 组动效交换、内容隔离、参数限制、重复使用和词时码刷新通过')
