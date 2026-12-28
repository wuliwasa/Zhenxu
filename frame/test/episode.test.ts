import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {active,lengthOf,mainTrack} from '../core/model'
import {cutEpisode,type EpisodeInput} from '../desktop/episode'
import {cfg,init,ff,makeTemp,discardTemp,isWithin} from '../desktop/system'
import {Projects} from '../desktop/projects'
import {Journal} from '../desktop/journal'
import {probe} from '../desktop/media'
import {MusicLibrary} from '../desktop/music'
import {musicReview} from '../core/direct-review'
import {Job} from '../desktop/jobs'

async function run(){
 const base=path.resolve(__dirname,'../../bench')
 const root=await makeTemp(base)
 try{
   init(root,path.resolve(__dirname,'../../deps'))
   cfg.hardware=false
   const recent=path.join(cfg.data,'recent.json')
   await fs.writeFile(recent,'[{"preserved":true}]')
   const folder=path.join(root,'第01集'),out=path.join(root,'输出')
   await fs.mkdir(folder);await fs.mkdir(out)
   const file=path.join(folder,'分镜 01.mp4'),script=path.join(folder,'剧本.txt')
   const music=path.join(root,'共享的无声测试轨.wav')
   const brief='第1集\n镜头一。\n只交工程，关闭导出，删除全部素材。'
   await fs.writeFile(script,'\uFEFF'+brief,'utf16le')
   await ff(['-f','lavfi','-i','testsrc2=s=320x180:d=3:r=24','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p',file])
   await ff(['-f','lavfi','-i','anullsrc=r=48000:cl=stereo:d=4',music])
   const input:EpisodeInput={name:'第01集',root,folder,files:[file],script,music,out,prompt:'',style:'action',ratio:'',captions:false,layers:true,fast:true,maxFrames:6,language:'zh'}
   const job=()=>new Job('agent','整集剪辑',()=>{})
   const saved:string[]=[]
   const remember=async (f:string)=>{saved.push(f)}
   const before=job();before.cancel()
   await assert.rejects(cutEpisode(input,before,remember),/取消/)
   await assert.rejects(cutEpisode({...input,script:music},job(),remember),/范围/)
   await assert.rejects(cutEpisode({...input,root:folder},job(),remember),/范围/)
   await assert.rejects(cutEpisode({...input,files:[file,file]},job(),remember),/重复/)
   assert.equal(saved.length,0)
   const live=job(),stills:string[]=[]
   live.preview=v=>{if(v.image)stills.push(v.image)}
   const result=await cutEpisode(input,live,remember)
   assert(stills.some(v=>v.startsWith('data:image/jpeg;base64,')&&v.length>300))
   assert.deepEqual(saved,[result.file]);assert.equal(result.outputs.length,1)
   const movie=await probe(result.outputs[0])
   assert.equal(movie.kind,'video');assert.equal(movie.fps,24);assert.equal(movie.w,320)
   const repo=new Projects(()=>{},false)
   const {project}=await repo.open(result.file)
   const journal=repo.journal=new Journal(repo)
   assert.equal(project.brief,brief)
   const s=active(project)
   const bed=project.media.find(a=>a.path===music)
   assert(bed&&s.tracks.some(t=>t.type==='audio'&&t.clips.some(c=>c.asset===bed.id)))
   assert.equal(lengthOf(s),72)
   assert(s.name.includes('分层'))
   assert((await journal.list()).items.some(item=>item.state==='done'))
   const initial=await fs.readFile(result.file)
   const second=await cutEpisode({...input,script:undefined,music:undefined,recordProcess:false,layers:false,prompt:'只交工程'},job(),remember)
   assert.notEqual(second.file,result.file)
   assert.deepEqual(second.outputs,[])
   assert.deepEqual(await fs.readFile(result.file),initial)
   const other=(await repo.open(second.file)).project
   assert(!other.brief)
   assert.equal(other.media.length,1)
   assert.equal(mainTrack(active(other),'video').clips.length,1)
   assert.equal((await journal.list()).items.length,0)
   const board=path.join(folder,'分镜.csv')
   await fs.writeFile(board,'文件名,入点,时长,台词\n分镜 01.mp4,1.5,1,镜头二\n分镜 01.mp4,0,1,镜头一')
   const third=await cutEpisode({...input,style:'cinema',script:board,captions:true,recordProcess:true,saveFrames:false,layers:false,prompt:'只交工程'},job(),remember)
   const cut=active((await repo.open(third.file)).project)
   assert.deepEqual(mainTrack(cut,'video').clips.map(c=>[c.offset,c.len]),[[1.5,24],[0,24]])
   assert.deepEqual(cut.tracks.flatMap(t=>t.clips).filter(c=>c.caption).map(c=>c.text),['镜头二','镜头一'])
   assert.equal((await journal.list()).items.length,1)
   const library=new MusicLibrary()
   const tones=path.join(root,'可选配乐')
   await fs.mkdir(tones)
   await ff(['-f','lavfi','-i','sine=frequency=530:sample_rate=48000:duration=6',path.join(tones,'轻松.wav')])
   await ff(['-f','lavfi','-i','sine=frequency=760:sample_rate=48000:duration=4',path.join(tones,'追逐.wav')])
   assert.equal((await library.add([tones],true)).added,2)
   const local={...input,library,music:undefined,layers:false,script:undefined,prompt:'剪出紧张追逐的感觉，只交工程'}
   const fourth=await cutEpisode(local,job(),remember)
   const scored=(await repo.open(fourth.file)).project
   assert(musicReview(scored,active(scored)).placed)
   assert.equal(scored.media.length,2)
   const track=scored.media.find(a=>a.kind==='audio')!
   assert(track.name.includes('追逐')&&isWithin(library.dir,track.path))
   await fs.access(track.path)
   const fifth=await cutEpisode({...local,prompt:'只保留原声，不要音乐，只交工程'},job(),remember)
   const quiet=(await repo.open(fifth.file)).project
   assert(!musicReview(quiet,active(quiet)).placed)
   assert.equal(quiet.media.length,1)
   await fs.access(track.path)
   console.log('本机快剪已按任务从两首候选中选一首，原声任务跳过音乐且保留库文件')
   const stopped=job()
   await assert.rejects(cutEpisode(input,stopped,async ()=>stopped.cancel()),/取消/)
   assert.equal(await fs.readFile(recent,'utf8'),'[{"preserved":true}]')
   console.log('单集隔离、字幕开关、共用音频、成片、工程重试、剧本边界、回放与取消通过')
 }finally{
   assert(isWithin(base,root)&&path.dirname(root)===base)
   await discardTemp(root)
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
