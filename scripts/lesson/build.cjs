'use strict'
// Reconstruct all publicly shipped practice footage from code plus an editable timeline.
// Run in a clean checkout with setup --generate-lesson. Does not read editor profiles.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {join,copy,mkdir}=require('../files.cjs')
const {width,height,picture}=require('./optics.cjs')
const p=require('./layout.json')
const ff=join('deps','media','ffmpeg-9.1-essentials_build','bin','ffmpeg.exe')
const dest=join('frame','assets'),temp=join('bench','lesson-build')
const hash=buf=>crypto.createHash('sha256').update(buf).digest('hex')
function sample(buf){
 const h=crypto.createHash('sha256').update(buf.length+'|')
 if(buf.length<=5*65536)h.update(buf)
 else for(let i=0;i<5;i++){const pos=Math.floor((buf.length-65536)*i/4);h.update(buf.subarray(pos,pos+65536))}
 return h.digest('hex')
}
async function video(a,k){
 const n=Math.round(a.duration*30),file=path.join(temp,a.name)
 const proc=spawn(ff,['-nostdin','-v','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',width+'x'+height,'-r','30','-i','pipe:0','-an',
  '-vf','scale=out_color_matrix=bt709,format=yuv420p','-c:v','libx264','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-preset','veryfast','-crf','19','-threads','3','-g','30','-movflags','+faststart',file],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const done=once(proc,'close')
 for(let i=0;i<n;i++){
   const canvas=picture(k,i,n)
   if(k===3&&i===54)fs.writeFileSync(path.join(dest,'study.jpg'),canvas.toBuffer('image/jpeg',86))
   if(!proc.stdin.write(canvas.data()))await once(proc.stdin,'drain')
 }
 proc.stdin.end()
 if((await done)[0]!==0)throw Error('FFmpeg failed '+a.name)
 return fs.readFileSync(file)
}
// Seeded, non-musical air and mechanical impulses. 48 kHz, stereo, 24-bit PCM.
function noise(a,k){
 const n=Math.round(48000*a.duration),b=Buffer.alloc(n*6+44)
 b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16)
 b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(48000,24);b.writeUInt32LE(288000,28)
 b.writeUInt16LE(6,32);b.writeUInt16LE(24,34);b.write('data',36);b.writeUInt32LE(n*6,40)
 let seed=5880731+k,air=0,lo=0
 for(let i=0;i<n;i++){
   seed=(Math.imul(seed,1664525)+1013904223)>>>0
   const f=i/n,t=i/48000,white=seed/2147483648-1
   air+=.084*(white-air);lo+=.025*(air-lo)
   const edge=Math.min(1,f*115,(1-f)*50)
   const snap=Math.exp(-t*32),pulse=Math.exp(-(t%.075)*160)
   const v=[.07*lo,.13*white*snap+.18*air*snap,.11*air*(.3+pulse),.08*air+.03*pulse*white,.12*air*Math.sin(f*Math.PI),.125*lo,.15*white*snap][k]
   b.writeIntLE(Math.round(v*edge*8388607),44+i*6,3)
   b.writeIntLE(Math.round(v*edge*7930000),47+i*6,3)
 }
 return b
}
// ZIP method 0. The editor verifies the whole file, individual offsets and each entry.
const parts=[],directory=[],index=[]
let pos=0
function add(file,value){
 const name=Buffer.from('拾光/'+file),buf=Buffer.isBuffer(value)?value:Buffer.from(value)
 const local=Buffer.alloc(30),central=Buffer.alloc(46)
 local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(2048,6);local.writeUInt16LE(23585,12)
 local.writeUInt32LE(zlib.crc32(buf),14);local.writeUInt32LE(buf.length,18);local.writeUInt32LE(buf.length,22);local.writeUInt16LE(name.length,26)
 central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);local.copy(central,6,4,30);central.writeUInt32LE(pos,42)
 parts.push(local,name,buf);directory.push(central,name)
 index.push({file,offset:pos+30+name.length,size:buf.length,hash:hash(buf)})
 pos+=30+name.length+buf.length
}
async function generate(){
 mkdir(temp)
 const items=[]
 for(const [k,m] of p.media.entries()){
   const b=m.kind==='video'?await video(m,k):noise(m,k-9)
   m.path='素材\\'+m.name;m.size=b.length;m.stamp=Date.UTC(2026,0,1)+k*1000;m.sample=sample(b)
   m.hash=hash([m.path.toLowerCase(),m.size,m.stamp].join('|')).slice(0,24)
   items.push({file:m.path,bytes:m.size,sha256:hash(b)})
   add('素材/'+m.name,b)
   console.log(k+1,m.name,b.length)
 }
 add('操作说明.txt','拾光 · 开源练习工程\n可以切换两条时间线，尝试局部重剪和独立导出。影像与环境音由 scripts/lesson 生成。\n')
 add('素材校验.json',JSON.stringify({files:items}))
 add('拾光.zxproj',JSON.stringify(p))
 const table=Buffer.concat(directory),end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(index.length,8);end.writeUInt16LE(index.length,10)
 end.writeUInt32LE(table.length,12);end.writeUInt32LE(pos,16)
 const zip=Buffer.concat([...parts,table,end])
 const target=path.join(dest,'first-lesson.zip')
 fs.writeFileSync(target,zip)
 fs.writeFileSync(path.join(dest,'study.json'),JSON.stringify({sha256:hash(zip),size:zip.length,files:index},null,1)+'\n')
 copy(target,join('deps','first-lesson.zip'))
 console.log('Verified scene source',hash(zip),zip.length)
}
generate().catch(e=>{console.error(e);process.exitCode=1})
