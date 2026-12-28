
const { _electron: electron }=require(process.env.ZX_PLAYWRIGHT||'playwright')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const args=process.argv.slice(2), mode=args[0]||'home'
const bench=path.resolve('../bench'), screen=path.join(bench,'UI'),fixtures=path.join(bench,'素材测试')
fs.mkdirSync(fixtures,{recursive:true})
const assets=fs.readdirSync(fixtures).sort().map(f=>path.join(fixtures,f))
fs.mkdirSync(screen,{recursive:true})
// Use the installer acceptance directory for distribution checks. Never point
// the test harness at an existing user's program, projects or preferences.
const bundle=process.env.ZX_PACKED==='1'?path.join(bench,'帧序安装验收','已安装',process.env.ZX_LIGHT_QA==='1'?'帧序轻量版':'帧序'):null
const scope=bundle||path.join(bench,mode==='multilayer'&&args.includes('repeat')?'窗口multilayer连续复测':'窗口'+mode+Date.now())
const env={...process.env,ZX_WORKSPACE:scope,ZX_DESKTOP_TEST:'1',ZX_TEST_LITE:mode==='lite'?'1':'0'}
delete env.ELECTRON_RUN_AS_NODE
let app,w
async function size(width,height){
 await app.evaluate(({BrowserWindow},[width,height])=>{
  const win=BrowserWindow.getAllWindows()[0]
  win.setContentSize(width,height)
 },[width,height])
 await w.waitForTimeout(100)
}
const shot=async(name)=>{await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.invalidate());await w.waitForTimeout(200);const b=await app.evaluate(async ({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined,{stayHidden:true})).toPNG().toString('base64'));fs.writeFileSync(path.join(screen,name+'.png'),Buffer.from(b,'base64'))}
const btn=(name)=>w.getByRole('button',{name,exact:true}).first()
const click=async(name)=>btn(name).click()
const invoke=(name,data)=>w.evaluate(([n,x])=>window.zx.call(n,x),[name,data])
const init=()=>invoke('initial')
async function importFixtures(files=assets,place=false){
 const id=await invoke('drop',{paths:files,place})
 for(let i=0;i<500;i++){if((await invoke('tasks')).some(t=>t.id===id&&['done','error'].includes(t.state)))break;await w.waitForTimeout(100)}
 console.log('import',(await init()).tasks.find(x=>x.id===id)?.detail)
}
async function run(){
 const boot=performance.now()
 app=await electron.launch({args:bundle?[]:[path.resolve('build')],env,executablePath:bundle?path.join(bundle,'帧序.exe'):path.resolve('../deps/electron/electron.exe'),timeout:20000})
 app.process().stderr.on('data',a=>{const str=a.toString();if(!str.includes('DevTools listening'))console.log('stderr',str.slice(-800))})
 // Only our own automated QA window. A visible packaged build normally
 // asks for foreground on startup. Don't take keyboard focus from the user.
 await app.evaluate(({app,BrowserWindow})=>{
   const isolate=win=>{win.setFocusable(false);win.setSkipTaskbar(true);win.setOpacity(.01);win.setIgnoreMouseEvents(true);win.webContents.setAudioMuted(true)}
   for(const win of BrowserWindow.getAllWindows())isolate(win)
   app.on('browser-window-created',(_,win)=>isolate(win))
 })
 w=await app.firstWindow({timeout:16000})
 w.on('pageerror',e=>console.log('ERROR',e.message))
 w.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log('console',m.type(),m.text().slice(0,480),m.location()?.url?.slice(0,188)||'')})
 w.setDefaultTimeout(9000)
 await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.webContents.setAudioMuted(true);win.setSkipTaskbar(true);win.setOpacity(.01);win.setIgnoreMouseEvents(true);win.showInactive()})
 await btn('新建工程').waitFor()
 console.log('ready ms',Math.round(performance.now()-boot),await w.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio,document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E,mp4a.40.2"')]))
 if(bundle)await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].unmaximize())
 if(mode==='home'){
  await size(1440,886)
  await shot('home')
  await size(1280,720)
  await shot('home2')
 }
 await click('新建工程')
 await w.locator('dialog input[type=text]').fill(mode==='tour'?'镜头选剪':"项目 · 测试 甲's")
 if(mode==='home')await shot('create')
 await click('创建')
 await w.locator('.editor').waitFor({state:'attached'})
 console.log('project',(await init()).snapshot.file)
 // These scenarios explicitly exercise the optional on-device controls.
 if(['agent','brief','canvas','conform','delivery','direction','director','focus','letterblank','lite','orders','pointer','recut','recutflow','recutwalk','scopes','sight','signoff','provider'].includes(mode)||mode.endsWith('agent')){
   await w.getByLabel('交给谁剪',{exact:true}).selectOption('local')
 }
 if(mode==='home'){
  await importFixtures(assets.slice(0,3),true)
  await w.waitForTimeout(1800)
  await click('返回首页');await btn('新建工程').waitFor()
  await w.waitForTimeout(400)
  assert.equal((await init()).snapshot,null);await shot('recent')
 }else await require('./ui-'+mode+'.cjs')({app,w,shot,size,fixtures,bench,screen,bundle,scope,assets,click,btn,init,invoke,importFixtures,assert,args})
 console.log('ok',mode)
}
run().catch(async e=>{console.error(e);try{if(w)await shot('error-'+mode)}catch{}process.exitCode=1}).finally(async()=>{try{if(app)await app.close()}catch{};console.log('profile',scope)})
