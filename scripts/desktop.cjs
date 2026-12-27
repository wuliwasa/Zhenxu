'use strict'
// Run the source tree in its own working directory. Never write into an installation.
const {join,run,mkdir,copy,offline}=require('./files.cjs')
const fs=require('node:fs'),path=require('node:path')
const scope=join('bench','开发工作区')
function prepare(){
 const frame=join('frame'),electron=join('deps','electron')
 run(process.execPath,['scripts/setup.cjs',...(offline?['--offline']:[])])
 run(process.execPath,['tools/build.cjs'],{cwd:frame})
 mkdir(path.join(scope,'resources'))
 // The MCP launcher runs a separate Electron process with ELECTRON_RUN_AS_NODE.
 // Its working directory must agree with the desktop's project and permission store.
 for(const [source,target] of [['zx-agent.exe','zx-agent.exe'],['bridge.cjs','resources/bridge.cjs']]){
   copy(join('frame','build',source),path.join(scope,target))
 }
 copy(path.join(electron,'electron.exe'),path.join(scope,'帧序.exe'))
 for(const file of fs.readdirSync(electron)){
   if(/\.(dll|dat|bin)$/i.test(file))copy(path.join(electron,file),path.join(scope,file))
 }
 return scope
}
function launch(){
 prepare()
 if(process.argv.includes('--prepare'))return
 const env={...process.env,ZX_WORKSPACE:scope}
 for(const k of ['ELECTRON_RUN_AS_NODE','ZX_DESKTOP_TEST','ZX_PACKED'])delete env[k]
 run(join('deps','electron','electron.exe'),[join('frame','build')],{env,windowsHide:false})
}
module.exports={prepare,scope}
if(require.main===module){
 try{launch()}catch(e){console.error(e.message);process.exitCode=1}
}
