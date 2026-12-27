import assert from 'node:assert/strict'
import {dueFrame,trackRefresh} from '../core/transport'
const step=1/30
assert.equal(dueFrame(0,1,30,1,3.05*step,1/60),2)
assert.equal(dueFrame(0,2,30,1,3.55*step,1/60),3)
assert.equal(dueFrame(0,1,30,1,4*step,1/60),4)
assert.equal(dueFrame(0,1,30,1,3.89*step,1/60),3)
assert.equal(dueFrame(0,1,60,1,3.1/60,1/60),3)
assert.equal(dueFrame(0,1,30,2,3.1/60,1/60),3)
assert.equal(dueFrame(11,10,30,-1,3.05*step,1/60),9)
for(const rate of [1,-1]){
 for(const fps of [23.976,24,25,29.97,30,50,59.94,60,120]){
    let last=1000,refresh=1/60,time=0
    for(let i=0;i<12500;i++){
       const period=i%347===0?.063:i%369===0?.115:i%123===2?.003:1/60
       refresh=trackRefresh(refresh,period)
       time+=period
       const f=dueFrame(1000,last,fps,rate,time,refresh)
       assert((f-last)*rate>=0)
       const due=1000+Math.trunc(time*fps*rate)
       assert((due-f)*rate>=0&&Math.abs(f-due)<=1)
       if(period>.09)assert(f===due)
       last=f
    }
 }
}
console.log('刷新间隔估算、短延迟补帧、不重复显示、长延迟追赶和正反向播放守时通过')
