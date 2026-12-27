/**
 * Most 4K clips can use the browser's regular decoder. With many independent
 * H.264 feeds the video unit may saturate even on a fast GPU. Reserve a
 * bounded amount of CPU for the overflow. Rates use 2160p30 as one unit.
 * Each cursor takes one lease and releases it on fallback, cut or reset.
 */
export class DecoderPool{
 private regular=0
 private fallback=0
 private photos=0
 private softPhotos=0
 constructor(readonly cores:number){}
 // Within a still image all viewpoints compete for the same short NVDEC
 // burst. Keep this budget independent from continuous decoders and bounded.
 private seek(cost:number){
   const budget=this.cores>=28?6:this.cores>=24?5:this.cores>=20?4:this.cores>=16?3:1
   const hardware=this.cores>=16?3.8:5.8
   const soft=cost<=1.3&&this.photos+cost>hardware&&this.softPhotos+cost<=budget+.1
   if(soft)this.softPhotos+=cost
   else this.photos+=cost
   let used=true
   return {soft,release:()=>{
     if(!used)return
     used=false
     if(soft)this.softPhotos=Math.max(0,this.softPhotos-cost)
     else this.photos=Math.max(0,this.photos-cost)
   }}
 }
 request(width:number,height:number,rate:number,codec:string,single=false){
   if(codec!=='h264'||width*height<=2073600||this.cores<12)return
   if(single)return this.seek(width*height/(3840*2160))
   const cost=width*height*Math.max(20,rate||30)/(3840*2160*30)
   const budget=this.cores>=24?3:this.cores>=16?2:1
   const soft=cost<=1.3&&this.regular+cost>6.25&&this.fallback+cost<=budget+.1
   if(soft)this.fallback+=cost
   else this.regular+=cost
   let used=true
   return {soft,release:()=>{
     if(!used)return
     used=false
     if(soft)this.fallback=Math.max(0,this.fallback-cost)
     else this.regular=Math.max(0,this.regular-cost)
   }}
 }
}
