// Fault, scroll and density tests. Only disposable projects from ui-test.cjs.
module.exports=async({w,assert,invoke,click,btn,init,size,shot})=>{
 const errors=[];w.on('pageerror',e=>errors.push(e.message))
 const snap=async()=>(await init()).snapshot.project
 const seq=p=>p.sequences.find(s=>s.id===p.active)
 const wait=(n=100)=>w.waitForTimeout(n)
 async function edit(ops){
   const p=await snap()
   await invoke('edit',{id:p.id,revision:p.revision,label:'框选测试',ops})
   await wait(165)
   return seq(await snap())
 }
 const scroll=w.locator('.timeline-scroll'),badge=w.locator('.marquee-count')
 const tc=()=>w.locator('.monitor button.tc').first().textContent()
 const at=async l=>{const b=await l.boundingBox();assert(b);return {...b,right:b.x+b.width,bottom:b.y+b.height,cx:b.x+b.width/2,cy:b.y+b.height/2}}
 const view=()=>scroll.evaluate(v=>{const b=v.getBoundingClientRect();return {r:b.left+v.clientWidth,b:b.top+v.clientHeight,x:v.scrollLeft,y:v.scrollTop,w:v.scrollWidth,h:v.scrollHeight}})
 const chosen=()=>w.locator('.lane .clip.chosen').evaluateAll(list=>list.map(c=>c.dataset.clip).sort())
 const node=c=>w.locator('[data-clip="'+c.id+'"]')
 const begin=async(x,y)=>{await w.mouse.move(x,y);await w.mouse.down()}
 const finish=async()=>{await w.mouse.up();await wait()}
 const move=async(x,y)=>{await w.mouse.move(x,y,{steps:6});await wait()}
 const drag=async(a,b)=>{await begin(...a);await move(...b);await finish()}
 const beginBox=async(x,y)=>{await w.keyboard.down('Shift');await begin(x,y)}
 const endBox=async()=>{await finish();await w.keyboard.up('Shift')}
 const marquee=async(a,b)=>{await beginBox(...a);await move(...b);await endBox()}
 await size(1620,1000)
 const t=seq(await snap()).tracks[0]
 const letters=(track,start,len,text='字卡')=>({op:'text',track,start,len,text})
 const start=await edit([letters(t.id,0,150),letters(t.id,170,70),letters(t.id,260,75)])
 const [one,two,three]=start.tracks[0].clips
 const a=await at(node(one)),c=await at(node(three)),blank=(await view()).b-12
 const firstTime=await tc()
 const under=await w.evaluate(([x,y])=>document.elementFromPoint(x,y).className,[a.x+14,blank])
 assert.match(under,/lane-grid|timeline-scroll/)
 await marquee([a.x+14,blank],[c.cx,c.cy])
 assert.deepEqual(await chosen(),[one.id,two.id,three.id].sort())
 assert.equal(await tc(),firstTime)
 await w.keyboard.press('Control+c');await wait()
 await w.keyboard.press('Delete');await wait(260)
 assert.equal(seq(await snap()).tracks[0].clips.length,0)
 await w.keyboard.press('Control+z');await wait(260)
 assert.equal(seq(await snap()).tracks[0].clips.length,3)
 const tracks=await edit([{op:'newTrack',type:'text',at:1},{op:'newTrack',type:'text',at:2}])
 const second=tracks.tracks[1],third=tracks.tracks[2]
 const added=await edit([letters(second.id,30,50),letters(third.id,48,144),{op:'lock',ids:[two.id],value:true},{op:'track',id:second.id,patch:{locked:true}}])
 const other=added.tracks[2].clips[0]
 const grip=await at(w.locator('[data-row="'+third.id+'"] .lane-grip'))
 await drag([grip.cx,grip.cy],[grip.cx,grip.cy+33])
 const edge=await at(w.locator('.track-edge'))
 await drag([edge.cx,edge.cy],[edge.cx+82,edge.cy])
 const e=await at(node(other)),aa=await at(node(one)),cc=await at(node(three))
 assert(e.height>aa.height+22&&aa.x>a.x+57)
 await marquee([cc.cx,e.bottom+18],[aa.x+20,aa.cy])
 const expected=[one.id,three.id,other.id].sort()
 assert.deepEqual(await chosen(),expected)
 const rev=(await snap()).revision
 for(const reason of ['blur','pointercancel','lostpointercapture']){
   await beginBox(aa.x+30,e.cy);await move(aa.x+81,aa.cy)
   assert.equal(await badge.textContent(),'1 个片段')
   await w.evaluate(reason=>{
     if(reason==='blur')window.dispatchEvent(new Event('blur'))
     else document.querySelector('.timeline-scroll').dispatchEvent(new PointerEvent(reason,{pointerId:1,bubbles:true}))
   },reason)
   await wait()
   assert(!await badge.isVisible(),reason)
   await endBox()
   assert.deepEqual(await chosen(),expected)
 }
 assert.equal((await snap()).revision,rev)
 console.log('下方留白、删除与撤销、锁定、定制轨高栏宽、失焦与中断通过')
 await size(1152,688)
 for(let i=0;i<4;i++)await click('放大时间线  ＋')
 await wait()
 const screen=await view(),origin=await at(node(one)),time=await tc()
 const body=await at(w.locator('[data-track="'+second.id+'"]'))
 await beginBox(origin.x+80,body.cy)
 await move(screen.r-1,screen.b-1);await wait(480)
 const during=await view()
 console.log('滚动距离',during.x-screen.x,during.y-screen.y)
 assert(during.x>screen.x+55&&during.y>screen.y)
 assert(during.w===screen.w&&during.h===screen.h)
 assert.equal(await tc(),time)
 await move(screen.r+140,screen.b+52)
 await endBox()
 assert.equal(await tc(),time)
 assert(!await badge.isVisible())
 const final=await view()
 await wait(100)
 assert.deepEqual(await view(),final)
 const boundary=await at(w.locator('.ruler-row'))
 const startX=origin.x+80,stopX=screen.r+final.x-screen.x
 assert(startX<origin.x+origin.width*192/150&&stopX>origin.x+origin.width*48/150)
 assert(await btn('添加标题  T').isVisible())
 assert.deepEqual(await chosen(),[other.id])
 await click('适应全部片段  Shift Z');await wait()
 assert.equal((await view()).x,0)
 assert.equal((await view()).y,0)
 console.log('双向边缘滚动、越界松手、播放头稳定通过',boundary.y)
 // Leave one narrow blank between two tiny clips, wide enough to clear the
 // canvas hit tolerance of 1.35 px on each side, even at this zoom.
 const n=400
 await edit(Array.from({length:n},(_,i)=>letters(t.id,1000+i*6+(i>=200?10:0),2,'镜头'+(i+1))))
 await size(1440,830)
 const dense=w.locator('[data-dense="'+t.id+'"]')
 await dense.waitFor()
 const canvas=await at(dense),ref=await at(node(one))
 const px=Number(await w.locator('.lane-grid').getAttribute('data-px'))
 const gap=ref.x+550*px,end=ref.x+3408*px
 const typeAt=(x,y)=>w.evaluate(([x,y])=>document.elementFromPoint(x,y).tagName,[x,y])
 assert.equal(await typeAt(gap,canvas.cy),'CANVAS')
 const middle=Math.round(ref.x+2203*px),across=Math.round(ref.x+2851*px),release=Math.round(ref.x+1381*px)
 assert.equal(await typeAt(middle,canvas.cy),'CANVAS')
 assert(middle>ref.x+2196*px+1.35&&middle<ref.x+2210*px-1.35)
 const oldRevision=(await snap()).revision
 const scrubAt=async x=>{
   const [h,m,s,f]=(await tc()).split(':').map(Number)
   assert.equal(((h*60+m)*60+s)*Math.round(start.fps)+f,Math.round((x-ref.x)/px))
   assert(!await badge.isVisible()&&!await w.locator('.marquee-box').isVisible())
   assert.deepEqual(await chosen(),[])
 }
 await begin(middle,canvas.cy);await scrubAt(middle)
 await move(across,canvas.cy+2);await scrubAt(across)
 await w.mouse.move(release,canvas.cy);await finish();await scrubAt(release)
 assert.equal((await snap()).revision,oldRevision)
 const stamp=await tc()
 await beginBox(gap,canvas.cy)
 await move(end,canvas.cy+2)
 assert.equal(await badge.textContent(),'400 个片段')
 await endBox()
 assert(await btn('已选择 400 个片段').isVisible())
 assert.equal(await tc(),stamp)
 await w.mouse.click(gap,canvas.cy)
 assert.notEqual(await tc(),stamp)
 assert(!await btn('已选择 400 个片段').isVisible())
 assert.deepEqual(errors,[])
 console.log('极小片段间空位拖动播放头、Shift 框选 400 个片段和单击定位通过')
}
