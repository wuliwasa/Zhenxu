import {ff} from '../desktop/system'
import {fixtures} from './util'
import path from 'node:path'
export async function pacingSamples(dir:string){
 const video=(name:string)=>path.join(dir,name+'.mkv')
 const guide=video('参照 看节奏')
 const rock=(col:string,d:string,pattern:string)=>`color=c=${col}:s=1000x450:r=30:d=${d},drawgrid=w=69:h=59:t=9:c=black@.7,drawbox=470:150:123:89:white:fill,drawbox=205:115:85:202:yellow:fill,crop=640:360:${pattern}:45,format=yuv420p`
 const curves=[rock('0xd42524','0.8','140+3*n'),rock('0x2877b2','1.4','190'),rock('0x40be6b','1','200-4*n')]
 const sound=path.join(fixtures,'04 声音.wav')
 await ff([...curves.flatMap(x=>['-f','lavfi','-i',x]),'-i',sound,'-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[guide]','-map','[guide]','-map','3:a','-t','3.2','-c:v','ffv1','-c:a','pcm_s16le',guide])
 const sources=[video('风景'),video('城市'),video('建筑')]
 for(const [i,src] of [rock('0x4f9a4f','2','60+4*n'),rock('0x2154ac','2','160'),rock('0xbf4422','2','269-4*n')].entries()){
   await ff(['-f','lavfi','-i',src,'-an','-c:v','ffv1',sources[i]])
 }
 return {guide,sources}
}
