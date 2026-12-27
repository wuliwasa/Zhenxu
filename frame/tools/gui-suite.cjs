
/** Run application tests sequentially. Each developer build gets disposable project and cache folders. */
const path=require('node:path'),fs=require('node:fs')
const {spawnSync}=require('node:child_process')
const root=path.resolve(__dirname,'..'),bench=path.resolve(root,'../bench')
const tag=process.argv[2]||'suite-'+Date.now(),items=process.argv.slice(3)
if(!/^[a-zA-Z0-9_-]+$/.test(tag))throw Error('Use a short ASCII log prefix')
const names=new Set(fs.readdirSync(__dirname).filter(x=>/^ui-[a-z]+\.cjs$/.test(x)&&x!=='ui-test.cjs').map(x=>x.slice(3,-4)))
names.add('home')
const chosen=items.length?items:['home','spatial','display','shortcuts','layout','playback 9 4k cached','playback 9 4k','speed','bulk','density',...[...names].filter(x=>!['home','spatial','display','shortcuts','layout','playback','speed','bulk','density'].includes(x)).sort()]
const failed=[],times=[],all=path.join(bench,tag+'-suite.log')
const log=t=>{console.log(t);fs.appendFileSync(all,t+'\n')}
fs.mkdirSync(bench,{recursive:true})
if(fs.existsSync(all))throw Error('Log exists, use a new prefix')
const t=Date.now()
for(const [i,mode] of chosen.entries()){
 const parts=mode.split(' ')
 if(!/^[a-zA-Z0-9 -]+$/.test(mode)||!names.has(parts[0]))throw Error('Unknown test '+mode)
 const out=path.join(bench,tag+'-'+parts.join('-')+'.txt')
 const start=Date.now()
 const r=spawnSync(process.execPath,[path.resolve(__dirname,'ui-test.cjs'),...parts],{cwd:root,windowsHide:true,encoding:'utf8',maxBuffer:4*1024*1024})
 const full=[r.stdout,r.stderr,r.error].filter(Boolean).join('\n')
 fs.writeFileSync(out,full)
 const ok=r.status===0&&full.includes('ok '+parts[0])&&!/^(?:ERROR |console error |.*GPU process exited)/m.test(full)
 const ms=Number(full.match(/ready ms (\d+)/)?.[1])
 if(ms>0)times.push(ms)
 if(!ok)failed.push(mode)
 log([i+1,chosen.length,ok?'PASS':'FAIL',mode,ms,((Date.now()-start)*.001).toFixed(2)+'s'].join(' '))
}
times.sort((a,b)=>a-b)
log(JSON.stringify({total:chosen.length,failed,elapsed:(Date.now()-t)/1000,starts:times.length,p50:times[Math.floor(times.length*.50)],p95:times[Math.floor(times.length*.95)]}))
if(failed.length)process.exitCode=1
