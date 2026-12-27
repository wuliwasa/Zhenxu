
import {wantsSpatial,spaceHint} from '../core/space-intent'
import {type PackagePlan,type Movie,type SubtitlePolicy,validDelivery} from '../core/delivery'
import {type JobSpec} from '../core/model'
import {cleanPrompt,instructions,numeric} from './intents'

/** Interpret output choices locally. A quoted title or an example is not a command. */
export function deliveryPlan(job:JobSpec):PackagePlan{
 const raw=numeric(cleanPrompt(job.prompt||''))
 const t=instructions(raw).replace(/(素材|片源|原片|源视频|输入|来自)\s*(是|为|用)?\s*(?:4[kK]|(?:2160|1080|720)[pP]|ProRes(?:\s*4444)?|HEVC|H\.?26[45])(?:的)?/ig,'$1')
 const asks=(exp:RegExp)=>exp.test(t)
 const neg=(exp:RegExp)=>exp.test(raw)
 const more='(?:另(?:外)?|附(?:赠|上|带)?|再|加|也|同时|还要|一并|多)(?:给|交付|输出|导出|带|交|出|一份|一个|一条|加一版|做一份|做一版|做个|一版|份|做|个|上|要|发|留|来|[\\s]){0,6}'
 const alpha=asks(/透明(?:通道|视频|背景|版|母版|底(?:片|视频)?)|保留\s*alpha|带\s*alpha|rgba\s*mov/i)
 const res=asks(/pro\s*res|母版(?:\s*mov)?|mov\s*母版|无损(?:视频|母带)|(?:导出|交付|输出|封装)(?:为|成)?\s*mov\b/i)
 const paired=asks(/带(?:字|字幕)(?:版)?和(?:不带|无)(?:字幕|字)|有字(?:版)?(?:和|及|与|、)无字|带字(?:幕)?版.{0,8}净版|净版.{0,8}带字(?:幕)?|无字(?:幕)?(?:版)?和带字/)
 const cleanCopy=job.cleanCopy??(paired||asks(new RegExp(more+'(?:无(?:对白)?字幕(?:版)?|净版|无字版|无字视频)')))
 let movie:Movie=alpha?'alpha':asks(/(?:pro\s*res|mov)?\s*4444\b/i)?'prores4444':res?'prores':asks(/web\s*m|vp9/i)?'webm':
   asks(/main\s*10|10\s*(?:位|bits?|比特)|十位(?:色深|合成)|高位深/i)?'main10':asks(/hevc|h\.?265/i)?'hevc':'h264'
 movie=job.movie||movie
 const reviewCopy=job.reviewCopy??(asks(new RegExp(more+'(?:一个|一版|一份)?(?:高清|小|压缩|低码率|720[pP]?|MP4|H\\.?264|网盘)?(?:审片(?:版|文件|片|小样)?|预览版|样片|小样|观看版|MP4|H\\.?264)','i'))||asks(/(?:母版|ProRes).{0,15}(?:审片版|审片小样|MP4)|(?:审片版|MP4).{0,15}(?:母版|ProRes)/i))
 const noSub=!cleanCopy&&neg(/(?:不用|不需要|不要|不加|不带|无需|去掉|取消|去除|删除)(?:对白)?字幕(?!烧录|压制)|无(?:对白)?字幕|无字版|净版/)
 const noBurn=neg(/(?:不(?:用|要|需|必)?|别|无需)(?:把)?(?:对白)?(?:字幕)?(?:烧录|压制|内嵌字幕|嵌入字幕|压进|压在)|(?:字幕|文字)(?:不(?:用|要|需|必)?|别|无需)(?:烧录|压制|内嵌|嵌入)/)
 const separate=noBurn||asks(/(?:单独|独立|只(?:要|留|给|出)?|仅)(?:交付|输出|交|导出|给|发|用)?\s*(?:srt|外挂字幕)|外挂字幕|字幕(?:用|做成|只)?外挂/i)
 const nosrt=neg(/(?:不要|不另存|不单独|不需要|不用|无需|别|取消)(?:单独|另存|另外|输出|交付|导出|给|加|出|保存)?\s*(?:srt|字幕文件|外挂字幕)|只(?:需|要)?(?:烧录|硬字幕|内嵌字幕)/i)
 const subtitlePolicy:SubtitlePolicy=job.subtitlePolicy||(separate&&!nosrt?'sidecar':noSub||noBurn&&nosrt?'clean':nosrt?'burn':'standard')
 const resolution=t.replace(/(?:720|540|360)p?\s*(?:审片版|小样|预览版)/ig,'').match(/(?:导出|输出|交付|成片|短边|分辨率|制作|剪成|设为|做成|剪出)(?:一条|一个|一版|的|用|为|成|按|改成|指定|\s){0,5}(4k|(?:360|540|720|1080|1440|2160)p?)(?![\d秒帧分])/i)
 const hint=resolution?.[1]||t.match(/(4k|(?:360|540|720|1080|1440|2160)p)\s*(?:横版|竖版|母版|成片|mp4|mov|hevc|视频交付|导出|\bprores)/i)?.[1]
 const shortEdge=job.shortEdge??(hint?hint.toLowerCase()==='4k'?2160:parseInt(hint,10):0)
 const input:PackagePlan={surround:job.surround??(wantsSpatial(t)||spaceHint(t)),movie,shortEdge,subtitlePolicy,reviewCopy,cleanCopy,
   embeddedTracks:job.embeddedTracks??asks(/(?:内嵌|封装|嵌入|保留|保有|带上|包含|内置)(?:总混和|总混与|多条|各条|全部|所有|多路|独立|的){0,4}(?:多音轨|独立音轨|音频轨道|各音轨|各条音轨)|多音轨(?:版|输出|成片|封装|导出|mov|mp4)|(?:MOV|mp4).{0,7}多音轨/i),
   wavTracks:job.wavTracks??asks(/(?:WAV|音频|声音|音轨|另交|另存|导出|额外|交付|分离|分轨输出).{0,5}(?:分轨|独立音频文件)|分轨(?:\s*WAV|文件|音频|交付|导出)|每条音轨(?:分别|单独)|stems?\b/i),
   wavMix:job.wavMix??asks(/(?:总混|全混|混音|立体声)\s*(?:版|单独|另存|导出|文件|的|和|与|及|\s){0,4}wav|wav\s*(?:总混|全混|混音|立体声)|另(?:存|给|交)(?:一份|一条)?(?:总混|全混|立体声)(?:文件|音频)?/i)}
 validDelivery(input)
 return input
}
