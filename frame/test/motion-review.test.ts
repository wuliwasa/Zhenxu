import assert from 'node:assert/strict'
import {active,makeClip,mainTrack,project,track,uid,type Asset,type Clip} from '../core/model'
import {analyzeMotion,motionReview} from '../core/motion-review'

const w=64,h=36,hz=6,area=w*h
type Draw=(x:number,y:number,i:number)=>number
function page(n:number,draw:Draw,from=0){
 const raw=new Uint8Array(area*n)
 for(let i=0;i<n;i++)for(let y=0;y<h;y++)for(let x=0;x<w;x++)raw[i*area+y*w+x]=draw(x,y,i)
 return analyzeMotion(raw,from,hz,w,h)
}
const band:Draw=(x,y,i)=>Math.abs(x+.5-(32+(i-7)*6))<2&&y>=3&&y<33?25:130+((x+y)%18)
const slide=page(15,band,30)
assert.deepEqual(slide.bars,[31.167],'只标记一次接近中心的竖条，以原片秒数记录')
assert.equal(slide.texture.length,15*144)
assert.deepEqual(page(22,(x,y)=>band(x,y,7)).bars,[],'持续存在的暗柱')
assert.deepEqual(page(22,(x,y,i)=>i<6?162:band(x,y,7)).bars,[],'入镜后一直存在')
assert.deepEqual(page(22,(x,y,i)=>i===8&&x>=20&&x<=44?12:145).bars,[],'宽暗区')
assert.deepEqual(page(22,(x,y,i)=>i===8&&x>52&&x<57?12:145).bars,[],'画面边缘')
assert.deepEqual(page(22,(x,y,i)=>i===8&&y>14&&y<24&&x>29&&x<34?12:145).bars,[],'短小物件')
assert.deepEqual(page(22,(x,y,i)=>i===8?5:183).bars,[],'闪黑')
assert.deepEqual(page(0,band).bars,[])
assert.throws(()=>analyzeMotion(new Uint8Array(),0,0,w,h))

const p=project('抽样检查',640,360,30),s=active(p),main=mainTrack(s,'video'),layer=track('video','覆盖画面')
s.tracks.unshift(layer)
const asset=():Asset=>({id:uid(),hash:uid(),name:'测试',path:'',stamp:0,duration:90,kind:'video',w:640,h:360,size:1,fps:30,codec:'h264',acodec:'',audio:false,rate:0})
const a=asset(),b=asset(),insert=asset()
p.media.push(a,b,insert)
const run=(pages:ReturnType<typeof page>[],other:ReturnType<typeof page>[]=[])=>motionReview(p,s,new Map([[a.id,pages],[b.id,other]])).flags
const clip=(item:Asset,start:number,patch:Partial<Clip>={})=>makeClip(item,start,s.fps,{len:90,...patch})
const c=clip(a,29,{offset:30.5,speed:2,len:30})
main.clips=[c]
const flags=run([slide])
assert.deepEqual(flags.map(v=>[v.code,v.frame,v.stop,v.blocking]),[['bar',39,42,false]])
assert(!flags[0].message.includes('脸'))
assert.equal(run([slide,slide]).length,1)
layer.clips=[clip(insert,25)]
assert.deepEqual(run([slide]),[],'被全屏补镜遮盖时忽略')
layer.clips[0].scale=.4
assert.equal(run([slide]).length,1,'小窗不能视为全遮盖')
layer.hidden=true
c.freeze=true
assert.deepEqual(run([slide]),[])
c.freeze=false
c.len=10
assert.deepEqual(run([slide]),[],'尾帧不在片段内')
c.len=30;c.offset=31.5
assert.deepEqual(run([slide]),[],'原片删去部分不再提示')
const fractional=page(12,(x,y,i)=>band(x,y,i+2))
c.offset=5/6
assert.equal(run([fractional])[0].frame,c.start,'原片起点精确包含第 5 个采样，毫秒显示会舍入')
c.offset=0;c.len=25;c.speed=1
assert.deepEqual(run([fractional]),[],'右端第 5 个采样不包含在选区内')

const move:Draw=(x,y,i)=>48+((x*3+y*5)%75)+(x>=6+2*i&&x<17+2*i&&y>=6&&y<26?106:0)
const first=page(18,move),second=page(18,(x,y,i)=>move(x,y,i)+6+((x+2*y+i)%3),7)
const repeats=(a:ReturnType<typeof page>[],b:ReturnType<typeof page>[])=>run(a,b).filter(f=>f.code==='motionRepeat')
main.clips=[clip(a,0),clip(b,90,{offset:7,speed:1.5,len:60})]
assert.deepEqual(repeats([first],[second]).map(v=>[v.frame,v.stop,v.blocking]),[[90,104,false]])
assert.equal(repeats([first],[page(5,move,7)]).length,1)
assert.equal(repeats([first],[page(4,move,7)]).length,0)
assert.equal(repeats([first],[page(18,(x,y,i)=>move(x,y,17-i),7)]).length,0,'逆向运动')
assert.equal(repeats([first],[page(18,(x,y,i)=>move(x,y,i===6?i:0),7)]).length,0,'一帧偶合')
assert.equal(repeats([first],[page(18,move,28)]).length,0,'页不在已采用原片区间')
assert.equal(repeats([first],[page(3,move,7),page(3,(x,y,i)=>move(x,y,i+3),8)]).length,0,'缺帧不能拼为连贯动作')
assert.equal(repeats([first],[page(3,(x,y,i)=>move(x,y,i+3),7.5),page(3,move,7)]).length,1,'跨页连续运动')
const still:Draw=(x,y)=>move(x,y,9)
for(const draw of [still,((x,y,i)=>Math.round(still(x,y,i)*(18-i)/18)) as Draw,((x,y,i)=>i<9?still(x,y,i):move(x,y,1)) as Draw]){
 assert.equal(repeats([page(18,draw)],[page(18,draw,7)]).length,0,'静物、渐黑和单一剪口')
}
layer.hidden=false;layer.clips=[clip(insert,90)]
assert.equal(repeats([first],[second]).length,0)
layer.hidden=true
main.clips=[clip(a,0),clip(insert,90,{len:30}),clip(b,120,{offset:7})]
assert.equal(repeats([first],[second]).length,1,'短补镜之后动作重播')
main.clips[2].start=270
assert.equal(repeats([first],[second]).length,0,'远隔两镜不作相邻重播判定')
main.clips=[clip(a,0),clip(a,90)]
assert.equal(repeats([first],[]).length,0,'同源由时间区间检查处理')
main.clips=Array.from({length:150},(_,i)=>clip(i%2?a:b,i*900,{len:900}))
const longStill=page(180,still)
assert.deepEqual(run([longStill],[longStill]),[],'多片段静态背景不产生运动或竖条提示')
console.log('运动复核 · 不同源连续动作、临时窄暗竖条、静态与渐变、跨页、变速、遮盖和边界通过')
