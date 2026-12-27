import {strict as assert} from 'node:assert'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {project,active,makeClip,uid,type Asset} from '../core/model'
import {planMusic,type MusicAction} from '../core/music'
import {mixOf} from '../core/sound'
import {apply} from '../core/edit'
import {MusicLibrary} from '../desktop/music'
import {cfg,init,run} from '../desktop/system'
import {Projects} from '../desktop/projects'
import {base,fixtures} from './util'

async function zipTest(temp:string,source:string,lib:MusicLibrary){
 const z=path.join(temp,'常用配乐_二.zip')
 await run(path.join(cfg.speech,'python.exe'),['-I','-B','-X','utf8','-c',String.raw`
import os,sys,zipfile,stat
song=open(sys.argv[1],'rb').read()
z=sys.argv[2]
def archive(key): return zipfile.ZipFile(os.path.join(os.path.dirname(z),key+'.zip'),'w')
class Legacy(zipfile.ZipInfo):
    def _encodeFilenameFlags(self): return self.filename.encode('gbk'),self.flag_bits
with zipfile.ZipFile(z,'w',zipfile.ZIP_DEFLATED) as out:
    out.writestr('音效/冲击声.wav',song+b'1')
    out.writestr('另一个目录/冲击声.wav',song+b'2')
    out.writestr('重复.wav',song+b'2')
    out.writestr('已有音频.wav',song)
    out.writestr(Legacy('旧编码/怀旧曲.wav'),song+b'3')
    out.writestr('不导入.exe',b'x')
    out.writestr('封面.jpg',b'x')
    out.writestr('损坏.mp3',b'x')
with archive('越界') as out: out.writestr('../bad.wav',song)
with archive('链接') as out:
    link=zipfile.ZipInfo('link.wav')
    link.create_system=3
    link.external_attr=(stat.S_IFLNK | 0o777)<<16
    out.writestr(link,b'other.wav')
with archive('空包') as out: out.writestr('cover.jpg',b'x')
with archive('过多') as out:
    for i in range(2001): out.writestr(str(i)+'.wav',b'x')
`,source,z])
 const before=await f.readdir(cfg.tmp)
 const first=await lib.zip(z)
 assert.equal(first.added,3);assert.equal(first.duplicate,2);assert.equal(first.skipped,1)
 const group=path.join(lib.dir,'常用配乐_二')
 assert.deepEqual((await f.readdir(group)).sort(),['冲击声.wav','冲击声 (2).wav','怀旧曲.wav'].sort())
 const second=await lib.zip(z)
 assert.equal(second.added,0);assert.equal(second.duplicate,5);assert.equal(second.skipped,1)
 for(const name of ['越界','链接','空包','过多'])await assert.rejects(lib.zip(path.join(temp,name+'.zip')),/ZIP/)
 assert.deepEqual(await f.readdir(cfg.tmp),before)
 assert.equal((await lib.refresh()).songs.length,4)
 console.log('ZIP 配乐入库通过：中文、旧编码、同名、去重、无效音频、链接与路径限制、数量上限、清理临时目录')
}

async function test(){
 await f.mkdir(base,{recursive:true})
 const temp=await f.mkdtemp(path.join(base,'music-test-'))
 init(temp,path.resolve(__dirname,'../../deps'))
 const lib=new MusicLibrary()
 const dir=path.join(temp,'用户的声音')
 await f.mkdir(dir)
 const input=path.join(dir,"从前's 样片.wav")
 await f.copyFile(path.join(fixtures,'04 声音.wav'),input)
 await f.copyFile(input,path.join(dir,'同一音频.wav'))
 await f.writeFile(path.join(dir,'打不开.mp3'),'not music')
 const list=await lib.add([dir],true)
 assert.equal(list.added,1);assert.equal(list.duplicate,1);assert.equal(list.skipped,1)
 const song=list.songs[0]
 assert.equal(song.group,path.basename(dir));assert(song.seconds!>2)
 const track=await lib.preview(song.id,false)
 assert.notEqual(track,input)
 assert.equal((await f.stat(track)).size,(await f.stat(input)).size)
 assert.equal((await lib.add([input],false)).duplicate,1)
 assert.equal((await lib.refresh()).songs.length,1)
 assert.equal((await lib.duration(song.id)),song.seconds)
 await assert.rejects(lib.duration('../路径攻击'))
 await lib.star(song.id,true)
 const fresh=new MusicLibrary()
 assert((await fresh.refresh()).songs[0].star)
 const repo=new Projects(()=>{})
 await repo.create({name:'空工程配乐验收',w:1920,h:1080,fps:30})
 const blank=repo.require()
 const first:MusicAction={id:song.id,project:blank.id,sequence:blank.active,revision:blank.revision,start:0,offset:0,whole:false,material:false}
 const placed=await fresh.place(repo,first)
 assert.equal(repo.require().media.length,1)
 assert.equal(active(repo.require()).tracks.at(-1)?.clips[0].id,placed.clip)
 await repo.restore('undo')
 assert.equal(repo.require().media.length,0)
 await fresh.place(repo,{...first,revision:repo.require().revision,material:true})
 assert.equal(repo.require().media.length,1)
 assert.equal(active(repo.require()).tracks.at(-1)?.clips.length,0)
 await repo.close()
 const p=project('录音验收'),s=active(p)
 const req:MusicAction={id:song.id,project:p.id,sequence:s.id,revision:p.revision,start:4,offset:.2,whole:false,material:false}
 const a:Asset={kind:'audio',path:track,name:'音乐.wav',duration:10,w:0,h:0,fps:0,audio:true,acodec:'pcm_s16le',codec:'',id:uid(),size:123,hash:'a'.repeat(24),rate:48000,stamp:20}
 const still:Asset={...a,kind:'image',id:uid(),w:200,h:200,path:path.join(dir,'封面.jpg'),hash:'c'.repeat(24),audio:false}
 p.media.push(still);s.tracks[2].clips.push(makeClip(still,0,s.fps,{len:60}))
 assert.equal(planMusic(p,a,{...req,whole:true}).len,294)
 s.out=40;assert.equal(planMusic(p,a,req).len,36);delete s.out
 const plan=planMusic(p,a,req)
 assert.equal(plan.len,56)
 const next=apply(p,plan.ops,'本机','添加配乐',true,true).p
 assert.equal(p.media.length,1);assert.equal(next.media.length,2)
 const music=active(next).tracks.at(-1)!
 const clip=music.clips[0]
 assert.equal(clip.offset,.2);assert.equal(clip.db,-16);assert.equal(clip.fadeIn,12);assert.equal(clip.fadeOut,18)
 const updated={...req,revision:next.revision}
 assert.throws(()=>planMusic(next,a,req))
 assert.equal(planMusic(next,a,{...updated,material:true}).ops.length,0)
 const repeated=planMusic(next,a,updated)
 const layered=apply(next,repeated.ops,'本机','叠加配乐',true,true).p
 assert.equal(active(layered).tracks.length,s.tracks.length+1)
 assert.equal(mixOf(active(layered).tracks.at(-1)!).role,'music')
 assert.equal(layered.media.length,2)
 assert.equal(planMusic(next,a,{...updated,start:60}).created,false)
 music.locked=true;assert.equal(planMusic(next,a,{...updated,start:60}).created,true)
 assert.throws(()=>planMusic(next,a,{...updated,offset:10}))
 await zipTest(temp,input,lib)
 await f.appendFile(track,'modified')
 await assert.rejects(lib.duration(song.id))
 console.log('音乐库追加、去重、收藏、试听授权、时长、画面边界、淡入淡出、叠轨、版本冲突通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
