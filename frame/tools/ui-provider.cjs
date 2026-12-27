const {createServer}=require('node:http')
const path=require('node:path'),fs=require('node:fs')
module.exports=async({app,w,assert,init,invoke,shot,click,btn,size,importFixtures,assets,scope,bundle})=>{
 const models=[]
 const seen=[],model='local-test-json',key='QA-temporary-'+Math.random().toString(16).slice(2)
 let error=false
 const server=createServer((req,res)=>{
    let b=''
    req.setEncoding('utf8')
    req.on('data',t=>b+=t)
    req.on('end',()=>{
      if(req.method==='GET'){
        models.push({url:req.url,auth:req.headers.authorization===('Bearer '+key)})
        res.writeHead(200,{'content-type':'application/json'})
        res.end(JSON.stringify({data:[{id:'deepseek-flash'},{id:'deepseek-v4-pro'}]}))
        return
      }
      const payload=JSON.parse(b)
      seen.push({body:b,payload,url:req.url,auth:req.headers.authorization===('Bearer '+key)})
      const content=payload.messages.length===1?'{"ok":true}':'{"summary":"第一镜承接后面的竖画幅特写。","order":[1,2,3,4]}'
      res.writeHead(error?400:200,{'content-type':'application/json'})
      res.end(JSON.stringify({choices:[{message:{role:'assistant',content}}],usage:{prompt_tokens:345,completion_tokens:18}}))
    })
 })
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve())})
 try{
   await size(1380,880)
   await importFixtures(assets.slice(0,4))
   const base=(await init()).snapshot
   const p=base.project
   const url='http://127.0.0.1:'+server.address().port+'/v1'
   const begin=(allow,remember=false)=>app.evaluate(({dialog},[allow,remember])=>{
      dialog.showMessageBox=async(_,x)=>{
        if(!['测试模型连接','本次模型授权'].includes(x.title)||!x.detail.includes('发送')||x.defaultId!==0||x.cancelId!==0)throw Error('意外提示')
        return {response:allow?1:0,checkboxChecked:remember}
      }
   },[allow,remember])
   await begin(false)
   const test={url,model,key}
   assert.equal(await invoke('test-model',test),null);assert.equal(seen.length,0)
   await begin(true)
   const verified=await invoke('test-model',test)
   assert.equal(verified.model,model)
   assert.equal(seen.length,1)
   assert.equal(seen[0].payload.messages.length,1)
   assert(!seen[0].body.includes(p.name))
   assert(seen[0].auth&&seen[0].url==='/v1/chat/completions')
   const prefs=(await init()).prefs
   assert(!bundle||!prefs.url,'验收用单独环境，已有设定时拒绝覆盖')
   const saved=await invoke('settings',{...prefs,...test,maxFrames:3})
   assert(saved.hasKey);assert(!JSON.stringify(saved).includes(key))
   await assert.rejects(invoke('test-model',{url:url+'/other',model}),/地址已变更/)
   const deep=await invoke('settings',{...saved,provider:'deepseek',url:url+'/deepseek',model:'deepseek-flash'})
   assert.equal(deep.hasKey,false)
   assert.equal(deep.profiles.custom.hasKey,true)
   const ids=await invoke('list-models',{provider:'deepseek',url:url+'/deepseek',model:''})
   assert.deepEqual(ids,['deepseek-flash','deepseek-v4-pro'])
   await invoke('list-models',{provider:'custom',url,model:''})
   assert(!models[0].auth&&models[1].auth)
   await invoke('settings',saved)
   let request={prompt:'混剪成 3 秒的横屏短片，强调反差',mode:'mix',target:3,ids:p.media.slice(0,2).map(a=>a.id),useAI:true,useCloud:true,requireService:true,sendText:false,sendVision:false,export:false,captions:false,faceCheck:false,budget:1}
   const wait=async(id)=>{
     for(let i=0;i<1500;i++){
       const task=(await invoke('tasks')).find(t=>t.id===id)
       if(task&&['done','error','cancelled'].includes(task.state))return task
       await w.waitForTimeout(110)
     }
     throw Error('选镜任务超时')
   }
   await begin(false)
   assert.equal(await invoke('agent',request),null);assert.equal(seen.length,1)
   await begin(true)
   await assert.rejects(invoke('agent',{...request,ids:[]}),/明确选择/)
   await assert.rejects(invoke('agent',{...request,mode:'edit',prompt:'片段放大到 120%'}),/本机/)
   assert.equal(seen.length,1)
   const task=await wait(await invoke('agent',request))
   console.log('文本反馈',task.state,task.detail)
   assert.equal(task.state,'done',task.detail)
   assert.equal(seen.length,2)
   const report=await invoke('process-detail',{id:task.result.record})
   assert.equal(report.card.source,'service')
   assert.equal(report.requests[0].input,345)
   assert.equal(report.requests[0].images,0)
   assert(!seen[1].body.includes('base64')&&!seen[1].body.includes('sourceName'))
   assert(!JSON.stringify(report).includes(key))
   const frames=await wait(await invoke('agent',{...request,sendVision:true}))
   assert.equal(frames.state,'done',frames.detail)
   assert.equal(seen.length,3)
   const visual=await invoke('process-detail',{id:frames.result.record})
   assert(visual.requests[0].images>0&&visual.requests[0].images<=3)
   assert.equal((seen[2].body.match(/base64/g)||[]).length,visual.requests[0].images)
   for(const r of seen){
      assert(r.auth&&r.url==='/v1/chat/completions')
      assert(!r.body.includes(p.name)&&!r.body.includes(p.id))
      for(const a of p.media)assert(!r.body.includes(a.name)&&!r.body.includes(a.id))
   }
   await click('剪辑回放')
   await click('模型与授权')
   await w.getByText('收到有效结果',{exact:true}).first().waitFor()
   await shot('provider')
   await w.keyboard.press('Escape')
   error=true
   const rev=(await init()).snapshot.project.revision
   const failed=await wait(await invoke('agent',request))
   console.log('返回失败',failed.state,failed.detail)
   assert.equal(failed.state,'error')
   assert.equal((await init()).snapshot.project.revision,rev)
   const items=(await invoke('process-list')).items
   const denied=items.find(x=>x.job===failed.id)
   assert.equal(denied.state,'rejected')
   assert.equal((await invoke('process-detail',{id:denied.id})).requests[0].ok,false)
   const fallback=await wait(await invoke('agent',{...request,requireService:false}))
   assert.equal(fallback.state,'done')
   assert.equal((await init()).snapshot.project.revision,rev+1)
   assert.equal(seen.length,5)
   error=false
   await begin(true,true)
   assert.equal((await wait(await invoke('agent',request))).state,'done')
   assert((await init()).serviceTrust)
   await begin(false)
   assert.equal((await wait(await invoke('agent',request))).state,'done')
   assert.equal(await invoke('agent',{...request,sendVision:true}),null)
   assert.equal(await invoke('agent',{...request,sendText:true}),null)
   assert.equal(await invoke('agent',{...request,budget:7}),null)
   assert.equal(await invoke('agent',{...request,ids:p.media.slice(1,3).map(a=>a.id)}),null)
   await invoke('service-clear')
   assert.equal(await invoke('agent',request),null)
   assert.equal((await init()).serviceTrust,false)
   const local=await invoke('settings',{...prefs,forgetKey:true})
   assert(!local.hasKey)
   assert.equal(seen.length,7)
   const events=fs.readFileSync(path.resolve(scope,'数据','授权记录.jsonl'),'utf8')
   assert(!events.includes(key))
   assert(events.includes('测试模型')&&events.includes('模型分析')&&events.includes('复用本次模型授权'))
   console.log('仅限本机的接口测试完成。取消、测试、文字、图像、失败停止、回退与授权日志均通过。')
 }finally{server.closeAllConnections();server.close()}
}
