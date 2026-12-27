const fs=require('node:fs'),path=require('node:path'),sharp=require('sharp'),es=require('esbuild')
module.exports=async({w,assert,size,init,bench,invoke,screen,importFixtures,shot})=>{
 const pack=path.resolve('build/lights.check.cjs')
 es.buildSync({entryPoints:['core/optics.ts'],bundle:true,platform:'node',outfile:pack})
 const {bank,optical,freshEffect}=require(pack)
 const W=640,H=360
 const pixels=Buffer.alloc(W*H*3)
 for(let j=0;j<H;j++)for(let i=0;i<W;i++){
    const d=Math.hypot(i-200,j-98),q=3*(j*W+i)
    const tex=13*Math.sin(i*.17)*Math.cos(j*.14),bar=(i>>5)%2===0?1:0,m=10*Math.sin(i*.025)+28*Math.cos(i*.043)
    const values=d<56?[255,250,215]:j<150+m?[25+j*1.1+tex,60+j*.75,140+j*.3]:j<200+12*Math.sin(i*.09)?[58,83,113]:j<265+m*1.5?[36+bar*33,65+bar*52,72+bar*55]:[50+tex,30+i*.1+tex,43+tex]
    if(j>165&&j<260&&Math.hypot((i%71)-33,j-212)<5)values.splice(0,3,252,227,149)
    pixels.set(values,q)
 }
 const png=path.join(bench,'色阶与镜头.png')
 await sharp(pixels,{raw:{width:W,height:H,channels:3}}).png().toFile(png)
 await size(1550,966)
 await importFixtures([png],true)
 await w.waitForTimeout(600)
 const p=async()=>(await init()).snapshot.project
 const initial=await p(),s=initial.sequences[0],id=s.tracks[2].clips[0].id
 const edit=async ops=>invoke('edit',{id:initial.id,revision:(await p()).revision,ops,label:'镜头检查'})
 await edit([{op:'sequence',patch:{w:W,h:H}}])
 await w.waitForTimeout(360)
 const rows=[],live=[]
 const stacks=[[],...bank.map(kind=>[freshEffect(kind)]),['wave','leak','chroma','bloom','flare'].map(k=>freshEffect(k)),[{...freshEffect('flare'),local:-1},{...freshEffect('swirl'),local:2}]]
 for(const effects of stacks){
   const name=effects.map(x=>x.kind).join(',')||'original'
   await edit([{op:'set',id,patch:{optics:effects}}])
   await w.waitForTimeout(80)
   const active=await p()
   const result=await w.evaluate(async x=>{
     const src=await window.zx.call('render-still',x)
     const img=new Image();img.src=src;await img.decode()
     const current=document.querySelector('.output-canvas')
     const canvas=document.createElement('canvas')
     const W=canvas.width=current.width,H=canvas.height=current.height
     const ctx=canvas.getContext('2d',{willReadFrequently:true})
     ctx.drawImage(img,0,0,W,H)
     const a=ctx.getImageData(0,0,W,H).data
     ctx.drawImage(current,0,0,W,H)
     const b=ctx.getImageData(0,0,W,H).data
     let mean=0,huge=0,max=0,black=0
     for(let i=0;i<a.length;i++){
       if(i%4===3)continue
       const d=Math.abs(a[i]-b[i])
       if(d>30)huge++
       mean+=d
       max=Math.max(max,d)
       if(b[i]===0)black++
     }
     return {W,H,mean:+(mean/W/H/3).toFixed(3),huge:+(100*huge/W/H/3).toFixed(3),max,black:+(100*black/W/H/3).toFixed(3),still:src.split(',')[1],preview:canvas.toDataURL().split(',')[1]}
   },{revision:active.revision,sequence:active.active,at:0})
   const {still,preview,...stats}=result
   console.log(name,JSON.stringify(stats))
   rows.push({name,...stats})
   const left=rows.length%4===1?0:(rows.length-1)%4*320,top=Math.floor((rows.length-1)/4)*90
   for(const [j,input] of [preview,still].entries())live.push({input:await sharp(Buffer.from(input,'base64')).resize(160,90).png().toBuffer(),left:left+j*160,top})
 }
 await sharp({create:{width:1280,height:Math.ceil(rows.length/4)*90,channels:3,background:'#101618'}}).composite(live).png().toFile(path.join(screen,'optic-check.png'))
 const worst=rows.sort((a,b)=>b.mean-a.mean)[0]
 console.log('最大通道平均差',worst)
 assert(rows.every(x=>x.W===W&&x.H===H&&x.mean<1.5&&x.huge<.08))
}
