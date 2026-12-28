import assert from 'node:assert/strict'
import {active,project,makeClip,mainTrack,uid,type Asset,track} from '../core/model'
import {apply} from '../core/edit'
import {mixOf} from '../core/sound'
import {directReview,direction,isSong,pictureReview,musicReview} from '../core/direct-review'
import {scorePlan,rankSongs} from '../core/scoring'
import {sampleMoments} from '../core/shot-samples'
import {DirectTask} from '../desktop/direct-task'
import {agentBrief} from '../core/agent-transfer'
import {fullEdit} from '../core/access'
import {clientConfig} from '../core/connections'

for(const prompt of ['保留原声，剪一条好看的短片','不能只顺拼','不要简单拼接','不要只按顺序拼接','首先交代缘由再接动作','保留完整台词'])assert.equal(direction(prompt).cut,'refine',prompt)
for(const prompt of ['不用删减','把所有视频按顺序拼接','直接顺拼','原样拼起来','只合并'])assert.equal(direction(prompt).cut,'assemble',prompt)
for(const prompt of ['只校对字幕','只修改标题','只做调色','只导出','只调音量','局部重剪'])assert.equal(direction(prompt).music,'off',prompt)
for(const prompt of ['只保留原声','纯原声','不要配乐','不加 背景音乐','禁止任何配乐','不用 BGM','无音乐','原声不动','No music'])assert.equal(direction(prompt).music,'off',prompt)
for(const prompt of ['保留原声，配乐避让对白','不要漏配乐','别忘了加音乐','只加BGM','不要不加背景音乐','配乐不要太响','BGM不用太大声','不要音乐盖住人声','原声不动，另加配乐'])assert.equal(direction(prompt).music,'required',prompt)
assert.equal(direction('请配乐',false).music,'off')
assert.equal(direction('只加配乐').cut,'targeted')

