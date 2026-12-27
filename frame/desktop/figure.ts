import {promises as f} from 'node:fs'
import path from 'node:path'
import {type Project,assert,active,uid} from '../core/model'
import {type Figure,shapes,validFigure,visibleFigure} from '../core/figure'
import {processTask} from './tracking'
import {probe} from './media'
import {Projects} from './projects'
type Request={id?:string;figure:Figure;size:number;scale:number;start:number;len:number}
export async function commitFigure(repo:Projects,p:Project,x:Request){
 const d=x.figure,s=active(p),epoch=repo.epoch
 assert(validFigure(d)&&visibleFigure(d),'请为图形设置填充或描边')
 assert([1024,2048,4096].includes(x.size),'请从列表选择图形精度')
 const bytes=await processTask<Uint8Array>({mode:'figure',size:x.size,figure:d})
 const dir=path.join(path.dirname(repo.file),'图形素材')
 assert(repo.epoch===epoch&&repo.p===p&&s.id===p.active,'工程已变更，请重新打开图形面板')
 await f.mkdir(dir,{recursive:true})
 const name=shapes[d.kind]+' '+uid().slice(0,6),file=path.join(dir,name+'.png')
 await f.writeFile(file,bytes,{flag:'wx'})
 try{
   const asset=await probe(file)
   asset.figure=d;asset.name=name;asset.tag='图形'
   return await repo.edit([{op:'figure',id:x.id,asset,start:x.start,len:x.len,scale:x.scale}],x.id?'修改图形':'添加图形',p.revision,'本机',true,p.id,()=>repo.epoch===epoch)
 }catch(e){
   await f.unlink(file).catch(()=>{});throw e
 }
}
