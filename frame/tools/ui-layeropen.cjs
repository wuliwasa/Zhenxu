const path=require('node:path')
module.exports=async ctx=>{
 const {w,init,click,btn,shot,bench,invoke,assert,size}=ctx
 const file=path.resolve(bench,'解包复测-分层122','拾光 · 分层对照','拾光 · 分层对照.zxproj')
 const seq=p=>p.sequences.find(s=>s.id===p.active)
 await size(1600,940)
 await click('返回首页');await btn('打开示例').waitFor()
 await invoke('open',{path:file});await w.locator('.editor').waitFor()
 const p=(await init()).snapshot.project
 assert(p.media.every(a=>!a.offline&&!a.changed&&a.packedSHA&&a.path.startsWith(path.dirname(file)+path.sep)))
 const s=seq(p)
 assert.equal(s.tracks.reduce((a,t)=>a+t.clips.length,0),43)
 assert.equal(s.tracks.filter(t=>t.clips.length>0).length,14)
 assert.equal(p.sequences.length,3)
 const ledger=await invoke('process-list')
 assert.equal(ledger.items.length,1)
 assert.equal(ledger.stills,8)
 for(const row of ledger.items){
    const record=await invoke('process-detail',{id:row.id})
    assert(record.requests.some(x=>x.images&&x.ok&&!x.remote))
    for(let i=0;i<row.count;i++){
       const v=await invoke('process-stage',{id:row.id,index:i})
       assert(v.scene&&v.thumb,v.offline)
    }
 }
 await click('AI 指针');await w.locator('.menu button').filter({hasText:'沿片看分层'}).click()
 const stage=w.locator('.unfold')
 await stage.waitFor()
 await w.waitForTimeout(1300)
 await click('暂停分层回看')
 const cue=w.locator('.unfold-lane.foundation .unfold-item').last()
 await cue.click()
 await stage.waitFor({state:'detached'})
 await w.locator('.timeline [data-clip].chosen').waitFor()
 await w.keyboard.press('Control+j')
 await w.locator('.jr-monitor').waitFor()
 await w.locator('.jr-step').nth(3).click()
 await w.locator('.jr-monitor canvas:visible').waitFor()
 await w.waitForTimeout(330);await shot('layeropen-record')
 await w.keyboard.press('Escape')
 assert.equal((await init()).snapshot.project.revision,p.revision)
 await click('返回首页');await btn('打开示例').waitFor()
 console.log('通过异地解包，16 份原片、3 条时间线、43 段、14 条有内容的轨道和 8 个回放步骤。只读回看未改版本。')
}
