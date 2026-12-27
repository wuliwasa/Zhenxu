// Rebuild only from the dedicated local regression exercise ui-logbook.cjs.
// No secrets, host paths, client configuration or source video in this payload.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),z=require('node:zlib')
const hash=buf=>require('node:crypto').createHash('sha256').update(buf).digest('hex')
const read=file=>fs.readFileSync(file),json=file=>JSON.parse(read(file).toString('utf8').replace(/^\uFEFF/,''))
const index=require('../assets/study.json')
const proof=json(path.resolve(process.argv[2])),project=json(proof.file),base=path.dirname(proof.file)
assert.equal(project.name,'拾光手记')
assert.equal(project.id,proof.project)
assert.equal(proof.frames,450)
assert.equal(project.sequences.length,3)
assert.equal(project.sequences.at(-1).name,'03 · 拾光手记')
assert.equal(project.media.length,16)
assert.equal(new Set(project.media.map(a=>a.packedSHA)).size,16)
for(const a of project.media){
  assert(/^素材[\\\/][^\\:\/]+$/.test(a.path))
  assert(index.files.some(t=>t.file.startsWith('素材/')&&t.size===a.size&&t.hash===a.packedSHA))
  assert.equal(hash(read(path.join(base,a.path))),a.packedSHA)
}
assert.equal(hash(read(path.join(base,'拾光手记.mp4'))),proof.sha)
const folder=path.join(base,'.帧序过程'),sources=fs.readdirSync(folder)
assert.equal(sources.length,1)
const dir=path.join(folder,sources[0]),records=[],photos=[]
for(const leaf of fs.readdirSync(dir).sort()){
  assert(/^[a-f0-9]{16}(?:-\d+\.zxjpg|\.zxrec)$/.test(leaf))
  const raw=read(path.join(dir,leaf)),id=leaf.slice(0,16)
  if(leaf.endsWith('.zxjpg')){
    const jpg=raw.subarray(64)
    assert.equal(hash(jpg),raw.toString('ascii',0,64))
    assert.equal(jpg.readUInt16BE(0),0xffd8)
    photos.push({id,i:+leaf.slice(17,-6),pic:jpg.toString('base64')})
  }else{
    const at=raw.indexOf(10)+1,h=JSON.parse(raw.toString('utf8',0,at)),buf=raw.subarray(at)
    assert.equal(h.format,'ZXE1')
    assert.equal(hash(buf),h.stamp)
    const rec=JSON.parse(z.gunzipSync(buf,{maxOutputLength:12*1024**2}).toString('utf8'))
    assert.equal(rec.schema,1)
    const c=rec.detail.card
    assert.deepEqual(c,h.card)
    assert.equal(c.id,id)
    assert.equal(c.source,'direct')
    assert.equal(c.project,project.id)
    assert.equal(c.count,rec.frames.length)
    assert.equal(rec.detail.requests.length,0)
    assert(['preview','done'].includes(c.state))
    records.push(rec)
  }
}
records.sort((a,b)=>a.detail.card.start-b.detail.card.start)
assert.equal(records.length,6)
assert.equal(new Set(records.map(r=>r.detail.card.session)).size,1)
assert.equal(records[2].detail.card.id,proof.pick)
assert.equal(records[2].detail.steps.length,5)
assert.equal(records[2].detail.card.state,'done')
assert.equal(photos.length,proof.steps)
assert.equal(records.flatMap(r=>r.frames).length,proof.steps)
for(const rec of records){
 const {id,count,title,state}=rec.detail.card
 for(let i=0;i<count;i++)assert(photos.some(t=>t.id===id&&t.i===i))
 console.log(state,count,'个节点',title,rec.detail.log.filter(e=>e.picture).length,'张取样')
}
const raw=Buffer.from(JSON.stringify({schema:1,source:index.sha256,pick:proof.pick,records,photos}))
assert(!/(?:[a-z]:[\\\/]|https?:\/\/|Bearer |api[_-]?key|BEGIN PRIVATE)/i.test(raw.toString('utf8')))
assert(raw.length<24*1024**2)
const gz=z.gzipSync(raw,{level:9})
const toc={sha256:hash(gz),bytes:gz.length,pick:proof.pick,records:records.length,steps:photos.length}
const out=path.join(__dirname,'../assets')
fs.writeFileSync(path.join(out,'study-reel.gz'),gz)
fs.writeFileSync(path.join(out,'reel.json'),JSON.stringify(toc)+'\n')
console.log(toc)
