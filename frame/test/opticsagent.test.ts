import {setup,timeline} from './util'
import {type Clip,active,project,mainTrack,makeClip,assert as ensure,type JobSpec} from '../core/model'
import {type Optic,optical,bank,lensAt,validOptics} from '../core/optics'
import {opticSets} from '../core/optic-presets'
import {opticMap} from '../core/optic-map'
import {parseGoal,planEdit} from '../agent/cutter'
import {visualPatch} from '../agent/style'
import {apply,validate} from '../core/edit'
import {attributes} from '../core/clipboard'
import assert from 'node:assert/strict'
async function test(){
 const p=await timeline(),s=active(p),v=mainTrack(s,'video'),c=v.clips[0]
 const request=(prompt:string):JobSpec=>({prompt,mode:'auto',ids:[],selected:[c.id]})
 const go=async(prompt:string)=>{
   const goal=request(prompt)
   assert.equal(parseGoal(goal,s).mode,'edit','错误任务类型 '+prompt)
   const {s:newS,notes}=await planEdit(p,goal)
   const changed=mainTrack(newS,'video').clips[0]
   assert(changed,'原镜头被删除 '+prompt)
   return {x:changed,s:newS,notes}
 }
 const all=[...bank.map(k=>({name:optical[k].label,kind:k})),...opticSets.map(k=>({name:k.name,kind:k.effects[0].kind}))]
 for(const {name,kind} of all){
   const {x}=await go('添加'+name)
   assert.equal(x.optics?.[0].kind,kind,name)
   assert.equal(x.rotation,c.rotation,'意外旋转 '+name)
   assert.equal(x.scale,c.scale,'意外缩放 '+name)
   assert.equal(x.blur,c.blur,'意外模糊 '+name)
   assert.deepEqual(x.effects,c.effects,'意外叠加 '+name)
   assert.deepEqual(x.grade,c.grade,'意外调色 '+name)
 }
 console.log(all.length,'种效果和组合均通过任务识别，未改动普通调色、位置或模糊')
 const {x,notes}=await go('给选中的镜头加镜头耀斑，光源从左上角移动到右上角，强度从20%到80%，只作用在椭圆外部，宽度65%，羽化28%，再加高光辉光混合44%，保留原声')
 console.log(notes,x.optics)
 const [flare,bloom]=x.optics!
 assert.equal(flare.local,-1)
 assert.equal(flare.v.at(-4),65)
 assert.equal(flare.v.at(-1),28)
 assert.equal(lensAt(flare,1,0),14)
 assert.equal(lensAt(flare,1,c.len-1),86)
 assert.equal(lensAt(flare,2,30),18)
 assert.equal(lensAt(flare,3,0),20)
 assert.equal(lensAt(flare,3,c.len-1),80)
 assert.equal(bloom.v[0],44)
 assert.equal(x.db,c.db)
 assert.equal(x.muted,c.muted)
 assert.deepEqual(x.keys,c.keys)
 assert.ok(!c.optics)
 const op=attributes(p,x,s.fps,v.clips[1],['fx'])!
 const paste=apply(p,[op]).p
 assert.equal(mainTrack(active(paste),'video').clips[1].optics![0].keys![1].at(-1)!.f,v.clips[1].len-1)
 c.optics=structuredClone(x.optics)
 const extracted=apply(p,[{op:'extract',id:c.id}]).p
 const audio=active(extracted).tracks.flatMap(t=>t.clips).find(q=>q.type==='audio'&&q.asset===c.asset)
 assert(audio&&!audio.optics)
 const protectedAudio=apply(p,[{op:'keepAudio',id:c.id}],'助手','保留原声',true).p
 assert(active(protectedAudio).tracks.flatMap(t=>t.clips).some(q=>q.type==='audio'&&q.asset===c.asset&&!q.optics))
 assert.equal((await go('删除镜头耀斑')).x.optics?.length,1)
 assert.equal((await go('关闭高光辉光')).x.optics?.[1].off,true)
 assert.equal((await go('清空镜头特效')).x.optics?.length,0)
 const z=await go('把高光辉光移到最前')
 assert.equal(z.x.optics?.[0].kind,'bloom')
 assert.equal(z.x.optics?.[1].kind,'flare')
 assert.deepEqual(z.x.optics?.[1].keys,flare.keys)
 delete c.optics
 const ad=await go('全片新建调整层，添加蓝调夜景，混合45%')
 const air=ad.s.tracks.flatMap(t=>t.clips).find(c=>c.adjustment)!
 assert.equal(air.optics?.length,3)
 assert(air.optics!.every(x=>x.v[0]===45))
 const layered=await go('第1个镜头加星芒，第二个镜头加旋转模糊角度15度，第三段加漏光渐强')
 assert.deepEqual(mainTrack(layered.s,'video').clips.map(c=>c.optics?.[0].kind),['star','spin','leak'])
 const protectedOne=await go('加体积光，混合42%，不要镜头耀斑，原声不变')
 assert.deepEqual(protectedOne.x.optics?.map(x=>x.kind),['shafts'])
 assert(!visualPatch(c,'添加标题「镜头耀斑」',s.fps).optics)
 const test=await go('叠加万花筒，中心从(23,44)到(80,65)，分区7，角度保持不变')
 assert.equal(test.x.optics?.[0].keys?.[1][0].v,23)
 assert.equal(test.x.optics?.[0].keys?.[2].at(-1)?.v,65)
 console.log('增删、旁路、重排、调整层、方向动画、复合指令与保护原声通过')
 const fake:Clip={...c,pins:[{f:0,q:[.12,.03,.93,.1,.8,.86,.1,.99]}],x:.62,y:.42,fit:'cover',flipY:true,crop:{l:.05,t:.1,b:.07,r:.03},rotation:25}
 const map=opticMap(s,fake,p.media[0],8,859.5,431.75)
 for(let x=0;x<100;x+=8)for(let y=0;y<100;y+=9){
   const [dx,dy]=map.grab(...map.show(x,y))
   assert(Math.hypot(dx-x,dy-y)<1e-6)
 }
 console.log('特效中心经过裁切、反转、四角透视、旋转与缩放后的双向坐标核对通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
