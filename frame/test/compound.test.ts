
import {sample} from './util'
import {Projects} from '../desktop/projects'
import {Job} from '../desktop/jobs'
import {commitComposite} from '../desktop/compound'
import {apply,validate} from '../core/edit'
import {cutSources} from '../core/cut-sources'
import {deliveryScope} from '../desktop/direct-delivery'
import {active,findClip,mainTrack,uid,lengthOf} from '../core/model'
import {mediaFile} from '../desktop/media'
import {exists} from '../desktop/system'
import assert from 'node:assert/strict'
async function main(){
 const a=await sample()
 const repo=new Projects(()=>{})
 await repo.create({name:'复合 '+uid(),w:640,h:360,fps:30})
 const p=()=>repo.require(),s=()=>active(p())
 const edit=(ops:any[])=>repo.edit(ops,'复合测试',p().revision)
 const job=()=>new Job('compound','复合验收',()=>{})
 const {ids}=await edit([{op:'import',media:a},{op:'add',asset:a[0].id,start:5,len:60,offset:1,patch:{scale:.64}},{op:'text',start:12,len:30,text:'一层字'},{op:'add',asset:a[1].id,start:65,len:35}])
 const parent=s().id,original=lengthOf(s())
 const one=await commitComposite(repo,p(),{ids:ids.slice(0,2),name:'小合成',alpha:true},job())
 const asset=()=>p().media.find(x=>x.id===one.asset)!
 assert(asset().compound?.alpha&&asset().alpha)
 assert(await exists(mediaFile(asset(),'proxy')))
 assert.equal(p().sequences.length,2);assert.equal(original,lengthOf(s()))
 const combined=findClip(s(),one.ids[0])!.c;assert.equal(combined.len,60);assert.equal(combined.start,5)
 await edit([{op:'activate',id:one.sequence}])
 assert.throws(()=>apply(p(),[{op:'add',asset:one.asset}]),/相互引用/)
 const title=mainTrack(s(),'text').clips[0]
 assert(title.start===7)
 await edit([{op:'set',id:title.id,patch:{text:'第二版'}}])
 assert(asset().compound?.dirty)
 const oldHash=asset().hash
 const rev=await commitComposite(repo,p(),{asset:one.asset,parent},job())
 assert.equal(s().id,parent);assert(!asset().compound?.dirty);assert.notEqual(oldHash,asset().hash)
 assert.equal(one.ids[0],rev.ids[0])
 const two=await commitComposite(repo,p(),{ids:rev.ids,name:'外层',alpha:true},job())
 assert.equal(p().sequences.length,3)
 const scope=cutSources(p())
 assert.equal(scope.missing.size,0)
 assert.equal(scope.timelines.size,3)
 assert.deepEqual([...scope.take].sort(),[two.asset,one.asset,a[0].id,a[1].id].sort())
 assert(!scope.direct.has(one.asset))
 assert.throws(()=>deliveryScope(p(),scope.direct),/原片或子时间线授权/)
 const copy=deliveryScope(p(),scope.take)
 assert.equal(copy.sequences.length,3)
 assert.equal(copy.media.length,4)
 assert(!copy.media.some(x=>x.id===a[2].id))
 assert(copy.sequences.find(x=>x.id===one.sequence)?.tracks.some(t=>t.clips.some(c=>c.text==='第二版')))
 await edit([{op:'activate',id:one.sequence}]);assert.throws(()=>apply(p(),[{op:'add',asset:two.asset}]),/相互引用/)
 await edit([{op:'activate',id:parent}])
 await edit([{op:'expand',id:two.ids[0]}])
 const first=s().tracks.flatMap(t=>t.clips).find(c=>c.asset===one.asset)!
 await edit([{op:'expand',id:first.id}])
 assert(s().tracks.some(t=>t.clips.some(c=>c.text==='第二版'&&c.start===12)))
 validate(p());console.log('透明预合成、修改、刷新、两层嵌套、循环阻断、展开通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
