module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,screen})=>{
 await size(1366,780)
 await importFixtures([assets[0]],true)
 const p=async()=>(await init()).snapshot.project,track=async()=>(await p()).sequences[0].tracks[2]
 await w.getByRole('button',{name:'混音',exact:true}).first().click()
 await click('轨道自动化')
 const plot=w.locator('.ride-plot'),point=async(x,y)=>{const r=await plot.boundingBox();await w.mouse.dblclick(r.x+r.width*x,r.y+r.height*y)}
 await point(.06,.34)
 await point(.24,.61)
 await w.getByLabel('自动化插值').selectOption('smooth')
 await point(.40,.32);await point(.55,.37);await point(.82,.66)
 await w.getByLabel('节点偏移').fill('-10.5')
 await w.keyboard.press('Enter')
 await w.waitForTimeout(150)
 await shot('automation')
 assert.equal(await w.locator('.ride-node').count(),5)
 await w.locator('dialog .seg').getByText('声像',{exact:true}).click()
 await point(.04,.5)
 const r=await w.getByLabel('拖动写入曲线').boundingBox()
 await w.mouse.move(r.x+r.width*.3,r.y+r.height*.5);await w.mouse.down()
 for(let i=1;i<=12;i++){
  await w.mouse.move(r.x+r.width*(.3+.5*i/12),r.y+r.height*.5)
  await w.waitForTimeout(65)
 }
 await w.mouse.up()
 await w.getByText(/已记录 .+ 个时间位置/).waitFor()
 console.log('写入声像',await w.locator('.ride-node').count())
 await shot('automation-ride')
 await click('应用曲线')
 await w.locator('dialog').waitFor({state:'hidden'})
 const cp=(await track()).automation
 console.log('轨道曲线',cp?.db?.map(x=>[x.f,x.v]),cp?.pan?.map(x=>[x.f,x.v]))
 assert(cp.db.length===5&&cp.db[1].mode==='smooth'&&cp.db.at(-1).v===-10.5)
 assert(cp.pan.length>=4&&cp.pan.some(x=>x.v>.39)&&cp.pan.some(x=>x.v<-.2))
 await w.keyboard.press('Control+z');await w.waitForTimeout(220);assert(!(await track()).automation)
}
