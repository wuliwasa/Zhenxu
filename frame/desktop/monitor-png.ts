/**
 * FFmpeg has already applied the encoded matrix, range and (if needed)
 * tone map. For a signal-value comparison do not let the browser re-interpret
 * a tagged 709 still and an untagged RGB still with different transfer curves.
 * Only used for ephemeral PNGs on our internal monitor. No file is rewritten.
 */
const tags=new Set(['cICP','cHRM','gAMA','iCCP','sRGB','mDCV','cLLI'])
export function monitorBytes(b:Buffer){
 if(b.length<33||b.readUInt32BE(0)!==0x89504e47||b.readUInt32BE(4)!==0x0d0a1a0a)throw Error('预览图像格式错误')
 let at=8,keep=0
 const chunks:Buffer[]=[]
 while(at+12<=b.length){
   const name=b.toString('ascii',at+4,at+8)
   const stop=at+12+b.readUInt32BE(at)
   if(stop>b.length)throw Error('预览图像数据不完整')
   if(tags.has(name)){
     if(keep<at)chunks.push(b.subarray(keep,at))
     keep=stop
   }
   at=stop
   if(name==='IEND'){
     if(!keep)return b
     if(keep<at)chunks.push(b.subarray(keep,at))
     return Buffer.concat(chunks)
   }
 }
 throw Error('预览图像损坏')
}
export const monitorURL=(b:Buffer)=>'data:image/png;base64,'+monitorBytes(b).toString('base64')
