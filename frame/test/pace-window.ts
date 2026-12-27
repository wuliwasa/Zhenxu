import {setup} from './util'
import {pacingSamples} from './pace-jig'
import {promises as fs} from 'node:fs'
import {join} from 'node:path'
export async function samples(bench:string){
 setup()
 const dir=join(bench,'参照片试验')
 await fs.mkdir(dir,{recursive:true})
 const {guide,sources}=await pacingSamples(dir)
 return [guide,...sources]
}
