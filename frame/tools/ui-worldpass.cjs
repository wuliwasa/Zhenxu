
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process')
const tool=path.resolve('../deps/media/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe')
module.exports=async({w,init,invoke,screen,assert,args})=>{
 require('esbuild').buildSync({entryPoints:['core/world-kit.ts'],outfile:'build/test-3d.cjs',platform:'node',target:'node22',bundle:true})
 const {startWorld}=require('../build/test-3d.cjs')
 for(const i of args.length>1?args.slice(1).map(Number):[0,1,2,3,4,5,6,7,8,9]){
    const d=startWorld(960,540,24,9,i>6?0:i,i===0?'光 影 纪 行':i===7?'有光之处':i===8?'不灭的火焰':i===9?'片头已出框':undefined)
    if(i===7){d.samples=8;d.shutter=180;for(const key of d.camera){key.iris=100;key.focus=1200}}
    if(i===8){d.ground='shadow';d.floor=-145;d.camera.forEach(k=>k.pitch=16)}
    if(i===9){for(const key of d.nodes[0].keys)key.x=4500}
    const p=(await init()).snapshot.project
    const id=await invoke('world',{start:i*20,scene:d,project:p.id,revision:p.revision,models:[]})
    let t
    for(let k=0;k<950;k++){
       t=(await invoke('tasks')).find(j=>j.id===id)
       if(['done','error','cancelled'].includes(t?.state))break
       await w.waitForTimeout(100)
    }
    if(t.state!=='done')console.log(t)
    assert.equal(t.state,'done')
    const r=t.result.review,q=(await init()).snapshot.project.media.find(a=>a.id===t.result.asset)
    console.log('pass',i,q.name,r.ms,r.triangles,r.samples,'coverage',r.checks.map(t=>Math.round(t.coverage*1e4)).join(' '),'edges',r.checks.map(t=>t.edges).join(' '))
    assert(q.alpha&&q.world&&q.w===d.w&&q.h===d.h&&Math.abs(q.duration-9/24)<.001)
    assert.equal(r.samples,d.samples)
    assert.equal(r.checks.length,9)
    assert.equal(r.checks.some(t=>t.coverage>.001),i!==9)
    if(i===0||i===7)assert(q.world.world.nodes[0].text.paths.lines.length)
    cp.execFileSync(tool,['-loglevel','error','-y','-i',q.path,'-vf','select=eq(n\\,4)','-frames:v','1',path.join(screen,'worldpass'+i+'.png')],{windowsHide:true})
 }
}
