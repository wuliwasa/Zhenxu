const cp=require('node:child_process'),path=require('node:path'),fs=require('node:fs')
module.exports=function directKit({bundle,scope,assert}){
  if(!bundle){
    fs.mkdirSync(path.resolve(scope,'resources'),{recursive:true})
    for(const [a,b] of [['zx-agent.exe','zx-agent.exe'],['bridge.cjs','resources/bridge.cjs']])fs.copyFileSync(path.resolve('build',a),path.resolve(scope,b))
    fs.copyFileSync(path.resolve('../deps/electron/electron.exe'),path.resolve(scope,'帧序.exe'))
    for(const file of fs.readdirSync(path.resolve('../deps/electron')))if(file.endsWith('.dll')||file.endsWith('.dat')||file.endsWith('.bin'))fs.copyFileSync(path.resolve('../deps/electron',file),path.resolve(scope,file))
  }
  const exe=path.resolve(scope,'zx-agent.exe')
  const cli=(cmd,args={})=>{
    const r=cp.spawnSync(exe,[cmd,'-'],{windowsHide:true,timeout:65000,encoding:'utf8',maxBuffer:4*1024*1024,input:JSON.stringify(args)})
    if(r.error)throw r.error
    if(!r.stdout)throw Error(cmd+' '+r.status+': '+r.stderr)
    return JSON.parse(r.stdout)
  }
  const must=(c,a)=>{const r=cli(c,a);assert.equal(r.ok,true,c+'/'+r.error);return r.value}
  const deny=(c,a)=>{const r=cli(c,a);assert.equal(r.ok,false,'拒绝测试 '+c);console.log('拒绝',c,r.error)}

  return {exe,must,deny,cli}
}
