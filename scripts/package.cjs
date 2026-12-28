'use strict'
const {run,join,offline}=require('./files.cjs')
const frame=join('frame')
const cmd=(file,...args)=>run(process.execPath,[file,...args],{cwd:frame})
const lite=process.argv.includes('--lite'),out=join('release',lite?'帧序轻量版':'帧序')
try{
 run(process.execPath,['scripts/setup.cjs',lite?'--lite':'--full',...(!lite&&process.argv.includes('--cuda')?['--cuda']:[]),...(offline?['--offline']:[])])
 cmd('tools/build.cjs')
 cmd('tools/package.cjs','all',...(lite?['--lite']:[]))
 cmd('tools/cli-check.cjs',out,'--verify')
 if(process.argv.includes('--installer'))cmd('tools/setup/build.cjs',out,join('release',lite?'轻量安装包':'安装包'))
}catch(e){console.error(e.message);process.exitCode=1}
