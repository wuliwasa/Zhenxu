const fs=require('node:fs'),path=require('node:path')
module.exports=async({w,assert,size,init,invoke,click,shot,importFixtures,bench})=>{
 await size(1280,720)
 const refs=JSON.parse(fs.readFileSync(path.join(bench,'防抖导出位置.json'),'utf8'))
 await importFixtures([path.join(bench,'手持防抖验收.mp4')],true)
 const project=async()=>(await init()).snapshot.project
 const clip=async()=>(await project()).sequences[0].tracks[2].clips[0]
 const id=(await clip()).id
 const dlg=w.locator('.st-modal'),wait=n=>w.waitForTimeout(n)
 const open=async()=>{
   await w.locator('[data-clip="'+id+'"]').click()
   await w.keyboard.press('Control+k')
   await w.getByRole('combobox',{name:'搜索工具和工程'}).fill('防抖')
   await w.keyboard.press('Enter')
   await dlg.waitFor()
 }
 await open()
 const set=async(label,v)=>{
   const e=dlg.getByLabel(label,{exact:true})
   await e.fill(String(v));await e.press('Enter')
 }
 await click('分析镜头运动')
 await dlg.getByText('切镜 1',{exact:true}).waitFor()
 await set('防抖强度',100);await set('片段定位',8);await wait(200)
 await shot('steady')
 const overflow=await dlg.locator('.modal-body,.st-settings,.st-bar').evaluateAll(nodes=>nodes.map(e=>[e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight]))
 console.log('边界',overflow)
 assert(overflow.every(a=>a[0]<2&&a[1]<2))
 const view=async()=>dlg.locator('.st-scenes canvas').evaluateAll(nodes=>nodes.map(cv=>{
  const g=cv.getContext('2d'),w=cv.width,h=cv.height,img=g.getImageData(0,0,w,h).data
  let n=0,sx=0,sy=0,m=256
  for(let i=0;i<w*h;i++){
   const x=i%w,y=i/w|0,q=img[4*i]
   if(!x||x===w-1||!y||y===h-1)m=Math.min(m,q)
   if(q<245||x<w*.28||x>w*.67||y<h*.24||y>h*.7)continue
   sx+=x+.5;sy+=y+.5;n++
  }
  return [sx/n*640/w,sy/n*360/h,m,w,h]
 }))
 const checks=[]
 for(const f of [0,1,3,7,11,24,32,50,61,62,63,64,65,66,72,87,95]){
    await set('片段定位',f);await wait(140)
    const [original,shot]=await view(),point=refs[f]
    const err=Math.hypot(point[0]-shot[0],point[1]-shot[1])
    checks.push([f,original,shot,point,err])
 }
 console.log('画面原始与预览、导出',checks.slice(10,13))
 console.log('最大偏差',Math.max(...checks.map(q=>q[4])))
 assert(checks.every(q=>q[4]<1.05&&q[2][2]>8))
 await click('切镜 1');await wait(120)
 assert.equal(+await dlg.getByLabel('片段定位',{exact:true}).inputValue(),64)
 await click('循环预览  空格');await wait(500);await click('循环预览  空格')
 assert(+await dlg.getByLabel('片段定位',{exact:true}).inputValue()>65)
 await set('放大上限',3)
 await click('固定机位')
 await dlg.getByText(/部分画面触及/).waitFor()
 await click('应用防抖')
 await dlg.waitFor({state:'hidden'})
 const d=(await clip()).steady
 assert.equal(d.zoom,1.03);assert.equal(d.mode,'fixed')
 const {file}=(await init()).snapshot
 await invoke('close');await invoke('open',{path:file})
 assert.deepEqual((await clip()).steady,d)
 await open()
 await click('移除防抖')
 await dlg.waitFor({state:'hidden'});await wait(130)
 assert(!(await clip()).steady)
 await w.keyboard.press('Control+z');await wait(250)
 assert.deepEqual((await clip()).steady,d)
}
