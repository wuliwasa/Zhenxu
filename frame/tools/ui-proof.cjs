
module.exports=async({w,app,assert,size,init,invoke,btn,shot,assets,importFixtures,click})=>{
 const wait=ms=>w.waitForTimeout(ms),press=k=>w.keyboard.press(k)
 await size(1400,850);await importFixtures([assets[0],assets[1]],true);await wait(450)
 const p=async()=>(await init()).snapshot.project
 const initial=await p(),s=initial.sequences[0],id=s.tracks[2].clips[0].id
 const apply=async(ops)=>invoke('edit',{id:initial.id,revision:(await p()).revision,ops,label:'测试合成缓存'})
 await apply([{op:'sequence',patch:{in:0,out:63}},{op:'set',id,patch:{effects:[{kind:'fringe',amount:.3},{kind:'sharpen',amount:.45}]}},{op:'text',text:'合成预览   01',len:55,start:0,caption:true}])
 await click('暂停时渲染参考帧')
 await w.locator('.proof-still img').waitFor()
 await shot('proof-frame')
 const read=async()=>w.locator('.proof-still img').evaluate(i=>[i.naturalWidth,i.naturalHeight,i.src.length])
 const a=await read();assert.equal(a[0],1920)
 await press('ArrowRight');await press('ArrowRight')
 await w.locator('.proof-still img').waitFor();await wait(120);const b=await read()
 assert.notEqual(a[2],b[2]);console.log(a,b)
 const play=async(cached)=>{
    await press('Control+Enter');await click('开始预渲染')
    await w.locator('.proof-stage video').waitFor({timeout:30000});await wait(600)
    const t=(await invoke('tasks')).find(x=>x.kind==='proof')
    console.log('合成',t.updated-t.when,t.result)
    assert.equal(t.result.hi-t.result.lo,63);assert.equal(t.result.cached,cached)
    const at=await w.locator('.proof-stage video').evaluate(v=>v.currentTime)
    assert(at>0)
    if(!cached)await shot('proof')
    await click('回到此帧');await wait(60)
    return t.result.file
 }
 const f=await play(false),f2=await play(true)
 assert.equal(f,f2);await apply([{op:'set',id,patch:{hue:20}}])
 assert.notEqual(f,await play(false))
 await size(1080,654);await wait(900);await shot('proof-small')
}
