
import path from 'node:path'
import {promises as f} from 'node:fs'
import {cfg,init,ff} from '../desktop/system'
import {probe,listFiles} from '../desktop/media'
import {project,makeClip,active,Asset,mainTrack,Project,uid} from '../core/model'
export const base=path.resolve(__dirname,'../../bench')
export const root=path.join(base,'内核测试')
export const fixtures=path.join(base,'素材测试')
export function setup(){init(root,path.resolve(__dirname,'../../deps'))}
export async function sample(){
  setup()
  const files=await listFiles([fixtures])
  return await Promise.all(files.map(a=>probe(a)))
}
export async function timeline(){
  const a=await sample()
  const p=project('剪辑验收',640,360,30);p.media=a
  const s=active(p),t=mainTrack(s,'video'),tx=mainTrack(s,'text')
  const add=(i:number,start:number,len:number,offset=0)=>{const c=makeClip(a[i],start,s.fps,{len,offset});t.clips.push(c);return c}
  add(0,0,75,.4);add(1,75,60);add(2,135,25)
  tx.clips.push(makeClip(undefined,18,30,{len:90,text:'帧序   本地剪辑 123',caption:true}))
  return p
}
export async function movingFixture(){
 const file=path.join(base,'跟踪测试.mp4')
 await ff(['-f','lavfi','-i','color=c=0x12232e:s=640x360:d=4:r=30','-f','lavfi','-i','color=c=0xeb6735:s=84x64:d=4:r=30,drawbox=x=19:y=8:w=20:h=46:color=white:t=fill,drawbox=x=23:y=24:w=56:h=12:color=black:t=fill','-filter_complex',"[0][1]overlay=x='64+(n-1)*3':y='60+(n-1)*1':format=auto,format=yuv420p",'-c:v','libx264','-preset','veryfast','-threads','4',file])

 return file
}
