import type {Asset} from '../core/model'
/**
 * Matroska often stores a whole audio packet's PTS in milliseconds. Seeking
 * into a packet and letting the decoder trim it first can throw away up to
 * half a millisecond, even if the requested time was an integer second.
 * Keep preroll and lock the first decoded PTS to the packet sample grid.
 */
export function soundSeek(a:Asset,time:number,index=0){
 const info=a.streams?.[index]
 const rate=info?.rate||a.rate
 const codec=info?.codec||a.acodec
 const n=info?.block||(codec==='aac'?1024:codec==='mp3'?(rate<32000?576:1152):0)
 const align=n&&rate>0&&/\.(?:mkv|mka|webm)$/i.test(a.path)
 const args=time>0?[...(align?['-noaccurate_seek']:[]),'-ss',time.toFixed(9)]:[]
 const origin=Math.round(((info?.offset||0)-time)*rate)-(time>0?info?.priming||0:0)
 const initial=align?['asettb=1/'+rate,'asetpts=N+round((PTS-STARTPTS-N)/'+n+')*'+n+'+round((STARTPTS-('+origin+'))/'+n+')*'+n+'+('+origin+')','atrim=start_pts=0','aresample='+rate+':async=1:first_pts=0:min_comp=0.000005:min_hard_comp=0.000005','asetpts=N/SR/TB']:[]
 return {args,initial}
}
