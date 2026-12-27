
import {parentPort,workerData as data} from 'node:worker_threads'
import {readFileSync} from 'node:fs'
import path from 'node:path'
import {matchPlane} from '../core/registration'
import {cast} from '../agent/arc-select'
import {distribute} from '../agent/arc-fit'
import {voicePlan} from '../core/voice-plan'
import {choosePace} from '../core/pace-match'
import {kitContours} from './font-contours'
import {fontSheet,textFeed,sampleLetterBounds} from './ink-worker'
import {keyCubes} from '../core/keyer'
import {profile,cubeText} from '../core/profile'
import {parseCube} from '../core/looks'
import {parseOTIO} from '../core/interchange'
import {prepareArtFonts} from './fonts'
import {illustrate} from '../core/illustrate'
import {figureSVG} from '../core/figure'
import {matte} from '../core/mask'
import {measureAttention} from '../core/framing'
import {overview,detail} from '../core/correlation'
import {writeMesh} from './mesh-file'
import {processSound} from './spectral-file'
import {insertPCM} from './rack'
import {warpPCM} from './warp-pcm'
import {flowPlane} from '../core/plane-flow'
import {solvePath} from '../core/trackpoint'
function processTask(){
 if(data.mode==='camera-fit')return matchPlane(data.pins,data.o)
 if(data.mode==='arc-select')return cast(data.input)
 if(data.mode==='arc-fit')return distribute(...data.pack as Parameters<typeof distribute>)
 if(data.mode==='voice-plan')return voicePlan(data.input)
 if(data.mode==='letter-check')return sampleLetterBounds(data.input,v=>parentPort!.postMessage({v}))
 if(data.mode==='mesh')return writeMesh(data.input,v=>parentPort!.postMessage({v}))
 if(data.mode==='spectral')return processSound(data.input,v=>parentPort!.postMessage({v}))
 if(data.mode==='inserts')return insertPCM(data.file,data.rack,v=>parentPort!.postMessage({v}))
 if(data.mode==='sync')return overview(data.a,data.b)
 if(data.mode==='syncDetail')return detail(data.a,data.b,data.max)
 if(data.mode==='exchange')return parseOTIO(JSON.parse(readFileSync(data.file,'utf8').replace(/^\uFEFF/,'')),data.project)
 if(data.mode==='art-still'){
   const api=require(path.resolve(__dirname,'../node_modules/@napi-rs/canvas-win32-x64-msvc/skia.win32-x64-msvc.node'))
   prepareArtFonts(api,data.art)
   const canvas=new api.CanvasElement(data.w,data.h)
   illustrate(canvas.getContext('2d'),data.art,data.f,data.w,data.h)
   return canvas.encodeSync('png')
 }
 if(data.mode==='figure'){
   const bindingPath=path.resolve(__dirname,'../node_modules/@resvg/resvg-js-win32-x64-msvc/resvgjs.win32-x64-msvc.node')
   const {Resvg}=require(bindingPath)
   const svg=figureSVG(data.figure,data.size)
   return new Resvg(svg,JSON.stringify({font:{loadSystemFonts:false}})).render().asPng()
 }
 if(data.mode==='font')return fontSheet(data.cells)
 if(data.mode==='open-fonts-3d')return kitContours(data.requests)
 if(data.mode==='key')return keyCubes(data.k)
 if(data.mode==='grade')return cubeText(data.clip,{luts:data.luts} as any,data.n)
 if(data.mode==='pace')return choosePace(data.plan,data.slices,data.fps,data.opts,data.rounds,v=>parentPort?.postMessage({v}))
 if(data.mode==='profile')return profile(data.frames,data.clip,{luts:data.luts} as any)
 if(data.mode==='cube')return parseCube(path.basename(data.file),readFileSync(data.file,'utf8'))
 if(data.mode==='matte')return matte(data.mask,data.w,data.h)
 if(data.mode==='attention')return measureAttention(new Uint8Array(data.bytes),data.w,data.h,data.frames,data.box)
 if(data.mode==='retime')return warpPCM(data.src,data.dest,data.warp,v=>parentPort!.postMessage({v}))
 if(data.mode==='plane')return flowPlane(new Uint8Array(data.bytes),data.w,data.h,data.frames,data.anchor,data.quad,v=>parentPort!.postMessage({v}),data.shape)
 if(data.mode==='track')return solvePath(new Uint8Array(data.bytes),data.w,data.h,data.frames,data.anchor,data.region,v=>parentPort!.postMessage({v}))
 throw Error('未知运算任务')
}
try{if(data.mode==='letter-track')textFeed(data);else parentPort!.postMessage({result:processTask()})}catch(e){parentPort!.postMessage({error:(e as Error).message})}
