const path=require('node:path'),fs=require('node:fs'),cp=require('node:child_process')
module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,bench})=>{
 const qa=async()=>(await init()).snapshot.project,wait=n=>w.waitForTimeout(n)
 await size(1280,720)
 const photos=['ed4408','1543ff'].map(rgb=>{
   const file=path.join(bench,'转场'+rgb+'.png')
   if(!fs.existsSync(file))cp.execFileSync(path.resolve('../deps/media/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe'),['-v','error','-n','-f','lavfi','-i','color=c=0x'+rgb+':s=640x360','-frames:v','1','-threads','1',file],{windowsHide:true})
   return file
 })
 await importFixtures(photos,false)
 let p=await qa()
 const clips=async()=>(await qa()).sequences[0].tracks[2].clips
 await invoke('edit',{id:p.id,revision:p.revision,ops:[0,1,0].map((a,i)=>({op:'add',asset:p.media[a].id,start:i*75,len:75})),label:'试验接缝'})
 await wait(320)
 const rows=await clips()
 await w.locator('[data-clip="'+rows[0].id+'"]').click()
 await click('合成')
 await click('转场')
 const mode=w.locator('.wipe-form')
 await mode.waitFor()
 const base=(await qa()).revision
 await mode.getByRole('button',{name:'纹理',exact:true}).click()
 await mode.getByLabel('试播水墨晕开').click()
 await w.getByRole('button',{name:'停止试播'}).waitFor()
 const scan=async()=>w.locator('canvas.output-canvas').evaluate(c=>{
   const g=c.getContext('2d')
   const data=g.getImageData(0,0,c.width,c.height).data
   let count=0,red=0,blue=0,mid=0
   for(let i=0;i<data.length;i+=352){
     count++
     if(data[i]>198&&data[i+2]<65)red++
     else if(data[i]<75&&data[i+2]>185)blue++
     else mid++
   }
   const sample=[.11,.5,.9].map(x=>Array.from(g.getImageData(c.width*x,c.height*.5,1,1).data))
   return {red:red/count,blue:blue/count,mid:mid/count,sample}
 })
 const colors=[]
 for(let i=0;i<17;i++){await wait(110);colors.push((await scan()).red)}
 console.log('实际画面红色占比',colors.map(x=>+x.toFixed(2)))
 assert(Math.max(...colors)>.92&&Math.min(...colors)<.05&&colors.some(x=>x>.05&&x<.95))
 assert.equal((await qa()).revision,base)
 await click('停止试播')
 await mode.getByRole('button',{name:'水墨晕开',exact:true}).click()
 await wait(390)
 await shot('seam')
 const live=await scan()
 console.log('水墨中点',live)
 assert(live.red>.2&&live.blue>.1)
 const current=(await clips())[1]
 assert.equal(current.inFx,'ink')
 await w.getByLabel('柔边比例').fill('28');await w.getByLabel('柔边比例').press('Enter')
 await mode.getByText('反向',{exact:true}).click()
 await w.getByLabel('时间曲线',{exact:true}).selectOption('linear')
 await w.getByLabel('过渡帧数').fill('22');await w.getByLabel('过渡帧数').press('Enter')
 await click('更新转场')
 await wait(360)
 const c=(await clips())[1]
 assert.equal(c.fadeIn,22);assert.equal(c.start,64)
 assert.deepEqual(c.wipeIn,{reverse:true,timing:'linear',soft:.28})
 await click('剪辑')
 await w.locator('.join-badge').first().click()
 await mode.waitFor()
 assert.equal(await w.getByLabel('时间曲线',{exact:true}).inputValue(),'linear')
 await shot('seam-params')
 await click('撤下转场')
 await wait(240)
 assert.deepEqual((await clips()).map(c=>[c.start,c.len,c.offset,c.fadeIn]),rows.map(c=>[c.start,c.len,c.offset,c.fadeIn]))
 await w.keyboard.press('Control+z');await wait(300)
 assert.equal((await clips())[1].inFx,'ink')
 console.log('转场试播未写工程，改参数、跳转、移除与恢复通过')
}
