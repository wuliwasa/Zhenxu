import path from 'node:path'
import {soundSeek} from './audio-seek'
import {promises as f} from 'node:fs'
import {type Project,type Asset,assert,clamp,sizeLabel} from '../core/model'
import {type ChannelRequest,planChannels,channelTitle} from '../core/channels'
import {type Projects,checkAssets,fileKey} from './projects'
import {type Job} from './jobs'
import {inputArgs,probe} from './media'
import {discardTemp,makeTemp,uniquePath,exists,ff,progressArgs,log} from './system'

/** Each chosen track gets a seekable, sample-aligned FLAC beside the project.
 * The original clip and user's media are untouched until a single project commit. */
export async function extractChannels(repo:Projects,p:Project,x:ChannelRequest,j:Job){
 const {a,streams,first,samples,choices}=planChannels(p,x)
 const dir=path.dirname(repo.file),epoch=repo.epoch
 const check=async()=>{
   j.check()
   assert(repo.p?.id===p.id&&epoch===repo.epoch&&repo.p?.revision===p.revision,'剪辑已变化，音轨没有添加。请重新选择。')
   const copy={...a};await checkAssets([copy]);assert(!copy.offline&&!copy.changed,'原片已变化或离线，请重连')
 }
 await check()
 const fresh=await probe(a.path,j.signal)
 const files=choices.map(r=>{
   const track=fresh.streams?.[r.stream]
   assert(track&&r.channel<track.channels&&track.channels===streams[r.stream].channels&&(!r.assign51||track.layout===streams[r.stream].layout),'原片的音轨布局已变化，请重新导入')
   return {track,channels:r.channel<0?Math.min(2,track.channels):1}
 })
 const free=await f.statfs(dir).catch(()=>null)
 const space=files.reduce((n,x)=>n+x.channels*samples*3,0)
 if(free)assert(free.bavail*free.bsize>space+32*1024**2,'工程盘剩余空间不足，提取前请预留约 '+sizeLabel(space+32*1024**2))
 const title=path.parse(a.name).name.slice(0,38)+' · 拆分音轨'
 const tmp=await makeTemp(dir),out=await uniquePath(dir,title)
 const assets:Asset[]=[]
 let done=false,moved=false
 try{
   const seek=Math.max(0,Math.floor(first)-1),start=Math.round(48000*(first-seek)),stop=start+samples
   for(let i=0;i<files.length;i++){
      await check()
      const {track,channels}=files[i],r=choices[i]
      const label=r.name?.trim()||channelTitle(track,r.stream,r.channel)
      const leaf=String(i+1).padStart(2,'0')+' · '+label.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,60)+'.flac'
      const file=path.join(tmp,leaf)
      const position=soundSeek(fresh,seek,r.stream)
      const expr=[...position.initial,'aresample=48000:first_pts=0',...(r.channel>=0?['pan=mono|c0=c'+r.channel]:track.channels>2?['aformat=channel_layouts=stereo']:[]),'atrim=start_sample='+start+':end_sample='+stop,'asetpts=N/SR/TB','apad=whole_len='+samples,'atrim=end_sample='+samples]
      const update=(progress:number)=>j.update(.01+.95*(i+progress)/files.length,'提取 '+(i+1)+' / '+files.length+' · '+label)
      update(0)
      const args=[...position.args,...(position.initial.length?[]:['-t',String(stop/48000+1)]),...inputArgs(a.path),'-map','0:a:'+r.stream,'-vn','-sn','-dn','-map_metadata','-1','-af',expr.join(','),'-ar','48000','-ac',String(channels),'-c:a','flac','-sample_fmt','s32','-bits_per_raw_sample','24','-compression_level','4','-threads','2','-progress','pipe:1',file]
      await ff(args,{signal:j.signal,nice:true,line:progressArgs(update,samples/48000)})
      const asset=await probe(file,j.signal)
      assert(asset.audio&&asset.kind==='audio'&&asset.streams?.[0].channels===channels&&asset.rate===48000&&Math.abs(asset.duration*48000-samples)<1.5,'提取后的采样数不一致，请检查时间范围')
      asset.name=(a.name+' · '+label).slice(0,360)
      asset.stem={stream:r.stream,channel:r.channel,first,source:a.id}
      asset.path=path.join(out,leaf);asset.hash=fileKey(asset)
      assets.push(asset)
   }
   await check()
   assert(!await exists(out),'目标文件夹已存在，请再试一次')
   await f.rename(tmp,out);moved=true
   await check()
   const result=await repo.edit([{op:'channels',request:x,media:assets}],'提取 '+files.length+' 条音轨',p.revision,'本机',true,p.id,()=>!j.signal.aborted)
   done=true
   return {ids:result.ids,assets:assets.map(a=>a.id),message:x.bin?'已提取到素材库 · '+files.length+' 份':'已同步到 '+files.length+' 条独立音轨'}
 }finally{
   if(!moved)await discardTemp(tmp)
   if(moved&&!done){
     for(const a of assets)if(path.dirname(a.path)===out)await f.unlink(a.path).catch(log)
     await f.rmdir(out).catch(log)
   }
 }
}

let reviewAbort:AbortController|undefined
export function stopChannelSample(){reviewAbort?.abort();reviewAbort=undefined}
export async function channelSample(p:Project,x:{asset:string;stream:number;channel:number;time:number}){
 stopChannelSample()
 const a=p.media.find(a=>a.id===x.asset),stream=a?.streams?.[x.stream]
 assert(a&&stream&&!a.changed&&!a.offline&&Number.isInteger(x.stream)&&x.stream>=0&&Number.isInteger(x.channel)&&x.channel>=-1&&x.channel<stream.channels&&Number.isFinite(x.time)&&x.time>=0&&x.time<=a.duration,'选择的声道不可用')
 const ctl=reviewAbort=new AbortController()
 try{
   const expr=[...(x.channel>=0?['pan=mono|c0=c'+x.channel]:[]),'aresample=32000:first_pts=0']
   const {stdout}=await ff(['-ss',String(x.time),...inputArgs(a.path),'-map','0:a:'+x.stream,'-vn','-t','8','-af',expr.join(','),'-ar','32000','-ac','2','-f','f32le','pipe:1'],{signal:ctl.signal,max:3*1024**2})
   assert(stdout.length>=8,'选定时间处没有可试听的音频')
   return stdout.buffer.slice(stdout.byteOffset,stdout.byteOffset+stdout.byteLength)
 }finally{if(ctl===reviewAbort)reviewAbort=undefined}
}
