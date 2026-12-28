const cp=require("node:child_process")
const assert=require('node:assert/strict')
const path=require('node:path')
const exe=path.resolve(process.argv[2]||"../release/帧序","zx-agent.exe")
function run(args,input=''){
  const r=cp.spawnSync(exe,args,{windowsHide:true,input,timeout:args[0]==='verify'?240000:6000,encoding:'utf8'})
  if(r.error)throw r.error
  return r
}
function book(arg,input,valid=true){
  const r=run(arg===undefined?['handbook']:['handbook',arg],input)
  assert.equal(r.status,valid?0:1)
  const data=JSON.parse(r.stdout)
  assert.equal(data.ok,valid)
  if(!valid){
    assert.ok(data.error&&!data.value)
    assert.doesNotMatch(data.error,/private-value|[A-Z]:\\/i)
  }
  return data.value
}
const index=book()
assert.match(index.guide,/zx_status/)
assert.ok(index.chapters.length>1)
assert.equal(index.chapters[0].chapter,1)
const first=book(JSON.stringify({chapter:1}))
assert.ok(first.text.includes(index.chapters[0].title))
const hits=book('-',JSON.stringify({query:'冲击波'}))
assert.ok(hits.chapters.some(c=>c.title.includes('冲击波')))
book('{"path":"private-value"}',undefined,false)
book('private-value',undefined,false)
console.log('handbook',index.version,index.chapters.length,'章，指南、正文、检索及错误处理通过')
for(const cmd of ["help","status","--mcp",...(process.argv.includes("--verify")?["verify"]:[])]){
  const r=run([cmd],JSON.stringify({jsonrpc:'2.0',id:1,method:"tools/list"})+"\n")
  console.log(cmd,r.status,cmd==='status'?'':r.stdout?.slice(0,220),r.stderr)
  const data=JSON.parse(r.stdout)
  if(cmd==='verify'){assert.equal(data.bad,0);assert.equal(r.status,0);assert(data.total>2000)}
  if(cmd==='help')assert.ok(data.tools.length>=9&&data.tools.some(t=>t.name==='zx_handbook'))
  if(cmd==='--mcp'){
    assert.ok(data.result.tools.length>=20)
    const finish=data.result.tools.find(t=>t.name==='zx_finish')
    assert(finish&&!finish.annotations.readOnlyHint)
    assert.deepEqual(finish.inputSchema.required.slice().sort(),['job','project','requestId','revision','session'])
    const recut=data.result.tools.find(x=>x.name==='zx_recut')
    assert.ok(recut?.inputSchema?.properties?.ticket&&recut.inputSchema.properties.changes)
    for(const name of ['zx_transcribe','zx_contact','zx_note','zx_script','zx_styles','zx_screen'])assert.ok(data.result.tools.some(t=>t.name===name))
    const music=data.result.tools.find(t=>t.name==='zx_music')
    assert(music?.annotations.readOnlyHint&&music.inputSchema.properties.query)
    const contact=data.result.tools.find(t=>t.name==='zx_contact')
    assert(contact.inputSchema.properties.asset&&!contact.inputSchema.required.includes('samples'))
    const screen=data.result.tools.find(t=>t.name==='zx_screen')
    assert(screen.annotations.readOnlyHint&&screen.inputSchema.required.includes('revision'))
    assert.ok(data.result.tools.find(x=>x.name==='zx_conform'&&x.annotations.readOnlyHint&&x.inputSchema.required.includes('asset')))
    const tool=data.result.tools.find(x=>x.name==='zx_plan')
    assert.equal(tool.inputSchema.properties.repairs.maximum,2)
    const handbook=data.result.tools.find(x=>x.name==='zx_handbook')
    assert.ok(handbook.annotations.readOnlyHint&&!handbook.annotations.openWorldHint)
    assert.equal(handbook.inputSchema.properties.chapter.minimum,1)
    assert.equal(handbook.inputSchema.additionalProperties,false)
    const invalid=[{chapter:0},{chapter:0.5},{chapter:index.chapters.length+1},{chapter:1,query:'冲击波'},{query:' '},{query:'a'.repeat(121)},{query:4},null,[],{path:'private-value'}]
    const input=[
      {method:'initialize',params:{protocolVersion:'2025-11-25'}},
      {method:'prompts/list'},
      {method:'prompts/get',params:{name:'zhenxu_deliver',arguments:{brief:'把素材剪成获准的版本'}}},
      ...[undefined,{chapter:1},{query:'冲击波'},...invalid].map(args=>({method:'tools/call',params:{name:'zx_handbook',arguments:args}}))
    ].map((m,id)=>JSON.stringify({jsonrpc:'2.0',id,...m})).join('\n')+'\n'
    const out=run([cmd],input)
    assert.equal(out.status,0)
    const [init,list,get,guide,chapter,search,...errors]=out.stdout.trim().split('\n').map(x=>JSON.parse(x).result)
    assert.match(init.instructions,/zx_handbook/)
    assert.equal(init.serverInfo.version,index.version)
    assert.deepEqual(JSON.parse(guide.content[0].text),index)
    assert.deepEqual(JSON.parse(chapter.content[0].text),first)
    assert.deepEqual(JSON.parse(search.content[0].text),hits)
    assert.equal(errors.length,invalid.length)
    for(const result of errors){
      assert.ok(result.isError&&result.content[0].text)
      assert.doesNotMatch(result.content[0].text,/private-value|[A-Z]:\\|TypeError|尚未连接/i)
    }
    assert.equal(list.prompts.length,5)
    assert.match(get.messages[0].content.text,/zx_edit/)
    assert.match(get.messages[0].content.text,/获准的版本/)
    console.log('MCP',data.result.tools.length,'项工具',list.prompts.length,'项委托模板通过')
  }
}
