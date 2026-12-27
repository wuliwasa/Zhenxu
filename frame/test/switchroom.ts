import path from 'node:path'
import {promises as fs} from 'node:fs'
import {setup,base} from './util'
import {ff} from '../desktop/system'
import {project,active} from '../core/model'
import {probe} from '../desktop/media'
import {buildAligned,startingTogether} from '../core/align'
export const roomFolder=path.join(base,'导播测试')
export async function room(){
 setup()
 const p=project('访谈机位',640,360,30)
 const wav=await fs.readFile(path.join(base,'recognition-test.wav'))
 const pcm=wav.subarray(wav.indexOf(Buffer.from('data'))+8)
 const out=Buffer.alloc(pcm.length*2)
 const cuts=[2.62,5.18,7.81]
 // Deliberate bleed from a shared studio recording, with independent gates.
 for(let i=0;i<pcm.length/2;i++){
    const t=i/16000,u=pcm.readInt16LE(i*2)
    const left=t<cuts[0]||t>=cuts[1]&&t<cuts[2]
    out.writeInt16LE(Math.round(u*(left?.82:.057)),4*i)
    out.writeInt16LE(Math.round(u*(left?.073:.9)),4*i+2)
 }
 await fs.mkdir(roomFolder,{recursive:true})
 const files=['机位一.mkv','机位二.mkv','全景.mkv','双人录音.wav'].map(name=>path.join(roomFolder,name))
 const raw=path.join(roomFolder,'话筒.pcm')
 await fs.writeFile(raw,out)
 await ff(['-f','s16le','-ar','16000','-ac','2','-i',raw,'-c:a','pcm_s16le',files[3]])
 for(let i=0;i<3;i++){
    const shade=['0xe65051','0x137ac1','0x29b567'][i]
    const channel=['pan=mono|c0=c0','pan=mono|c0=c1','pan=mono|c0=0.5*c0+0.5*c1'][i]
    await ff(['-f','lavfi','-i','color=c='+shade+':s=640x360:r=30:d=11,drawbox=x=10:y=14:w='+(i+1)*82+':h=25:color=white:t=fill','-i',files[3],'-map','0:v:0','-map','1:a:0','-af',channel,'-threads','3','-c:v','libx264','-preset','ultrafast','-g','15','-c:a','flac',files[i]])
 }
 const a=p.media=await Promise.all(files.map(x=>probe(x)))
 const input={source:'assets' as const,ids:a.map(x=>x.id)}
 const ref=a[3].id,result=startingTogether(p,input,ref)
 const s=buildAligned(p,result,{audio:ref,drift:false,common:true})
 p.active=s.id;p.sequences.push(s)
 return {p,s,a,cuts,files,input}
}
