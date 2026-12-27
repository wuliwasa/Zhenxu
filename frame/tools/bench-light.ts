/** Timing harness uses a known generated test pattern only. */
import {createHash} from 'node:crypto'
import {setup} from '../test/util'
import {active,makeClip,mainTrack,project} from '../core/model'
import {insertAdjustment} from '../core/layers'
import {freshEffect} from '../core/optics'
import {makeTemp,ff,discardTemp,children} from '../desktop/system'
import {probe} from '../desktop/media'
import {graph} from '../desktop/graph'
import path from 'node:path'
async function main(){
 setup()
 const dir=await makeTemp()
 try{
   for(const w of [640,1920,3840]){
     const h=w*9/16
     const len=w===3840?12:30
     const file=path.join(dir,'样片'+w+'.mkv')
     await ff(['-f','lavfi','-i','testsrc2=s='+w+'x'+h+':r=30','-frames:v',String(len),'-c:v','libx264','-crf','14','-threads','6','-preset','ultrafast',file])
     const p=project('镜头测试',w,h,30),s=active(p),t=mainTrack(s,'video')
     const a=await probe(file);p.media.push(a)
     const c=makeClip(a,0,30,{len})
     c.optics=[freshEffect('flare'),freshEffect('bloom')]
     t.clips.push(c)
     const l=insertAdjustment(s,0,len)
     l.optics=[freshEffect('beam'),freshEffect('bloom'),freshEffect('chroma')]
     for(const layers of [1,2]){
       if(layers===2&&w===3840&&!process.argv.includes('all'))continue
       l.hidden=layers<2
       for(const count of [1,len]){
         const at=performance.now(),cpu=process.cpuUsage()
         const args=await graph({seq:s,p,w,h,audio:false,video:true,subs:false,deep:true},0,count,dir,'bench')
         const {stdout}=await ff([...args,'-threads','4','-fps_mode','passthrough','-f','framemd5','pipe:1'],{cwd:dir,timeout:100000})
         const used=process.cpuUsage(cpu)
         const result=stdout.toString().trim().split('\n').filter(x=>!x.startsWith('#'))
         if(result.length!==count||children.size)throw Error('incomplete')
         const dt=performance.now()-at
         console.log(w,layers,count,dt.toFixed(0)+'ms',(count*1000/dt).toFixed(2)+'fps',((used.system+used.user)/1e3).toFixed(0)+'cpu_ms',createHash('sha256').update(result.join('\n')).digest('hex'))
       }
     }
   }
 }finally{await discardTemp(dir)}
}
main().catch(e=>{console.error(e);process.exitCode=1})
