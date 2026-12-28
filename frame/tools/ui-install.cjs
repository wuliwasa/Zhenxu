const path=require('node:path')
module.exports=async({w,app,assert,invoke,click,shot,bundle,size})=>{
 await size(1280,730)
 await click('偏好设置')
 await w.locator('dialog .seg').getByText('关于帧序').click()
 if(bundle){
  await click('检查安装')
  let done=false
  for(let i=0;i<1800;i++){
   const check=(await invoke('tasks')).find(t=>t.kind==='verify-install')
   if(check&&!['running','queued'].includes(check.state)){
    console.log('安装校验',check.state,check.result,check.detail)
    await shot('install')
    assert.equal(check.state,'done')
    assert.equal(check.result.bad,0)
    const prefs=(await invoke('initial')).prefs
    assert(prefs.lite?check.result.bytes>5e8&&check.result.bytes<2e9:check.result.bytes>4e9)
    if(!prefs.lite)assert(prefs.modelReady&&prefs.asrReady)
    done=true;break
   }
   await w.waitForTimeout(130)
  }
  assert(done)
 }
 const name=path.resolve(bundle||'docs','帧序使用手册.html')
 const stats=await app.evaluate(async({BrowserWindow},name)=>{
  const viewer=new BrowserWindow({width:1240,height:836,show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true}})
  try{
   await viewer.loadFile(name)
   return await viewer.webContents.executeJavaScript(`(()=>{
    const box=document.getElementById('find')
    box.value='声音驱动';box.dispatchEvent(new Event('input'))
    const item=[...document.querySelectorAll('nav a')].find(a=>!a.hidden&&a.textContent.includes('表达式'));item.click()
    return [document.querySelectorAll('section').length,item.hash,location.hash,document.querySelectorAll('section[hidden]').length,innerWidth,document.body.scrollWidth]
   })()`)
  }finally{viewer.destroy()}
 },name)
 console.log('offline guide',stats)
 assert(stats[0]>=20&&stats[1]===stats[2]&&stats[3]>=10&&stats[4]>=stats[5])
}
