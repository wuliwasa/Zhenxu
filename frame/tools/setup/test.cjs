'use strict'
// Synthetic package only. No installed application is started, modified or read.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto'),{spawnSync}=require('node:child_process')
const build=require('./build.cjs')
const qa=path.resolve(__dirname,'../../../bench/帧序安装验收')
fs.mkdirSync(qa,{recursive:true})
assert.equal(path.relative(qa,fs.realpathSync.native(qa)),'')
const tmp=fs.mkdtempSync(path.join(qa,'小包-')),at=(...s)=>path.join(tmp,...s),history=at('先前清单')
const sum=body=>createHash('sha256').update(body).digest('hex')
const write=(file,body)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,body,{flag:'wx'})}
const manifest='安装文件校验.json'
const read=(dir,file)=>fs.readFileSync(path.join(dir,file),'utf8')
function sample(ver,files){
 const source=at(ver,'样品'),out=at(ver,'安装包'),rows=[]
 for(const [name,text] of Object.entries(files)){
   write(path.join(source,name),text)
   rows.push([name,Buffer.byteLength(text),sum(text)])
 }
 const list=JSON.stringify({name:'帧序',version:ver,size:rows.reduce((n,r)=>n+r[1],0),sha256:rows})
 write(path.join(source,manifest),list)
 const result=build(source,out,history)
 write(path.join(history,sum(list)+'.json'),list)
 return {...result,list}
}
function test(pkg,dir,ok=true){
 const r=spawnSync(pkg.setup,['--test-install',dir],{encoding:'utf8',windowsHide:true,timeout:45000})
 if(r.error)throw r.error
 if(r.status!==(ok?0:1))throw Error('意外返回 '+r.status+' '+r.stdout+' '+r.stderr+' '+dir)
}
const old={'帧序.exe':'v1','zx-agent.exe':'zx','resources\\app.asar':'code','许可\\说明.txt':'A','测试空文件':''}
const current={...old,'帧序.exe':'v2','resources\\app.asar':'B','许可\\说明.txt':'更新','新增.txt':'追加'}
const first=sample('1.22.0',old),second=sample('1.23.0',current)
const place=at("帧序 测试's")
test(first,place)
assert.equal(read(place,manifest),first.list)
for(const key of ['数据','工程','缓存','音乐库'])write(path.join(place,key,'私有.txt'),'private')
test(second,place)
assert.equal(read(place,manifest),second.list)
for(const key of ['数据','工程','缓存','音乐库'])assert.equal(read(place,key+'\\私有.txt'),'private')
for(const [k,v] of Object.entries(current))assert.equal(read(place,k),v)
const backup=fs.readdirSync(place).find(k=>k.startsWith('更新前-'))
assert(backup)
assert.equal(read(path.join(place,backup),manifest),first.list)
assert.equal(read(path.join(place,backup),'帧序.exe'),'v1')
test(second,place)
assert.equal(fs.readdirSync(place).filter(k=>k.startsWith('更新前-')).length,1)
fs.writeFileSync(path.join(place,'帧序.exe'),'local')
test(second,place,false)
assert.equal(read(place,'帧序.exe'),'local')
const dirty=at('已有私人内容')
write(path.join(dirty,'用户文档.txt'),'unchanged')
test(second,dirty,false)
assert.deepEqual(fs.readdirSync(dirty),['用户文档.txt'])
test(second,path.join(path.dirname(qa),path.basename(tmp)+'非验收'),false)
const broken=at('更新异常')
test(first,broken)
const readonly=path.join(broken,'帧序.exe')
fs.chmodSync(readonly,0o444)
try{test(second,broken,false)}finally{fs.chmodSync(readonly,0o666)}
assert.equal(read(broken,manifest),first.list)
assert(!fs.existsSync(path.join(broken,'新增.txt')))
for(const [k,v] of Object.entries(old))assert.equal(read(broken,k),v)
const payload=fs.readFileSync(second.package)
payload[payload.length-1]^=1
fs.writeFileSync(second.package,payload)
const damaged=at('损坏')
test(second,damaged,false)
assert(!fs.existsSync(damaged))
payload[payload.length-1]^=1
fs.writeFileSync(second.package,payload)
const lite=sample('1.25.0',{...current,'resources\\engines\\lite.json':'{"lite":true}'})
assert(lite.setup.endsWith('帧序轻量版安装.exe'))
assert(lite.package.endsWith('帧序轻量版-1.25.0.bin'))
const lightPlace=at('轻量测试')
test(lite,lightPlace)
const fullPlace=at('完整版对照')
test(second,fullPlace)
test(lite,fullPlace,false)
test(second,lightPlace,false)
assert.equal(read(lightPlace,manifest),lite.list)
assert.equal(read(fullPlace,manifest),second.list)
console.log('通过新装、原版升级、备份、用户数据保留、重复运行、防覆盖、静默路径限制、故障回退和坏包拒绝。',tmp)
