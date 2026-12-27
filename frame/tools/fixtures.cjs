
const path=require('node:path'),fs=require('node:fs'),{execFileSync}=require('node:child_process')
const root=path.resolve(__dirname,'../../bench'),m=path.resolve(__dirname,'../../deps/media')
const ff=path.join(m,fs.readdirSync(m)[0],'bin','ffmpeg.exe')
const dir=path.join(root,'素材测试');fs.mkdirSync(dir,{recursive:true})
const make=(name,inputs,out)=>{
 const dest=path.join(dir,name);if(fs.existsSync(dest)&&fs.statSync(dest).size>0)return
 console.time(name)
 execFileSync(ff,['-nostdin','-y','-v','error',...inputs,...out,dest],{windowsHide:true,stdio:'inherit'});console.timeEnd(name)
}
const video=(src)=>['-f','lavfi','-i',src]
const h264=['-vcodec','libx264','-preset','ultrafast','-crf','18','-pix_fmt','yuv420p','-threads','6']
const font=path.join(process.env.WINDIR||'C:\\Windows','Fonts','arial.ttf')
const face=fs.existsSync(font)?"fontfile='"+font.replaceAll('\\','/').replace(':','\\:')+"'":"font='Arial'"
const overlay="drawtext="+face+":text='%{frame_num}':x=(w-tw)/2:y=h/2:fontsize=h/8:fontcolor=white:box=1:boxcolor=black@0.8"
const voice=path.join(root,'recognition-test.wav')
// Create a test-only narration on this machine, without sending text or media online.
// A stock Windows English desktop voice is sufficient for the English ASR regression.
if(!fs.existsSync(voice)){
 const speech=[
   "$ErrorActionPreference='Stop'",
   "Add-Type -AssemblyName System.Speech",
   "$s=New-Object System.Speech.Synthesis.SpeechSynthesizer",
   "try{",
   " $v=$s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq 'en' } | Select-Object -First 1",
   " if(!$v){throw 'English desktop voice unavailable'}",
   " $s.SelectVoice($v.VoiceInfo.Name)",
   " $s.SetOutputToWaveFile($env:ZX_TEST_NARRATION)",
   " $s.Speak('Watch the light move across the glass. Turn the focus ring slowly. The picture is sharp now. Hold the camera steady until the lens closes.')",
   "}finally{$s.Dispose()}"
 ].join('\n')
 const stage=fs.mkdtempSync(path.join(root,'voice-')),wav=path.join(stage,'test.wav')
 try{
   execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',speech],{cwd:root,env:{...process.env,ZX_TEST_NARRATION:wav},windowsHide:true,timeout:20000,stdio:'pipe'})
   if(fs.statSync(wav).size>4096)fs.copyFileSync(wav,voice,fs.constants.COPYFILE_EXCL)
 }catch{console.warn('English desktop voice unavailable. Basic fixtures will use generated noise.')}
 finally{if(fs.existsSync(wav))fs.unlinkSync(wav);fs.rmdirSync(stage)}
}
if(process.argv.includes('--speech')&&!fs.existsSync(voice))throw Error('The ASR test requires an English Windows desktop voice or a short English narration at bench/recognition-test.wav.')
const audio=fs.existsSync(voice)?['-i',voice]:video('anoisesrc=color=pink:sample_rate=48000:amplitude=0.03:duration=12:seed=76')
make('01 访问.mp4',[...video('testsrc2=s=1280x720:r=25:d=12'),...audio],['-vf',overlay,...h264,'-c:a','aac','-b:a','160k'])
make('02_竖屏.mp4',video('testsrc=s=480x854:r=30000/1001:d=6.006'),['-vf',overlay,...h264])
make('03_灰阶测试.png',video('smptehdbars=size=1280x720'),['-frames:v','1','-threads','1'])
make('04 声音.wav',audio,['-filter:a','adelay=400:all=1,apad=pad_dur=0.7','-ar','48000','-c:a','pcm_s16le'])
if(process.argv.includes('--quick'))process.exit(0)
const capable=()=>{
 try{
   execFileSync(ff,['-nostdin','-loglevel','error','-f','lavfi','-i','color=black:s=320x192:d=0.1','-c:v','hevc_nvenc','-f','null','-'],{windowsHide:true,stdio:'ignore'})
   return true
 }catch{return false}
}
const nv=capable()
make("05 [4K] 转码's.mov",video('testsrc2=size=3840x2160:rate=30:duration=5'),['-vf',overlay,'-vcodec',nv?'hevc_nvenc':'libx265','-tag:v','hvc1','-preset',nv?'p4':'ultrafast',nv?'-cq':'-crf','23','-pix_fmt','yuv420p'])
make('06 异常帧.mkv',video('color=red:s=640x360:r=24:d=8'),['-vf',"drawbox=c=black:t=fill:enable='between(n,30,60)+eq(n,72)',drawbox=c=blue:t=fill:enable='between(n,110,191)'",'-c:v','ffv1'])
make('07 VFR手机录屏.mp4',video('testsrc2=s=1280x720:r=60:d=8'),['-vf',overlay+",select='if(lt(t,4),not(mod(n,3)),not(mod(n,2)))'",'-fps_mode','vfr',...h264])
make('08 一小时访谈索引测试.mp4',video('testsrc2=size=256x144:rate=24:duration=3600'),['-vf',overlay,'-c:v',nv?'h264_nvenc':'libx264','-preset',nv?'p1':'ultrafast','-b:v','180k','-g','72','-pix_fmt','yuv420p'])
