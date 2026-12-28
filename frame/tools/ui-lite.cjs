// A clean desktop session with the released no-weight runtime. Set ZX_MODEL_TESTS
// to exercise the optional native file-chooser workflow with local QA packs.
const path=require('node:path'),fs=require('node:fs')
module.exports=async({app,w,size,init,invoke,assets,assert,importFixtures,click,shot,bundle,scope})=>{
 const first=(await init()).prefs
 assert.equal(first.lite,true)
 assert.equal(first.modelReady,false)
 assert.equal(first.asrReady,false)
 assert.equal(Object.values(first.packs).filter(Boolean).length,0)
 await size(1300,760)
 const task=async id=>{
   for(let i=0;i<1000;i++){
     const t=(await invoke('tasks')).find(t=>t.id===id)
     if(t&&['error','done','canceled'].includes(t.state)){
       console.log(t.kind,t.state,t.detail,t.result?.notes,t.result?.report?.checks)
       assert.equal(t.state,'done')
       return t.result
     }
     await w.waitForTimeout(200)
   }
   throw Error('等待任务超时')
 }
 await importFixtures([assets[0],assets[1]],true)
 const project=async()=>(await init()).snapshot.project
 const before=await project(),ids=before.media.map(a=>a.id)
 const job=await task(await invoke('agent',{mode:'repair',prompt:'精剪复审，保留原声',ids:[],useAI:true,export:true,repairs:2}))
 const after=await project()
 assert.deepEqual(after.sequences.find(x=>x.id===before.active),before.sequences[0])
 assert.notEqual(after.active,before.active)
 assert(job.files.some(file=>/\.mp4$/i.test(file)&&fs.statSync(file).size>0))
 assert(!(await init()).prefs.modelReady)
 await w.keyboard.press('Escape')
 const {must,deny}=require('./direct-kit.cjs')({bundle,scope,assert})
 const grant={on:true,words:true,edit:true,frames:false,export:false,ids,directOnly:true,remember:false,imports:false}
 await invoke('external',grant)
 const batch={project:after.id,sequence:after.active,revision:after.revision}
 const params={...batch,center:63}
 deny('screen',params)
 await invoke('external',{...grant,frames:true})
 const info=must('status')
 assert.deepEqual(info.models,first.packs)
 assert(info.access.screen&&!info.access.delegate)
 const board=must('screen',params)
 assert.equal(board.samples.length,9)
 assert(board.preview.data.length>500&&!JSON.stringify(board).includes(assets[0]))
 const clip=after.sequences.find(s=>s.id===after.active).tracks.flatMap(t=>t.clips).find(c=>c.asset)
 const edit={...batch,ops:[{op:'set',id:clip.id,patch:{db:-2}}],requestId:'轻量直剪',reason:'验证无模型时可在副本调整电平'}
 must('simulate',{...edit,requestId:'轻量预演'})
 must('edit',edit)
 deny('screen',params)
 assert.equal(must('status').revision,batch.revision+1)
 await invoke('external',{...grant,on:false})
 deny('status')
 console.log('未装模型时，授权范围、逐帧对照、预演、直接剪辑及版本保护通过')
 await w.keyboard.press('Escape')
 await w.locator('.right-panel>.tabs').getByText('剪辑助手',{exact:true}).click()
 await click('字幕识别 · 可选安装')
 const packs=w.locator('.offline-models')
 await packs.locator('button').first().waitFor()
 assert.match(await packs.innerText(),/0 \/ 5 已就绪/)
 assert(await packs.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 await shot('lite-packs')
 const root=process.env.ZX_MODEL_TESTS
 if(!root)return
 const select=async label=>{
   const file=path.resolve(root,'帧序-'+label+'.zxmodel')
   assert(fs.existsSync(file))
   await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},file)
   await click('添加离线模型包')
   await packs.getByText('「'+label+'」已安装',{exact:false}).waitFor({timeout:60000})
 }
 await select('人脸位置')
 assert((await init()).prefs.packs.faces)
 assert(!(await init()).prefs.asrReady)
 await select('字幕识别')
 assert.match(await packs.innerText(),/2 \/ 5 已就绪/)
 await shot('lite-installed')
 await click('保存')
 const prefs=(await init()).prefs
 assert(prefs.asrReady&&!prefs.modelReady&&prefs.packs.faces&&!prefs.packs.audio)
 const index=await task(await invoke('catalog-index',{ids:[ids[0]],speech:true,vision:false}))
 assert.equal(index.bad.length,0)
 const words=await invoke('catalog-search',{ids,mode:'words',query:'country'})
 assert(words.total>0)
 console.log('离线包按需安装，识别后命中对白',words.total)
}
