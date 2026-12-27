module.exports=async({w,size,shot,click,assert,init,invoke,assets,importFixtures})=>{
 await size(1440,860)
 await importFixtures(assets.slice(0,2))
 const input=w.getByLabel('剪辑要求',{exact:true})
 const rev=(await init()).snapshot.project.revision
 await input.fill('混剪成 12 秒，横竖各一版，识别字幕，保留原声，复检并导出。')
 await click('核对剪辑要求')
 const pane=w.locator('.ag-plan')
 await pane.getByText(/返工上限 2 轮/).waitFor()
 assert.match(await pane.innerText(),/横竖各一版/)
 await shot('brief')
 await input.fill('口播精剪 15 秒，加字幕，只要工程，不要导出。')
 await pane.getByText(/仅工程/).waitFor()
 assert.doesNotMatch(await pane.innerText(),/返工上限/)
 assert.equal((await init()).snapshot.project.revision,rev)
 assert(!(await invoke('tasks')).find(t=>t.kind==='agent'))
}
