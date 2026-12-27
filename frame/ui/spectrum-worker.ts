import {Plotter,type Plot} from '../core/spectrum-plot'
const plotter=new Plotter()
self.onmessage=({data}:MessageEvent<Plot>)=>{
  try{
    const sheet=plotter.render(data)
    self.postMessage({sheet,version:data.version})
  }catch(e){self.postMessage({version:data.version,error:String((e as Error).message||e)})}
}
