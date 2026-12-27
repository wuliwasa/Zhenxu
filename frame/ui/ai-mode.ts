import {clock} from './clock'
import {set,state} from './store'

export function leaveFocus(){
 clock.stop()
 set({aiMode:undefined,focusOnOpen:false,menu:undefined})
}
export function enterFocus(){
 if(!state.snap)return
 clock.stop()
 set({aiMode:'focus',toast:undefined,source:undefined,unfold:undefined,focus:[],draft:undefined,menu:undefined,solo:[],channel:undefined,opticPick:undefined,layers:undefined})
}
export function enterSeries(){
 if(!state.snap)set({aiMode:'series',toast:undefined,menu:undefined})
}
