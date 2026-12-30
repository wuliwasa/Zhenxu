import assert from 'node:assert/strict'
import {active,project,track,mainTrack,makeClip,newKey,uid,type Asset,type Word} from '../core/model'
import {mix0} from '../core/sound'
import {voiceReview} from '../core/voice-review'

const p=project('声音和字幕',1280,720,30),s=active(p)
const film:Asset={id:uid(),name:'原片私密名',kind:'video',audio:true,duration:40,hash:uid(),path:'private-source',size:123,stamp:1,codec:'h264',w:s.w,h:s.h,fps:30,acodec:'aac',rate:48000}
const song:Asset={...film,kind:'audio',id:uid(),hash:uid(),name:'音乐',path:'private-song'}
p.media.push(film,song)
const captions=mainTrack(s,'text'),second=track('text','复印'),video=mainTrack(s,'video'),sound=mainTrack(s,'audio'),bed=s.tracks.at(-1)!
s.tracks.unshift(second)
const clip=makeClip(film,0,s.fps,{len:600,offset:2})
video.clips=[clip]
const sub=(start:number,len:number,text:string)=>makeClip(undefined,start,s.fps,{len,text,caption:true})
const review=(words?:readonly Word[])=>voiceReview(p,s,words&&new Map([[film.id,words]])).flags
const codes=()=>review().map(x=>x.code)
assert.deepEqual(codes(),[])
const first=sub(10,60,'这是保密台词！'),copy=sub(30,60,'这是保密台词')
captions.clips=[first];second.clips=[copy]
const locked=structuredClone(p)
const flags=review()
assert.deepEqual(p,locked,'检查不应修改工程')
assert.deepEqual(flags.map(x=>[x.code,x.frame,x.stop,x.blocking]),[['captionDuplicate',30,70,true]])
assert(!JSON.stringify(flags).includes('保密台词'))
first.locked=true;second.locked=true
assert.deepEqual(codes(),[])
first.locked=false;second.locked=false
copy.hidden=true;assert.deepEqual(codes(),[])
copy.hidden=false;copy.y=.1;assert.deepEqual(codes(),[])
copy.y=.87;copy.text='不同一句话';assert.deepEqual(codes(),['captionOverlap'])
copy.start=70;assert.deepEqual(codes(),[])
second.clips=[]
captions.clips=[sub(1,12,'你是谁'),sub(13,13,'别过来')]
assert.deepEqual(codes(),['captionBurst'])
captions.clips=[sub(1,31,'这里创立于一九八四'),sub(32,26,'年元旦')]
assert.deepEqual(codes(),['captionBreak'])
captions.clips=[sub(1,31,'怎么了？'),sub(32,26,'别过来')]
assert.deepEqual(codes(),[])

const twin=makeClip(film,60,s.fps,{offset:4,type:'audio',audioOnly:true,len:240})
sound.clips=[twin]
assert.equal(review()[0].code,'voiceDuplicate')
assert(review()[0].blocking)
video.hidden=true;assert.equal(review()[0].code,'voiceDuplicate')
video.hidden=false;clip.muted=true;assert.deepEqual(codes(),[])
clip.muted=false;twin.offset+=.3;assert.deepEqual(codes(),[])
twin.offset=4;twin.speed=1.25;assert.deepEqual(codes(),[])
twin.speed=1;twin.db=-35;assert.deepEqual(codes(),[])
twin.db=0;twin.locked=true;video.locked=true;assert.deepEqual(codes(),[])
video.locked=false;assert.deepEqual(codes(),['voiceDuplicate'])
sound.clips=[]
captions.clips=[sub(30,45,'这是保密台词')]
clip.speed=2
// Timeline 1.0 to 2.5 seconds corresponds to source 4.0 to 7.0 seconds.
const words:Word[]=['地铁','穿过','长安'].map((t,i)=>({s:4+i,e:5+i,t,confidence:.96}))
assert(!review().length)
assert.equal(review(words)[0].code,'captionMismatch')
assert(!review(words)[0].blocking)
assert(!JSON.stringify(review(words)).includes('地铁'))
assert(!review(words.map(w=>({...w,confidence:.53}))).length)
assert(!review(words.map(w=>({...w,t:'translated'}))).length)
assert(!review(words.map(w=>({...w,s:w.s+4,e:w.e+4}))).length)
captions.clips[0].text='地铁穿过长安！'
assert(!review(words).length)
clip.speed=1
const music=makeClip(song,0,30,{len:600,db:0})
bed.clips=[music]
assert.deepEqual(codes(),['musicMasking'])
music.keys=[newKey(music,0),{...newKey(music,30),db:-18},{...newKey(music,80),db:-18},newKey(music,100)]
assert.deepEqual(codes(),[])
music.keys=[];bed.mix={...mix0,role:'music',duck:14}
assert.deepEqual(codes(),['musicMasking'],'未接人声轨时，配乐轨的避让并不生效')
video.mix={...mix0,role:'voice'}
assert.deepEqual(codes(),[])
video.mix=undefined;bed.mix=undefined
bed.automation={db:[{f:0,v:-24}]}
assert.deepEqual(codes(),[])
bed.automation=undefined;music.db=-18;music.len=16
assert.deepEqual(codes(),['musicTrace'])
music.len=600;music.db=-52
assert.deepEqual(codes(),['musicMuted'])
music.db=-20
assert.deepEqual(codes(),[])
music.muted=true
assert.deepEqual(codes(),[])
captions.clips=Array.from({length:5000},(_,i)=>sub(i*5,5,'测试'))
assert.equal(review().length,10,'同类警告有上限')
console.log('字幕与声音审片通过 · 重叠、锁定、句读、同秒转写与变速、内嵌声、配乐关键帧和短促占位')
