'use strict'
// Exercises only examples created in this isolated QA window.
const fs=require('node:fs'),path=require('node:path')
module.exports=async ({app,w,shot,size,bench,scope,click,btn,init,invoke,assert,args})=>{
 const errors=[]
 w.on('pageerror',e=>errors.push(e.message))
 const root=path.join(bench,'分集验收-'+Date.now(),'拾光 · 三集')
 console.log('QA media',root)
 await click('返回首页');await btn('新建工程').waitFor()
 await click('打开示例');await w.locator('.editor').waitFor()
 const p=(await init()).snapshot.project
 const pictures=p.media.filter(a=>a.kind==='video'),sound=p.media.filter(a=>a.kind==='audio')
 assert(pictures.length>=6)
 for(let i=1;i<=3;i++){
   const dir=path.join(root,'第0'+i+'集')
   fs.mkdirSync(dir,{recursive:true})
   for(let j=1;j<=2;j++){
     const a=pictures[(i-1)*2+j-1]
     fs.copyFileSync(a.path,path.join(dir,j+'-'+path.basename(a.path)))
   }
   if(i!==2)fs.writeFileSync(path.join(dir,'第0'+i+'集剧本.txt'),i===1?'从暗处推近，镜头对焦。':'镜头前框与金属齿轮。')
 }
 const shared=path.join(root,'BGM')
 fs.mkdirSync(shared)
 const bed=sound.sort((a,b)=>b.duration-a.duration)[0]
 fs.copyFileSync(bed.path,path.join(shared,'引力与余响.wav'))
 fs.mkdirSync(path.join(root,'第04集'))
 await invoke('settings',{...(await init()).prefs,engine:args.includes('model')?'local':'fast',recordProcess:true,saveFrames:true})
 await click('返回首页');await btn('新建工程').waitFor()
 await size(1280,720);await shot('series-home')
 // Native folder pick mock is scoped to this test process.
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},root)
 await click('AI 剪辑')
 await w.locator('.sr-drop').waitFor()
 await shot('series-empty')
 await w.locator('.sr-drop').click()
 await w.locator('.sr-entry').waitFor()
 assert.equal(await w.locator('.sr-row').count(),4)
 assert.equal(await w.locator('.sr-row.blocked').count(),1)
 await w.locator('.sr-row input').nth(2).uncheck()
 const start=btn('开始剪辑 · 2 集')
 await start.waitFor()
 await w.locator('.sr-entry textarea').fill('按素材顺序剪辑，保留原声，适量特写和分屏。')
 await w.locator('.sr-pop>button').click()
 await w.locator('[aria-label="剪辑风格"]').selectOption('detail')
 await w.locator('.sr-options label').filter({hasText:'识别字幕'}).click()
 await shot('series-settings')
 await w.locator('.sr-pop>button').click()
 await shot('series-list')
 await start.click()
 await click('本集后暂停');await btn('取消暂停').waitFor()
 await w.waitForTimeout(1100)
 await shot('series-run')
 const get=async()=> (await invoke('series',{op:'state'})).batch
 const waitFor=async status=>{
    for(let i=0;i<600;i++){
      const b=await get()
      if(b.status===status)return b
      if(b.status==='ended'||b.error)throw Error(JSON.stringify(b.rows))
      await w.waitForTimeout(350)
    }
    throw Error('timeout '+status)
 }
 const halfway=await waitFor('paused')
 console.log('paused',halfway.rows.map(r=>[r.name,r.status,r.detail.slice(0,120)]))
 assert.deepEqual(halfway.rows.map(r=>r.status),['done','waiting','skipped','blocked'])
 await click('首页');await btn('新建工程').waitFor()
 await click('AI 剪辑')
 await click('继续剪辑')
 const finish=await waitFor('ended')
 console.log('finished',finish.rows.map(r=>[r.name,r.status,r.detail.slice(0,120)]))
 assert.deepEqual(finish.rows.map(r=>r.status),['done','done','skipped','blocked'])
 assert(finish.rows[0].video&&finish.rows[1].video)
 await size(1490,900)
 await w.locator('.sr-row button').first().click()
 await w.waitForFunction(()=>document.querySelector('.sr-screen video')?.readyState>=1)
 await w.locator('video').evaluate(e=>{e.currentTime=Math.min(1.2,e.duration/2)})
 await w.waitForFunction(()=>document.querySelector('.sr-screen video')?.readyState>=2)
 await shot('series-done')
 await w.locator('.sr-row button').last().click()
 const fix=path.join(root,'第04集','已补画面.mp4')
 fs.copyFileSync(pictures[6].path,fix)
 await click('重试本集')
 await btn('本集后暂停').waitFor()
 const fixed=await waitFor('ended')
 assert.deepEqual(fixed.rows.map(r=>r.status),['done','done','skipped','done'])
 assert.equal(fixed.rows[0].attempts,1)
 await w.locator('.sr-row button').first().click()
 await shot('series-result')
 await click('打开工程');await w.locator('.editor').waitFor()
 const selected=(await init()).snapshot.project
 assert.equal(selected.name,'第01集')
 assert.equal(selected.brief,'从暗处推近，镜头对焦。')
 assert(selected.media.some(m=>m.name.includes('引力')))
 await shot('series-project')
 await click('返回首页');await btn('新建工程').waitFor()
 await click('AI 剪辑');await click('新建批次');await click('历史批次')
 await w.locator('.menu button').filter({hasText:'拾光 · 三集'}).first().click()
 await btn('输出目录').waitFor()
 await click('新建批次');await click('新建单集')
 await w.locator('.ai-focus').waitFor()
 assert.deepEqual(errors,[])
 console.log('series passed',finish.out)
}
