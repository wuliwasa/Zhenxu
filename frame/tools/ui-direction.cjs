
const path=require('node:path'),fs=require('node:fs')
module.exports=async({w,bench,assets,assert,init,invoke,click,btn,size,shot,importFixtures,args})=>{
 const ai=args.includes('local')
 await size(1460,898)
 const get=async()=>(await init()).snapshot.project
 const before=await get()
 await invoke('edit',{id:before.id,revision:before.revision,label:'工作尺寸',ops:[{op:'sequence',patch:{w:640,h:360}}]})
 await importFixtures([...assets.slice(0,3),assets[4],assets[5],assets[6],path.join(bench,'三维画屏帧号.mov')])
 const p=await get()
 const dlg=w.locator('dialog.arc-dialog')
 const field=name=>dlg.getByLabel(name,{exact:true}).first()
 const hit=name=>dlg.getByRole('button',{name,exact:true}).first().click()
 const set=async(name,x)=>{const item=field(name);await item.fill(String(x));await item.blur()}
 const layout=async name=>{
    await w.waitForTimeout(330);await shot(name)
    const bad=await w.evaluate(()=>[...document.querySelectorAll('dialog,dialog .modal-body,dialog .modal-inner,dialog footer,dialog .modal-head,.arc-dialog-body,.arc-curve,.arc-matrix,.arc-spec,.arc-setup,.arc-dialog-body nav,dialog .btn,.beats-work,.beats-top,.beats-main,.beats-controls,.beats-pair,.beats-right')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+3).map(n=>[n.className,n.scrollWidth,n.clientWidth,n.textContent.slice(0,50)]))
    console.log('布局',name,bad)
    assert.equal(bad.length,0)
 }
 const wait=async()=>{
    for(let i=0;i<920;i++){
       const t=(await invoke('tasks')).find(v=>v.kind==='agent')
       if(t&&!['queued','running','paused'].includes(t.state)){
          console.log('导演',t.state,t.detail,t.result?.notes||t.logs)
          assert.equal(t.state,'done');return t
       }
       await w.waitForTimeout(180)
    }
    throw Error('等待剪辑超时')
 }
 await w.locator('.quick-tasks').getByText('更多剪法',{exact:true}).click();await w.locator('.menu').getByText('导演剪辑',{exact:true}).click()
 await hit('动作预告')
 await dlg.locator('.arc-locks summary').click()
 const pin=async(label,i)=>{
    const q=field(label)
    const a=await q.locator('option').nth(i).getAttribute('value')
    await q.selectOption(a);return a
 }
 const head=await pin('固定首镜',1)
 const end=await pin('固定尾镜',2)
 assert((await field('选材和剪辑要求').inputValue()).includes('固定尾镜「'+end+'」'))
 assert((await field('选材和剪辑要求').inputValue()).includes('固定首镜「'+head+'」'))
 await layout('director-anchors')
 await pin('固定尾镜',0);await pin('固定首镜',0)
 assert(!(await field('选材和剪辑要求').inputValue()).includes('固定首镜'))
 await dlg.locator('.arc-locks summary').click()
 await set('导演时长',9)
 await set('铺垫建议镜长',3.1)
 await set('落点运动偏好',22)
 await field('选材和剪辑要求').fill('挑选 6 个镜头，按素材顺序，关闭原声，不用字幕，复检')
 const rule=async(label,checked)=>{
    const row=dlg.locator('label.switch').filter({hasText:label})
    if(await row.locator('input').isChecked()!==checked)await row.locator('span').click()
 }
 await rule('识别字幕',false)
 await rule('本地视觉模型',ai)
 await rule('导出成片',true)
 const knob=dlg.locator('.arc-bars i').first()
 const rect=await knob.boundingBox()
 await w.mouse.move(rect.x+6,rect.y+11);await w.mouse.down()
 await w.mouse.move(rect.x+24,rect.y+11,{steps:5});await w.mouse.up()
 assert(+await field('抢眼开场分段占比').inputValue()>12)
 if(ai)await field('选材和剪辑要求').fill('剪成 6 个镜头，挑选变化明显的画面，关闭原声，不用字幕，复检')
 await layout('director-panel')
 await size(1070,680);await layout('director-compact')
 await size(1460,898)
 await hit('带到剪辑助手')
 const j=w.getByLabel('剪辑要求',{exact:true})
 assert.match(await j.inputValue(),/导演剪辑.*建议镜长.*运动偏好/)
 await w.locator('.quick-tasks').getByText('更多剪法',{exact:true}).click();await w.locator('.menu').getByText('导演剪辑',{exact:true}).click()
 assert.equal(+await field('铺垫建议镜长').inputValue(),3.1)
 assert.equal(+await field('落点运动偏好').inputValue(),22)
 await w.waitForTimeout(490)
 console.log('提交前',await dlg.locator('.arc-foot').innerText())
 await hit('剪辑并交付')
 const task=await wait()
 assert(fs.existsSync(task.result.snapshot))
 assert(fs.existsSync(task.result.files[0]))
 const after=await get()
 const seq=after.sequences.find(v=>v.id===after.active)
 // A repair overlay may precede the main picture. Validate the same
 // primary track the editor uses, including the full length and six cuts.
 const cuts=seq.tracks.filter(t=>t.type==='video'&&!t.locked).at(-1).clips
 console.log('导演镜长',cuts.map(c=>[c.start,c.len,c.offset,c.note]),seq.marks)
 assert.equal(cuts.length,6)
 assert.equal(cuts.at(-1).len+cuts.at(-1).start,270)
 assert(new Set(cuts.map(c=>c.len)).size>=3)
 assert.equal(seq.marks.filter(t=>t.text.startsWith('段落 ')).length,5)
 assert.deepEqual(after.sequences.find(t=>t.id===p.active),p.sequences.find(t=>t.id===p.active))
 if(ai)assert(JSON.stringify(task.result.notes).includes('画面归类'))
 await w.waitForTimeout(340)
 await shot('director-timeline')
 const clip=w.locator('[data-clip="'+cuts[0].id+'"]').first()
 await clip.click({button:'right'});await w.getByText('镜头节奏',{exact:true}).first().click()
 const map=w.locator('dialog.beats-dialog')
 await map.waitFor()
 console.log('节奏面板焦点',await w.evaluate(()=>document.activeElement?.className))
 await w.keyboard.press('ArrowDown')
 await w.waitForFunction(()=>document.querySelector('dialog.beats-dialog input[aria-label="定位镜号"]')?.value==='2',undefined,{timeout:2000})
 assert.equal(await map.getByLabel('定位镜号',{exact:true}).inputValue(),'2')
 await w.keyboard.press('ArrowUp')
 await w.waitForFunction(()=>document.querySelector('dialog.beats-dialog input[aria-label="定位镜号"]')?.value==='1',undefined,{timeout:2000})
 assert.equal(await map.getByLabel('定位镜号',{exact:true}).inputValue(),'1')
 await layout('beats-panel')
 await size(1070,680)
 await layout('beats-compact')
 await size(1460,898)
 const q=map.getByLabel('节奏偏移',{exact:true}).first()
 let changed=0
 for(const [index,c] of cuts.entries()){
   if(index>4)break
   await map.getByLabel('节奏图第 '+(index+1)+' 镜',{exact:true}).click()
   for(const label of ['向后一帧','向前一帧']){
      const b=map.getByRole('button',{name:label,exact:true})
      if(!await b.isEnabled())continue
      await b.click()
      await w.waitForFunction(()=>Math.abs(+document.querySelector('dialog.beats-dialog input[aria-label="节奏偏移"]')?.value)===1,undefined,{timeout:2000})
      assert.equal(Math.abs(+await q.inputValue()),1)
      await map.getByRole('button',{name:'应用调整'}).click()
      await w.waitForTimeout(220)
      const verified=await get()
      assert(verified.revision>after.revision)
      const tr=verified.sequences.find(t=>t.id===seq.id).tracks.find(t=>t.clips.some(c=>c.id===cuts[0].id))
      assert.equal(Math.abs(tr.clips[index].len-c.len),1)
      assert.equal(tr.clips.at(-1).len+tr.clips.at(-1).start,270)
      changed++;break
   }
   if(changed)break
 }
 assert.equal(changed,1)
 await map.getByLabel('修改方式').selectOption('slip')
 await layout('beats-slip')
 console.log('导演曲线、保留设置、导出、段落、切点总时长通过')
}
