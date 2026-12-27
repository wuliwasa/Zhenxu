
import type {Mode,Operation} from './canvas-layout'
const rules:[RegExp,Operation][]=[
 [/(?:水平|左右|横向)(?:方向)?(?:上)?(?:均分|等分|均匀分布|均匀排布|均匀排列|均匀分开|等间隔|等距|等间距|平分)(?!中心)/,'gapX'],
 [/(?:垂直|上下|纵向|竖直)(?:方向)?(?:上)?(?:均分|等分|均匀分布|均匀排布|均匀排列|均匀分开|等间隔|等距|等间距|平分)(?!中心)/,'gapY'],
 [/(?:水平|左右|横向)(?:等分中心|中心等距|等距分配中心)|等分中心横坐标/,'evenX'],
 [/(?:垂直|上下|纵向)(?:等分中心|中心等距|等距分配中心)|等分中心纵坐标/,'evenY'],
 [/同宽|等宽|统一宽度|宽度一致/,'sizeX'],[/同高|等高|统一高度|高度一致/,'sizeY'],
 [/(?:左|左侧|左边|左端|左边缘)对齐|靠左|贴左|对齐(?:到)?左/,'left'],
 [/(?:右|右侧|右边|右端|右边缘)对齐|靠右|贴右|对齐(?:到)?右/,'right'],
 [/(?:上|上边|顶部|顶端|顶|上边缘)对齐|靠上|贴顶|对齐(?:到)?顶/,'top'],
 [/(?:下|下边|底部|底端|底|下边缘)对齐|靠下|贴底|对齐(?:到)?底/,'bottom'],
 [/(?:水平|左右|横向)(?:方向)?居中/,'midX'],[/(?:垂直|上下|竖直|纵向)(?:方向)?居中/,'midY']
]
export function layoutIntent(positive:string,selected=false){
 const t=positive.replace(/\s/g,'')
 if(!/画框|画布|图层|选中|所选|选区|排版|安全框|安全区|文字层|对齐到|参考层/.test(t)&&!selected)return
 if(/(?:按|跟随|沿着)?(?:节拍|鼓点|节奏|原声|波形|音频|时间码|时间轴|剪辑点|对白|音轨|切口)|移除字幕/.test(t)&&!/画框|图层|安全框|安全区|画布|排版/.test(t))return
 const hits=rules.flatMap(([pattern,op])=>{
   const index=t.search(pattern)
   return index>=0?[{index,op}]:[]
 })
 if(!hits.length&&/居中|对齐画面中心/.test(t)&&/画布|画框|安全框|图层|选中|所选|排版/.test(t)&&!/主体居中|人脸居中|跟踪|跟随/.test(t))hits.push({index:0,op:'midX'},{index:0,op:'midY'})
 if(!hits.length)return
 const mode:Mode=/安全框|安全区/.test(t)?'title':/最后(?:一个|选中|点选)?(?:的)?(?:图层|一层)|参考层/.test(t)?'last':/画布|画框|全屏范围|画面范围|对齐到画面/.test(t)?'frame':'selection'
 return {mode,ops:hits.sort((a,b)=>a.index-b.index).map(x=>x.op)}
}
