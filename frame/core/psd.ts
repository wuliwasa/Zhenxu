import type {Blend} from './looks'
export type LayerAsset={source:string;role:'image'|'layer';index:number}
export type LayerItem={name:string;index:number;group:string;groupKey?:string;x:number;y:number;w:number;h:number;opacity:number;blend:Blend;hidden:boolean;mask:boolean;clipped:boolean;sourceText?:string;usable:boolean;note?:string}
export type LayerInfo={name:string;token:string;w:number;h:number;layers:LayerItem[];thumb?:string;warnings:string[];merged:boolean}
export type LayerOptions={token:string;mode:'layers'|'image';ids:number[];reference:boolean;groups:boolean;seconds:number}
export type LayerResult={file:string;index:number;x:number;y:number;w:number;h:number}
