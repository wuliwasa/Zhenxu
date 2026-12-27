
module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,bench})=>{
 const path=require('node:path'),fs=require('node:fs')
 await size(1366,768)
 const {q,anchor,first}=JSON.parse(fs.readFileSync(path.join(bench,'参考面.json'),'utf8'))
 await importFixtures([path.join(bench,'平面测试.mp4')],true)
 const project=async()=>(await init()).snapshot.project
 const clip=p=>p.sequences[0].tracks.flatMap(t=>t.clips)[0]
 const p=await project(),id=clip(p).id
 const nodes=[0,2,4,6].map(i=>[q[i],q[i+1],q[i],q[i+1],q[i],q[i+1]])
 const m={name:'平面',opacity:1,mode:'add',feather:0,keys:[{f:anchor,nodes}]}
 await invoke('edit',{id:p.id,revision:p.revision,label:'轮廓',ops:[{op:'sequence',patch:{w:480,h:270}},{op:'set',id,patch:{roto:[m]}}]})
 await w.locator('[data-clip="'+id+'"]').click()
 await click('裁剪与蒙版')
 await click('分层蒙版 · 1 层')
 await click('轮廓帧 '+(anchor+1))
 await w.getByText('局部形变',{exact:true}).click()
 await click('跟踪轮廓')
 await w.getByRole('button',{name:'采用轨迹 · 替换范围内关键帧'}).waitFor({timeout:12000})
 await shot('roto-track')
 await click('采用轨迹 · 替换范围内关键帧')
 await w.getByLabel('查看跟踪帧').focus();await w.keyboard.press('Home')
 await w.waitForTimeout(360)
 await shot('roto-track2')
 await click('应用分层蒙版')
 await w.waitForTimeout(320)
 const list=clip(await project()).roto[0].keys
 console.log('跟随关键帧',list.length,list[0],first)
 assert(list.length>4&&Math.abs(list[0].nodes[0][0]-first[0])<.01)
 await w.keyboard.press('Control+z');await w.waitForTimeout(200)
 assert.equal(clip(await project()).roto[0].keys.length,1)
}
