'use strict'
const {run,join,offline}=require('./files.cjs')
const frame=join('frame')
const cmd=(file,...args)=>run(process.execPath,[file,...args],{cwd:frame})
try{
 run(process.execPath,['scripts/setup.cjs','--full',...(process.argv.includes('--cuda')?['--cuda']:[]),...(offline?['--offline']:[])])
 cmd('tools/build.cjs')
 cmd('tools/package.cjs','all')
 cmd('tools/cli-check.cjs',join('release','帧序'),'--verify')
 if(process.argv.includes('--installer'))cmd('tools/setup/build.cjs',join('release','帧序'),join('release','安装包'))
}catch(e){console.error(e.message);process.exitCode=1}
