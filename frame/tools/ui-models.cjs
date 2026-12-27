module.exports=async({w,assert,size,init,invoke,shot,assets,importFixtures,click})=>{
 await importFixtures([assets[0],assets[2]])
 const state=await init()
 console.log('local models ready',state.prefs.modelReady,state.prefs.asrReady)
 const ids=state.snapshot.project.media.map(a=>a.id)
 const id=await invoke('catalog-index',{ids,speech:true,vision:true})
 let info
 for(let i=0;i<600;i++){
  const t=(await invoke('tasks')).find(t=>t.id===id)
  if(t.detail!==info){console.log(t.detail);info=t.detail}
  if(['done','error'].includes(t.state)){console.log(t.result);assert.equal(t.state,'done');assert.equal(t.result.bad.length,0);break}
  await w.waitForTimeout(500)
 }
 const hits=await invoke('catalog-search',{ids,mode:'shot'})
 assert(hits.tagged>0 && hits.items.some(x=>!!x.text))
 console.log('检索',hits.tagged,hits.items.slice(0,2))
 const words=await invoke('catalog-search',{ids,mode:'words',query:'country'})
 console.log('对白',words.total)
 assert(words.total>0)
}
