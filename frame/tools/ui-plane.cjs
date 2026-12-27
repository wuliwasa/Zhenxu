const fs=require('node:fs'),path=require('node:path')
module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,bench})=>{
 await size(1450,860)
 const {anchor,q,first,last}=JSON.parse(fs.readFileSync(path.join(bench,'参考面.json'),'utf8'))
 const plate=path.join(bench,'平面测试.mp4')
 await importFixtures([plate],true);await importFixtures([assets[2]])
 const project=async()=>(await init()).snapshot.project
 const p=await project(),s=p.sequences[0]
 await invoke('edit',{id:p.id,revision:p.revision,label:'贴图',ops:[{op:'add',track:s.tracks[1].id,asset:p.media[1].id,start:0,len:75,patch:{fit:'stretch',pins:[{f:anchor,q}]}}]})
 const clip=async()=>(await project()).sequences[0].tracks[1].clips[0]
 const id=(await clip()).id
 await w.locator('[data-clip="'+id+'"]').click({button:'right'})
 await w.getByText('四角透视',{exact:true}).last().click()
 await w.getByTitle('下个关键帧',{exact:true}).click()
 await click('跟踪下层平面')
 await click('载入跟踪结果')
 await w.getByText('已载入，可逐帧调整后再应用。').waitFor()
 await shot('plane')
 await click('应用透视');await w.locator('.pin-pic').waitFor({state:'hidden'})
 const cp=await clip()
 console.log('四角平面跟踪',cp.pins.length,cp.pins[0].q)
 for(const [a,b] of [[first,cp.pins[0].q],[last,cp.pins.at(-1).q]])assert(a.every((v,i)=>Math.abs(v-b[i])<.01))
 await w.keyboard.press('End')
 await w.waitForTimeout(400)
 await shot('plane-last')
 const {file}=(await init()).snapshot
 await invoke('close');await invoke('open',{path:file})
 assert.deepEqual((await clip()).pins,cp.pins)
 console.log('重开工程保留',cp.pins.length,'个透视帧')
}
