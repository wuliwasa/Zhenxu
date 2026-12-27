const fs=require('node:fs'),path=require('node:path')
module.exports=async({w,assert,init,invoke,click,shot,scope})=>{
 const {file,project}= (await init()).snapshot
 assert(file.startsWith(path.resolve(scope)+path.sep))
 assert(project.name.includes("测试"))
 await w.keyboard.press('t')
 await w.getByText('v002',{exact:false}).first().waitFor()
 const snap=(await init()).snapshot
 assert.equal(snap.project.revision,2)
 const p=JSON.parse(fs.readFileSync(file,'utf8'))
 p.name='协作版本'
 fs.writeFileSync(file,JSON.stringify(p))
 await w.keyboard.press('g')
 await w.keyboard.press('Escape')
 await w.keyboard.press('t')
 await w.getByText('磁盘上的工程已变化',{exact:true}).waitFor()
 await shot('conflict')
 assert.equal((await init()).snapshot.project.name,project.name)
 await click('另存当前副本')
 await click('另存')
 for(let i=0;i<120;i++){
  const task=(await invoke('tasks')).find(t=>t.kind==='pack')
  if(task?.state==='done'){
    const copy=JSON.parse(fs.readFileSync(task.result.file,'utf8'))
    assert(copy.name.includes('副本')&&copy.name.includes('测试'))
    break
  }
  if(i===119)throw Error(JSON.stringify(task))
  await w.waitForTimeout(80)
 }
 await w.keyboard.press('Escape')
 await w.keyboard.press('Control+w')
 await w.getByText('磁盘上的工程已变化',{exact:true}).waitFor()
 assert.equal((await init()).snapshot.project.name,project.name)
 await click('重新载入磁盘版本')
 await w.locator('.bar-name').getByText(p.name,{exact:true}).waitFor()
 assert.equal((await init()).snapshot.project.name,p.name)
 await w.keyboard.press('t')
 await w.getByText('v003',{exact:false}).first().waitFor()
 assert.equal((await init()).snapshot.project.revision,3)
 await click('返回首页')
 await w.getByRole('button',{name:'新建工程'}).waitFor()
 fs.writeFileSync(file,'!corrupt-qa!')
 await invoke('open',{path:file})
 await w.getByText(/已从版本记录恢复/).first().waitFor()
 const recovered=(await init()).snapshot
 assert.equal(recovered.project.revision,3)
 assert.notEqual(recovered.file,file)
 assert.equal(fs.readFileSync(file,'utf8'),'!corrupt-qa!')
 console.log('磁盘修改冲突、另存副本、重载、继续编辑、损坏恢复',recovered.file)
}
