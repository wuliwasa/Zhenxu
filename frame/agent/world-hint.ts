
import {cameraIntent} from './registration-command'
import {instructions} from './intents'
export const hasWorld=(prompt:string)=>cameraIntent.test(instructions(prompt).replace(/\s/g,''))||/(?:三维|3d)(?:的|立体)?(?:影像|画屏|曲面屏|影集|相册|视频墙|贴图|照片墙|全景球|粒子|花瓣|雪花|飘雪|雨丝|碎片|光点|火花|落叶|礼花|萤火|标题|文字|片名|字|模型|相机|灯光|物体|片头|片尾|合成|场景|动画|标识|展台|展示|金属字|图层|字幕)|立体(?:金属)?(?:文字|字|标题|片名)|(?:粒子(?:汇聚|凝聚|解体|聚成|聚字|成字)|星河汇聚|化作飞灰)|影像浮屏|弧幕环绕|多屏画廊|影像球体|立方映像|明暗浮雕|纵深穿梭|平行视差|光影片名|双环装置|陶瓷展台|微光轨迹|旋转标识|字牌入场|极简片尾/i.test(instructions(prompt).replace(/\s/g,''))
