module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,bench,fixtures})=>{
 const path=require('node:path'),fs=require('node:fs')
 await size(1380,860)
 await importFixtures(assets.slice(0,4),true)
 await w.waitForTimeout(700)
 const original=(await init()).snapshot
 const folder=path.dirname(original.file)
 const wait=async id=>{
   for(let i=0;i<180;i++){
     const t=(await invoke('tasks')).find(t=>t.id===id)
     if(t?.state==='done')return t.result
     if(t?.state==='error')throw Error(t.detail)
     await w.waitForTimeout(110)
   }
   throw Error('task '+id)
 }
 const copy=await wait(await invoke('duplicate',{name:'现场交付',pack:true,dir:folder}))
 await invoke('open',{path:copy.file})
 const open=async name=>{await w.locator('.bar-name').click();await w.getByText(name,{exact:true}).first().click()}
 await open('核对打包素材');await click('开始核对')
 await w.getByText(/已核对 4 份原片/).first().waitFor();await shot('verify')
 await w.keyboard.press('Escape')
 const fake=path.join(folder,'搬盘.zxproj'),data=JSON.parse(fs.readFileSync(original.file,'utf8'))
 data.media.forEach(a=>{a.path=path.join(folder,'旧位置',path.basename(a.path))})
 fs.writeFileSync(fake,JSON.stringify(data),{flag:'wx'})
 await invoke('open',{path:fake})
 await w.locator('.link-lost').click()
 await app.evaluate(({dialog},dir)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[dir]})},fixtures)
 await click('选择素材文件夹')
 await w.getByText('链接 4 份',{exact:true}).waitFor()
 await shot('locate')
 await click('链接 4 份')
 await w.getByText(/已重新链接 4 份原片/).first().waitFor()
 await w.keyboard.press('Escape')
 assert((await init()).snapshot.project.media.every(x=>!x.offline&&!x.changed))
 await w.keyboard.press('Control+z')
 await w.locator('.link-lost').waitFor()
 assert((await init()).snapshot.project.media.every(x=>x.offline))
 await click('返回首页')
 await w.locator('.recent-main').first().waitFor()
 const recent=(await init()).recents.find(x=>x.path===fake)
 assert(recent&&!recent.key)
 assert.equal(await w.locator('.recent-main').first().locator('.cover img').count(),0)
 console.log('交付完整、收集校验、批量重连、撤销，离线工程不请求旧封面')
}
