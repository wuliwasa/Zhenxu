module.exports=async({w,assert,size,init,invoke,click,shot,assets,importFixtures})=>{
 const wait=ms=>w.waitForTimeout(ms)
 await size(1280,860)
 await importFixtures([assets[0],assets[3]])
 const p=(await init()).snapshot.project,s=p.sequences[0],t=s.tracks
 const a=p.media[0],b=p.media[1]
 const {ids}=await invoke('edit',{id:p.id,revision:p.revision,label:'声音卡点',ops:[
 ...[0,1,2,3].map(i=>({op:'add',asset:a.id,track:t[2].id,start:57*i,len:57,offset:1+2*i})),
 {op:'add',asset:b.id,track:t[3].id,start:0,len:233}
 ]})
 await wait(600);await w.keyboard.press('Shift+z')
 await w.locator('[data-clip="'+ids.at(-1)+'"]').click()
 await click('声音卡点')
 await w.getByText('将画面剪点对齐到节奏').click()
 await click('下一个节奏点')
 await wait(200);await shot('rhythm')
 await click('应用卡点')
 await wait(310)
 const now=(await init()).snapshot.project.sequences[0]
 console.log(now.marks.length,'个标记',now.tracks[2].clips.map(c=>c.start))
 assert(now.marks.length>=8);assert.deepEqual(now.tracks[3].clips.map(x=>[x.start,x.len]),[[0,233]])
 await shot('rhythm-result')
 await w.keyboard.press('Control+z');await wait(320)
 assert.equal((await init()).snapshot.project.sequences[0].marks.length,0)
}
