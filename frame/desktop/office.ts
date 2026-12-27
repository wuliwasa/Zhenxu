
import path from 'node:path'
import {cfg,run,localPath} from './system'
import {ext} from './projects'
export async function office(file:string){
 if(!['xlsx','docx'].includes(ext(file)))throw Error('请选择工作簿或文字文档')
 const python=path.join(cfg.speech,'python.exe'),script=path.join(cfg.speech,'office.py')
 const {stdout}=await run(python,['-I','-B','-X','utf8',script,localPath(file)],{timeout:16000,max:620000,nice:true})
 const body=stdout.toString('utf8').replace(/\r\n/g,'\n')
 if(!body.trim())throw Error('文档中没有可读取的段落或工作表')
 if(body.length>100000)throw Error('内容过长，请按集导入剧本')
 return body
}
