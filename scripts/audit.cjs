'use strict'
// Audit the actual Git index, including the binary exercise and its playback data.
// This is a preflight check, not a substitute for reviewing the staged changes.
const {execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const {gunzipSync}=require('node:zlib')
const assert=require('node:assert/strict')
const path=require('node:path')
const root=path.resolve(__dirname,'..')
const hash=data=>createHash('sha256').update(data).digest('hex')
const git=(args,input)=>execFileSync('git',args,{cwd:root,input,windowsHide:true,maxBuffer:160*1024**2})
const index=git(['ls-files','--stage','-z']).toString('utf8').split('\0').filter(Boolean).map(entry=>{
 const split=entry.indexOf('\t'),[mode,oid,stage]=entry.slice(0,split).split(' ')
 const name=entry.slice(split+1)
 assert(['100644','100755'].includes(mode)&&stage==='0','Unexpected Git entry: '+name)
 return {oid,name}
})
const paths=new Set(index.map(x=>x.name.toLowerCase()))
assert.equal(paths.size,index.length,'Check case-insensitive filename collisions')
const blobs=new Map()
const buffer=git(['cat-file','--batch'],index.map(x=>x.oid+'\n').join(''))
let off=0
for(const {oid,name} of index){
 const end=buffer.indexOf(10,off)
 const [id,type,count]=buffer.subarray(off,end).toString('ascii').split(' ')
 assert(id===oid&&type==='blob'&&Number.isSafeInteger(+count),'Invalid blob: '+name)
 off=end+1
 const data=buffer.subarray(off,off+Number(count))
 off+=Number(count)+1
 assert(data.length<50*1024*1024,'Large file: '+name)
 assert(!/(^|\/)(node_modules|dist|build|release|download|bench|deps|\.env(?:\..*)?|\.npmrc|\.netrc|\.git-credentials|\.codex|\.claude|__pycache__|工程|音乐库|数据|缓存|导出|\.帧序过程)(\/|$)/i.test(name),'Private or generated path: '+name)
 if(name!=='frame/assets/first-lesson.zip'&&name!=='frame/assets/study-reel.gz'){
   assert(!/\.(zip|gz|tar|rar|7z|part|whl|gguf|onnx(?:_data)?|safetensors|pt|pyd|node|exe|dll|msi|bin|pyc|db|sqlite\w*|pem|key|pfx|p12|log|bak|ini|zxproj|zxrec|zxjpg|mp[34]|m4[av]|wav|flac|aac|mkv|mov|avi|webm|ttf|otf)$/i.test(name),'Review excluded file: '+name)
   if(!/\.(?:jpg|png)$/i.test(name)){
     assert(!data.includes(0),'Unexpected binary: '+name)
     checkText(data.toString('utf8'),name)
   }
 }
 blobs.set(name,data)
}
function checkText(s,name){
 const signatures=[
   /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
   /(?:github_pat_[\w]{24,}|gh[pousr]_[\w]{28,}|sk-(?:proj-)?[\w-]{32,}|AKIA[A-Z0-9]{16})/,
   /https?:\/\/[^\s/:@]{1,90}:[^\s/@]{1,120}@/i,
   /\bBearer\s+[A-Za-z0-9._~+/-]{32,}/i,
   /\b[A-Z]:[\\/]+Users[\\/]+[^/\\\s]+/i,
   /(?:[\\/]xwechat_files[\\/]|wxid_[a-z0-9]{8,}|[\\/]CodexData[\\/])/i
 ]
 for(const rule of signatures)assert(!rule.test(s),'Review sensitive content in '+name)
}
const read=name=>{const data=blobs.get(name);assert(data,'Missing '+name);return data}
const json=name=>JSON.parse(read(name).toString('utf8'))
for(const file of ['README.md','NOTICE.md','CONTRIBUTING.md','一键启动.cmd','frame/desktop/app.ts','frame/tools/bridge.cs','frame/tools/setup/Setup.cs','frame/ui/editor.tsx','scripts/setup.cjs','scripts/lesson/build.cjs','scripts/lesson/layout.json'])read(file)
assert(/GNU GENERAL PUBLIC LICENSE[\s\r\n]+Version 3, 29 June 2007/.test(read('LICENSE').toString()))
for(const file of ['package.json','frame/package.json']){
 const pkg=json(file)
 assert.equal(pkg.license,'GPL-3.0-only')
 assert.equal(pkg.version,json('frame/package-lock.json').version)
}
for(const pkg of Object.values(json('frame/package-lock.json').packages)){
 if(pkg.resolved)assert(pkg.resolved.startsWith('https://registry.npmjs.org/')&&pkg.integrity,'Unverified npm dependency')
}
const r=json('scripts/runtime.lock.json')
for(const x of r.licenses)assert.equal(hash(read(x.source)),x.sha256,x.source)
for(const x of [...r.wheels,...r.models])assert(x.url.startsWith('https://')&&/^[a-f0-9]{64}$/.test(x.sha256),x.file)
for(const font of json('frame/assets/open-fonts/catalog.json')){
 assert.equal(hash(read('frame/assets/open-fonts/'+font.id+'-OFL.txt')),font.licenseSHA256,font.id)
 for(const f of font.files)assert(f.url.startsWith('https://')&&/^[a-f0-9]{64}$/.test(f.sha256),f.file)
}
const lesson=json('frame/assets/study.json'),zip=read('frame/assets/first-lesson.zip')
assert.equal(hash(zip),lesson.sha256)
assert.equal(zip.length,lesson.size)
assert.equal(lesson.files.length,19)
for(const f of lesson.files){
 assert(/^(素材\/[^\\/:]+[.](mp4|wav)|操作说明\.txt|素材校验\.json|拾光\.zxproj)$/.test(f.file),f.file)
 const data=zip.subarray(f.offset,f.offset+f.size)
 assert.equal(hash(data),f.hash,f.file)
 if(!f.file.startsWith('素材/')){
   const str=data.toString('utf8')
   checkText(str,f.file)
   assert(!/(?:[a-z]:[\\/]|https?:\/\/)/i.test(str),f.file)
   if(f.file.endsWith('.zxproj')){
     const doc=JSON.parse(str)
     assert.equal(doc.media.length,16)
     assert(doc.media.every(m=>/^素材[\\/][^\\/:]+$/.test(m.path)),f.file)
   }
 }
}
const reel=json('frame/assets/reel.json'),compressed=read('frame/assets/study-reel.gz')
assert.equal(hash(compressed),reel.sha256)
const story=gunzipSync(compressed,{maxOutputLength:24*1024*1024}).toString('utf8')
assert(!/(?:[a-z]:[\\/]|https?:\/\/|Bearer |api[_-]?key|BEGIN PRIVATE)/i.test(story),'Review embedded playback')
checkText(story,'playback data')
const playback=JSON.parse(story)
assert.equal(playback.source,lesson.sha256)
assert.equal(playback.records.length,reel.records)
assert.equal(playback.photos.length,reel.steps)
for(const name of ['README.md','README.en.md','NOTICE.md','CONTRIBUTING.md']){
 for(const match of read(name).toString().matchAll(/\]\(([^)]+)\)/g)){
   const f=match[1].split('#')[0]
   if(!f||f.startsWith('https://'))continue
   if(f.endsWith('/'))assert(index.some(x=>x.name.startsWith(f)),f)
   else read(f)
 }
}
console.log('Git index verified:',index.length,'files,',Math.ceil(buffer.length/1024**2),'MiB,',r.models.length,'model/config digests,',r.licenses.length,'upstream notices,',reel.records,'sessions,',reel.steps,'playback frames.')
