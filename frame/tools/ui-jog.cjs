module.exports=async({w,assert,size,init,invoke,click,shot,assets,importFixtures})=>{
 await size(1366,768)
 await importFixtures([assets[0]],true)
 await w.waitForTimeout(510)
 await w.evaluate(()=>{
   window.jogStarts=[]
   const start=AudioBufferSourceNode.prototype.start
   AudioBufferSourceNode.prototype.start=function(...a){
     window.jogStarts.push([this.buffer.length,...a]);return start.apply(this,a)
   }
 })
 const entries=()=>w.evaluate(()=>window.jogStarts)
 await w.keyboard.press('ArrowRight');assert.equal((await entries()).length,0)
 await w.keyboard.press('Shift+s')
 await w.keyboard.press('ArrowRight')
 await w.waitForTimeout(176)
 const start=await entries()
 console.log('步进',start)
 assert.equal(start.length,1);assert(Math.abs(start[0][2]-2/30)<.0001)
 assert(start[0][3]>.075&&start[0][3]<.09)
 const bar=await w.locator('.seek-mini').boundingBox()
 await w.mouse.move(bar.x+bar.width*.28,bar.y+4);await w.mouse.down()
 await w.mouse.move(bar.x+bar.width*.64,bar.y+4,{steps:26})
 await w.mouse.up()
 await w.waitForTimeout(260)
 const all=await entries()
 console.log('拖动',all.length,all.at(-1))
 assert(all.length>=3)
 await w.locator('.speaker').hover()
 await w.waitForTimeout(140)
 await shot('jog')
 await w.locator('.jog-listen').click()
 await w.keyboard.press('ArrowRight')
 await w.waitForTimeout(140)
 assert.equal((await entries()).length,all.length)
 await w.locator('.main-play').click();await w.waitForTimeout(330)
 await w.locator('.main-play').click()
 assert((await entries()).at(-1)[3]>.09)
}
