
import assert from 'node:assert/strict'
import {sample,base} from './util'
import {active,project,lengthOf,mainTrack} from '../core/model'
import {parseBoard,matchBoard,timeValue} from '../core/board'
import {readMatches,boardAssembly} from '../agent/board'
import {validate} from '../core/edit'
import {parseGoal} from '../agent/intents'
import {office} from '../desktop/office'
import path from 'node:path'
async function main(){
 const all=await sample(),p=project('分镜与剪辑',1280,720,30),s=active(p)
 p.media=all
 const goal=parseGoal({prompt:'按剧本顺序，保留字幕',mode:'story',ids:[]},s)
 p.brief='| 镜号 | 文件 | 源入点 | 出点 | 时长(秒) | 画面 | 运镜 | 台词 |\n|:---|---:|---|---|---|---|---|---|\n|01|01 访问.mp4|00:00:01:15|00:03.5|2|介绍|推近|天色冷了。|\n|03||| |1.2s|对照|固定|夜。|\n|02|02_竖屏|45帧|4.5||走近||—|'
 let matched=readMatches(p,all,goal)
 console.log('分镜',matched.map(x=>[x.row.number,x.asset?.name,x.frames,x.offset,x.problem]))
 assert.equal(matched.length,3);assert.equal(matched[1].asset!.id,all[2].id)
 const seq=boardAssembly(p,matched,all,new Map(),goal,[])
 assert.equal(lengthOf(seq),186)
 assert(mainTrack(seq,'video').clips[0].keys.length>1)
 assert.equal(mainTrack(seq,'text').clips.length,2)
 assert.equal(seq.marks[2].source?.t,1.5)
 validate({...p,sequences:[seq],active:seq.id})
 const alt={...all[2],id:'BB',name:'镜头03_05.png'}
 const two={...all[2],id:'CC',name:'镜头03_备用.png'}
 assert.equal(matchBoard(parseBoard(p.brief),[...all,alt,two])[1].problem,'同名或同镜号')
 p.brief='镜头编号,文件名,时长,字幕\n02,02_竖屏.mp4,12,"对白，换行\n两句"\n88,外部文件.mov,1.1,"A, B"'
 assert.throws(()=>readMatches(p,all,goal),/2 项需核对/)
 p.board=[{index:0,seconds:2.2},{index:1,asset:all[0].id}]
 matched=readMatches(p,all,goal);assert.equal(matched[0].caption,'对白，换行\n两句');assert.equal(matched[1].caption,'A, B')
 assert.equal(timeValue('00:00:00:15',30),.5)
 for(const name of ['台本.xlsx','台本.docx']){
   const result=await office(path.join(base,'板表验收',name))
   const board=parseBoard(result)
   assert.equal(board[0].caption,'啊，天亮了');assert.equal(+board[0].length,3)
   console.log(name,board[0])
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
