import assert from 'node:assert/strict'
import {canSendImages,clientConfig,clients,profile,service,services} from '../core/connections'
import {endpoint,listModels,requestBody,serviceReply} from '../agent/services'

async function test(){
 const controller=new AbortController()
 const stub='test-local'
 const model=(provider:string)=>({...profile(undefined,provider),provider,apiKey:stub})
 const input={model:'fixture',messages:[{role:'system',content:'只返回 JSON'},{role:'user',content:'选镜'}],temperature:.1,max_tokens:420}
 const vision={...input,messages:[input.messages[0],{role:'user',content:[{type:'image_url',image_url:{url:'data:image/jpeg;base64,AAAA'}}]}]}
 const response={choices:[{message:{content:'{"ok":true}'}}]}
 let queue:any[]=[],reply:any=response,code=200
 const real=global.fetch
 global.fetch=async(url:any,options:any)=>{
   queue.push({url,...options,body:options.body?JSON.parse(options.body):undefined})
   return new Response(JSON.stringify(reply),{status:code})
 }
 try{
    assert.equal(services.length,17)
    assert.equal(new Set(services.map(s=>s.id)).size,services.length)
    for(const spec of services.filter(s=>s.id!=='custom')){
      const c=model(spec.id)
      if(!c.model)c.model='fixture'
      const value=await serviceReply(c,{...input,model:c.model},controller.signal)
      const r=queue.pop()
      assert.equal(r.url,endpoint(spec.url,spec.id))
      assert.equal(r.redirect,'error')
      assert.equal(r.body.model,c.model)
      if(c.provider==='claude'){
        assert.equal(r.headers['x-api-key'],stub)
        assert.equal(r.headers.Authorization,undefined)
      }else{
        assert.equal(r.headers.Authorization,'Bearer '+stub)
        assert.equal(value.choices[0].message.content,response.choices[0].message.content)
      }
    }
    const ds=model('deepseek')
    assert.equal(endpoint(ds.url),'https://api.deepseek.com/chat/completions')
    assert.equal(requestBody(ds,input).thinking.type,'disabled')
    assert(!canSendImages('deepseek','deepseek-v4-pro'))
    assert.throws(()=>requestBody({...ds,model:'deepseek-v4-pro'},vision),/文字/)
    assert.equal(requestBody(model('qwen'),input).enable_thinking,false)
    const gpt=requestBody({...model('openai'),model:'gpt-5-mini'},input)
    assert.equal(gpt.temperature,undefined);assert(gpt.max_completion_tokens>=1200);assert.equal(gpt.max_tokens,undefined)
    const c=model('claude')
    reply={usage:{input_tokens:12,output_tokens:15},content:[{type:'thinking',thinking:'未使用'},{type:'text',text:'已选镜'}]}
    const v=await serviceReply(c,vision,controller.signal),r=queue.pop()
    assert.equal(v.choices[0].message.content,'已选镜')
    assert.equal(v.usage.prompt_tokens,12)
    assert.equal(r.body.system,'只返回 JSON')
    assert.equal(r.body.messages[0].content[0].source.data,'AAAA')
    reply={data:[{id:'a'},{id:'b'},{id:'a'},{id:'\t'},{id:null}]}
    assert.deepEqual(await listModels({...ds,url:endpoint(ds.url)}),['a','b'])
    assert.equal(queue.pop().url,'https://api.deepseek.com/models')
    code=401
    await assert.rejects(serviceReply(ds,input,controller.signal),/401/)
    for(const url of ['https://x.invalid/v1/?api=secret','http://cloud.invalid','https://account@my.invalid','file:///test'])assert.throws(()=>endpoint(url))
    const exe="D:\\剪辑's\\帧序\\zx-agent.exe"
    for(const [k] of clients){
       const text=clientConfig(k,exe)
       if(k==='cmd'){assert(text.includes("剪辑''s"));continue}
       if(k==='toml'){assert.equal(JSON.parse(text.split('\n')[1].split(' = ')[1]),exe);continue}
       const doc=JSON.parse(text)
       const card=doc.mcpServers?.zhenxu||doc.servers?.zhenxu||doc.mcp?.servers?.zhenxu||doc.mcp?.zhenxu
       assert.deepEqual(Array.isArray(card.command)?card.command:[card.command,...card.args],[exe,'--mcp'])
    }
    assert.equal(service('missing').id,'custom')
    console.log('16 组服务请求、两种响应体、模型列表、拒绝不支持的画面、客户端路径转义通过。未连接实际云服务。')
 }finally{global.fetch=real}
}
test().catch(e=>{console.error(e);process.exitCode=1})
