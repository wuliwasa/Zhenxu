'use strict'
const {run,join}=require('./files.cjs')
const {prepare,scope}=require('./desktop.cjs')
const atFrame=(file,...args)=>run(process.execPath,[file,...args],{cwd:join('frame')})
try{
 const models=process.argv.includes('--models')
 if(models)run(process.execPath,['scripts/setup.cjs','--full'])
 prepare()
 atFrame('node_modules/typescript/bin/tsc','--noEmit')
 atFrame('tools/fixtures.cjs','--quick',...(models?['--speech']:[]))
 atFrame('tools/test.cjs','study','lesson','panels','gesture','gestures','marquee','recut-selection','delivery','editorial','series','agent-transfer')
 atFrame('tools/cli-check.cjs',scope)
 if(models)atFrame('tools/test.cjs','agent','recut')
 if(process.argv.includes('--ui')){
   // Never run these tests against a live build or personal project.
   delete process.env.ZX_PACKED
   delete process.env.ZX_PLAYWRIGHT
   atFrame('tools/ui-test.cjs','first-run')
   atFrame('tools/ui-test.cjs','recutdirect')
   atFrame('tools/ui-test.cjs','recut')
   atFrame('tools/ui-test.cjs','focus')
 }
}catch(e){console.error(e.message);process.exitCode=1}