const p=project('回归',640,360,30),s=active(p)
const asset=(name:string,kind:'audio'|'video',duration=5):Asset=>({
 id:uid(),hash:uid(),kind,duration,name,path:'D:\\fixture\\'+name,size:1,stamp:1,codec:'h264',w:640,h:360,fps:30,audio:true,acodec:'aac',rate:48000
})
const a=asset('对话.mp4','video'),b=asset('反应.mp4','video'),song=asset('BGM 片尾.wav','audio',9),voice=asset('旁白.aac','audio')
p.media.push(a,b,voice,song)
assert(!isSong(voice)&&isSong(song)&&!isSong({...song,reference:true})&&!isSong({...song,changed:true}))
assert(!isSong({...song,name:'旁白配音_音乐版.wav'}))
assert(isSong({...song,name:'04.wav',tag:'配乐 · 夏天'}))
const main=mainTrack(s,'video'),music=s.tracks.find(t=>mixOf(t).role==='music')!
main.clips.push(makeClip(a,0,30),makeClip(b,150,30))
const ids=new Set(p.media.map(a=>a.id))
const review=()=>directReview(p,direction('成片'),ids)
assert(review().assembly&&review().music.missing)
assert.equal(directReview(p,direction('按顺序拼接'),ids).assembly,false)
assert(!directReview(p,direction('不要音乐'),ids).music.missing)
assert(!directReview(p,direction('完整短片'),new Set([a.id,b.id,voice.id])).music.needed)
const copy=new DirectTask('精剪')
assert.throws(()=>copy.verify(p,ids,'跳过',true),/顺拼/)
main.clips.splice(0,1,makeClip(a,0,30,{len:75}),makeClip(a,75,30,{len:75,offset:2.5,scale:1.2}))
assert(review().assembly)
main.clips[1].offset=1.4
assert(review().replays.length===1)
main.clips.splice(0,2,makeClip(a,0,30,{speed:2,len:75}));main.clips[1].start=75
assert(review().assembly)
main.locked=true;assert(!review().assembly);main.locked=false
main.clips[0].speed=1
assert(!review().assembly)
mainTrack(s,'text').clips.push(makeClip(undefined,24,30,{len:56,caption:true,text:'这是一句对白'}))
const plan=scorePlan(p,song,{op:'score',offset:1,db:-17})
assert.equal(plan.summary.end,225)
assert.equal(plan.summary.ducked,1)
assert.equal(scorePlan(p,song,{op:'score',start:100,end:180,offset:8}).summary.remaining,50)
assert.throws(()=>scorePlan(p,song,{op:'score',start:10,end:240}))
assert.throws(()=>scorePlan(p,song,{op:'score',asset:song.id,musicId:'conflict'}))
assert.throws(()=>scorePlan(p,song,{op:'score',patch:{locked:true}} as any))
const result=apply(p,plan.ops,'测试','试听').p
const bed=active(result).tracks.find(t=>t.id===music.id)!,c=bed.clips[0]
assert.equal(c.keys.length,4)
assert.deepEqual(c.keys.map(k=>k.db),[-17,-23,-23,-17])
assert(c.fadeIn>0&&c.fadeOut>0&&c.asset===song.id)
assert(musicReview(result,active(result)).placed)
assert(!directReview(result,direction('加音乐'),ids).music.missing)
assert.equal(music.clips.length,0)
assert.throws(()=>scorePlan(result,song,{op:'score'}),/已有配乐/)
for(const key of ['muted','hidden'] as const){
 bed[key]=true;assert(!musicReview(result,active(result)).placed);bed[key]=false
 c[key]=true;assert(!musicReview(result,active(result)).placed);c[key]=false
}
c.len=1;assert(!musicReview(result,active(result)).placed)
music.locked=true
const alt=apply(p,scorePlan(p,song,{op:'score'}).ops,'测试','试听').p
assert.equal(active(alt).tracks.filter(t=>mixOf(t).role==='music').length,2)
const alternate=track('video','补充画面')
alternate.clips.push(makeClip(b,12,30,{len:60}))
s.tracks.unshift(alternate)
main.clips[0].speed=2
assert(!pictureReview(p,s).assembly)
s.tracks.shift()
assert(pictureReview(p,s).assembly)
const who=new DirectTask('不要音乐')
assert.throws(()=>who.verify(p,ids,'动作完整是因果关系的前提',true))
for(const v of [a,b])who.observe('contact',p.revision,{}, {preview:{},samples:[{asset:v.id}]})
who.observe('screen',p.revision,{},{preview:{}})
who.observe('audit',p.revision,{},{review:{}})
assert(who.verify(p,ids,'两个连续动作都不能掐断，镜头完整保留',true).length)
assert.throws(()=>who.verify({...p,revision:p.revision+1},ids,'动作完整是因果关系的前提',true))
const items=['清晨','紧张追逐','舒缓钢琴'].map(title=>({id:uid(),title,ext:'wav',group:'测试',star:false,added:1}))
assert.equal(rankSongs(items,'情绪紧张')[0].title,'紧张追逐')
assert.equal(rankSongs(items,'悬疑','钢琴').length,1)
const buf=new Uint8Array(18*32*18);buf.fill(25);buf.fill(200,9*32*18)
const frames=sampleMoments(buf,3,6,6,32*18)
assert.equal(frames.length,9);assert(frames.some(x=>x.seconds===4.5&&x.hint==='突变待查'))
assert.equal(frames[0].seconds,3);assert(frames.at(-1)!.seconds<6)
const text=agentBrief({client:'workbuddy',bridge:'zx-agent.exe',access:fullEdit(p),movie:true,prompt:'正式剪辑',record:true,speech:false,captions:true,library:true,project:p.id,sequence:p.active})
assert(text.includes('WorkBuddy')&&text.includes('zx_music')&&text.includes('score')&&text.includes('zx_contact')&&!text.includes('zx_transcribe'))
assert.equal(JSON.parse(clientConfig('workbuddy','zx-agent.exe')).mcpServers.zhenxu.args[0],'--mcp')
console.log('直剪复审通过 · 整段顺拼、变速拆段、相邻重播、分层与保留要求、曲库候选、静音、锁轨、避让、画面变化点及 WorkBuddy 任务')
