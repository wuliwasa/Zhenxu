"""Offline point/box matte inference. SAM 2.1 image graphs execute locally.
Subject propagation is a separate optical flow tracker. No network access.
Stdin/stdout use length-bounded image payloads, or a raw mask stream for a job.
"""
import os, sys, json, math, tempfile, base64, time
from pathlib import Path
from zx_models import model_file
import numpy as np
import cv2 as cv
cv.setNumThreads(max(1,min(4,(os.cpu_count() or 4)//3)))
cv.ocl.setUseOpenCL(False)
cv.setRNGSeed(9237)
def open_model(file):
    import onnxruntime as ort
    args=ort.SessionOptions()
    args.intra_op_num_threads=max(1,min(8,(os.cpu_count() or 4)//2))
    args.inter_op_num_threads=1
    args.add_session_config_entry('session.intra_op.allow_spinning','0')
    args.add_session_config_entry('session.inter_op.allow_spinning','0')
    args.log_severity_level=3
    return ort.InferenceSession(str(model_file('cutout','segment/'+file+'.onnx')),sess_options=args,providers=['CPUExecutionProvider'])

MEAN=np.float32([.485,.456,.406])
STD=np.float32([.229,.224,.225])
def rectangle(z):
    x,y,w,h=cv.boundingRect(z)
    return (x,y,w,h)

class Network:
    def __init__(self):
        self.image=open_model('vision_encoder')
        self.decode=open_model('prompt_encoder_mask_decoder')
    def features(self,rgb):
        data=cv.resize(rgb,(1024,1024),interpolation=cv.INTER_LINEAR)
        normal=(data.astype(np.float32)*np.float32(1/255)-MEAN)/STD
        emb=self.image.run(None,{'pixel_values':np.ascontiguousarray(normal.transpose(2,0,1)[None])})
        return {'image_embeddings.'+str(i):x for i,x in enumerate(emb)}
    def predict(self,emb,points,box):
        # The ONNX exporter accepts empty box and point axes independently.
        spots=np.array([[q[0]*1024,q[1]*1024] for q in points],np.float32).reshape((1,1,len(points),2))
        types=np.array([q[2] for q in points],np.int64).reshape((1,1,len(points)))
        if box:
            x,y,w,h=box
            boxes=np.array([[[x,y,x+w,y+h]]],np.float32)*1024
        else:
            boxes=np.empty((1,0,4),np.float32)
        scores,logits,det=self.decode.run(None,{**emb,'input_points':spots,'input_labels':types,'input_boxes':boxes})
        masks=logits[0,0]
        conf=np.nan_to_num(scores[0,0],nan=0).clip(0,1)
        weight=conf.copy()
        for i,raw in enumerate(masks):
            z=(raw>0).astype(np.uint8)
            if not cv.countNonZero(z):weight[i]-=2
            for u,v,kind in points:
                xx,yy=min(255,int(u*256)),min(255,int(v*256))
                if z[yy,xx]!=kind:weight[i]-=1.3
            if box:
                left,top,bw,bh=box
                x,y,w,h=rectangle(z)
                ix=max(0,min(x+w,(left+bw)*256)-max(x,left*256))
                iy=max(0,min(y+h,(top+bh)*256)-max(y,top*256))
                ratio=ix*iy/max(1.,w*h+bw*bh*65536-ix*iy)
                outside=1-ix*iy/max(w*h,1)
                weight[i]+=ratio*.5-outside*.28
        return masks,conf,weight,float(det.flat[0])
_network=None
def network():
    global _network
    if _network is None:_network=Network()
    return _network

def smoothstep(x):
    v=x.clip(0.,1.)
    return v*v*(3.-2.*v)

def guided(guide,matte,radius=3,eps=.002):
    # Edge-directed local linear smoothing in original image space.
    k=(radius*2+1,radius*2+1)
    average=lambda a:cv.boxFilter(a,-1,k,normalize=True)
    mx=average(guide);my=average(matte)
    c=(average(guide*matte)-mx*my)/(average(guide*guide)-mx*mx+eps)
    b=my-c*mx
    return (average(c)*guide+average(b)).clip(0.,1.)

def edge(image,raw,smooth):
    h,w=image.shape[:2]
    alpha=cv.resize(raw,(w,h),interpolation=cv.INTER_LINEAR)
    alpha=smoothstep(.5+alpha*.20)
    if smooth>.01:
        gray=cv.cvtColor(image,cv.COLOR_RGB2GRAY).astype(np.float32)/255.
        fine=guided(gray,alpha,max(2,round(max(h,w)/210)),.0018)
        alpha=smoothstep((alpha*(1.-smooth)+fine*smooth)*1.14-.07)
    return alpha

def paint(alpha,strokes):
    if not strokes:return alpha
    h,w=alpha.shape
    z=(alpha*255+.5).astype(np.uint8)
    for pen in strokes:
        radius=max(1,round(pen['radius']*min(h,w)))
        line=np.rint((np.asarray(pen['line'])*np.array([w,h])-.5)).astype(np.int32)
        color=255 if pen['keep'] else 0
        if len(line)>1:cv.polylines(z,[line],False,color,radius*2,lineType=cv.LINE_AA)
        for point in (line[0],line[-1]):
            cv.circle(z,tuple(point),radius,color,-1,lineType=cv.LINE_AA)
    return z.astype(np.float32)/255.

def init_mask(frame,seed,smooth,emb=None):
    points=seed['points']
    box=seed.get('box')
    strokes=seed['strokes']
    conf=[];candidates=[];chosen=None
    if seed.get('empty'): return np.zeros(frame.shape[:2],np.float32),conf,candidates,chosen
    if box or any(pt[2]==1 for pt in points):
        model=network()
        raw,conf,rank,presence=model.predict(emb if emb is not None else model.features(frame),points,box)
        chosen=int(seed['choice']) if seed.get('choice') is not None else int(np.argmax(rank))
        alpha=edge(frame,raw[chosen],smooth)
        candidates=[(m>0).astype(np.uint8)*255 for m in raw]
        conf=[round(float(t),4) for t in conf]
    else:
        alpha=np.zeros(frame.shape[:2],np.float32)
    alpha=paint(alpha,strokes)
    return alpha,conf,candidates,chosen

def finish(alpha,cfg,preview=False):
    z=(alpha.clip(0.,1.)*255+.5).astype(np.uint8)
    n=cfg['margin']
    if n:
        d=abs(n)*2+1
        kernel=cv.getStructuringElement(cv.MORPH_ELLIPSE,(d,d))
        z=(cv.dilate if n>0 else cv.erode)(z,kernel)
    if cfg.get('feather',0)>.05:
        z=cv.GaussianBlur(z,(0,0),float(cfg['feather']))
    return 255-z if cfg['invert'] else z

def png(data):
    ok,buf=cv.imencode('.png',data,[cv.IMWRITE_PNG_COMPRESSION,2])
    if not ok:raise ValueError('mask encode failed')
    return 'data:image/png;base64,'+base64.b64encode(buf).decode('ascii')

def preview():
    # Preload the two graphs as the host reads the first plate. If the model
    # is unavailable, brush-only edits still work and point requests report it.
    try: network()
    except Exception: pass
    source=sys.stdin.buffer
    current=None
    rgb=None;embedding=None
    while True:
        line=source.readline(4_000_000)
        if not line:break
        try:
            cfg=json.loads(line)
            if cfg['size']:
                w,h=cfg['w'],cfg['h']
                assert 16<=w<=1536 and 16<=h<=1536 and cfg['size']==w*h*3
                data=source.read(cfg['size'])
                if len(data)!=cfg['size']:break
                rgb=np.frombuffer(data,np.uint8).reshape(h,w,3)
                current=cfg['key'];embedding=None
            if current!=cfg['key'] or rgb is None:raise ValueError('missing source')
            if cfg.get('warm'):
                if embedding is None:embedding=network().features(rgb)
                print('{"warm":true}',flush=True)
                continue
            seed=cfg['seed']
            if embedding is None and not seed.get('empty') and (seed.get('box') or any(v[2] for v in seed['points'])):
                embedding=network().features(rgb)
            alpha,scores,candidates,chosen=init_mask(rgb,seed,cfg['smooth'],embedding)
            z=finish(alpha,cfg,True)
            pct=float(z.mean())/255.
            views=[png(cv.resize(z0,(112,max(18,min(130,round(h*112/w)))),interpolation=cv.INTER_AREA)) for z0 in candidates]
            result=None
            t=cfg.get('treatment')
            if t and t['op']!='isolate':
                from treatment import spatial
                effect=spatial(rgb,z,t)
                result=png(cv.cvtColor(effect,cv.COLOR_RGB2BGR))
            print(json.dumps(dict(url=png(z),result=result,coverage=pct,scores=scores,views=views,chosen=chosen,score=scores[chosen] if chosen is not None else None)),flush=True)
        except Exception as exc:
            print(json.dumps(dict(error=str(exc)[:450])),flush=True)

def work_image(rgb,target=540):
    h,w=rgb.shape[:2]
    k=min(1.,target/max(h,w))
    u,v=max(32,round(w*k)),max(32,round(h*k))
    small=cv.resize(rgb,(u,v),interpolation=cv.INTER_AREA)
    return small,cv.cvtColor(small,cv.COLOR_RGB2GRAY)

def hull(alpha,threshold=.46):
    return (alpha>threshold).astype(np.uint8)*255

def midpoint(mask):
    # A far interior point produces a more stable prompt than the center of a
    # bounding box, which may be outside the object or inside a hole.
    u=cv.copyMakeBorder(mask,1,1,1,1,cv.BORDER_CONSTANT,value=0)
    dist=cv.distanceTransform(u,cv.DIST_L2,3)
    loc=cv.minMaxLoc(dist)[3]
    return ((loc[0]-.5)/mask.shape[1],(loc[1]-.5)/mask.shape[0],1)

def rescan(rgb,alpha,smooth):
    mask=hull(alpha)
    x,y,w,h=rectangle(mask)
    W,H=mask.shape[1],mask.shape[0]
    if min(w,h)<4:return alpha,False
    x1,y1=max(0,x-w*.04),max(0,y-h*.04)
    x2,y2=min(W,x+w*1.04),min(H,y+h*1.04)
    box=[x1/W,y1/H,(x2-x1)/W,(y2-y1)/H]
    net=network()
    items,scores,rank,presence=net.predict(net.features(rgb),[midpoint(mask)],box)
    if presence<-.5:return alpha,False
    old=cv.resize(mask,(256,256),interpolation=cv.INTER_AREA)>127
    best=-1.;picked=None
    for i,raw in enumerate(items):
        new=raw>0
        overlap=np.count_nonzero(old&new)/max(np.count_nonzero(old|new),1)
        value=.78*overlap+.22*float(scores[i])
        if value>best and overlap>.44 and scores[i]>.18:
            best=value;picked=i
    if picked is None:return alpha,False
    fresh=edge(rgb,items[picked],smooth)
    # Adapt the boundary strongly but retain a portion of the old subpixel edge.
    return (fresh*.86+alpha*.14),best>.56

def affine(then,now,mask):
    # Anchor the dense warp to a robust foreground motion estimate. This avoids
    # losing textureless interiors on fast moves and camera reframing.
    identity=np.array([[1.,0.,0.],[0.,1.,0.]],np.float32)
    pts=cv.goodFeaturesToTrack(then,90,.009,5,mask=mask,blockSize=5)
    if pts is None or len(pts)<3:return identity,0
    opts=dict(winSize=(19,19),maxLevel=3,criteria=(cv.TERM_CRITERIA_EPS|cv.TERM_CRITERIA_COUNT,22,.02))
    q,ok,err=cv.calcOpticalFlowPyrLK(then,now,pts,None,**opts)
    rev,ok2,e=cv.calcOpticalFlowPyrLK(now,then,q,None,**opts)
    use=ok.ravel().astype(bool)&ok2.ravel().astype(bool)&(np.linalg.norm(pts-rev,axis=2).ravel()<2)&(err.ravel()<35)
    if np.count_nonzero(use)<3:return identity,0
    matrix,inliers=cv.estimateAffinePartial2D(pts[use],q[use],method=cv.RANSAC,ransacReprojThreshold=2.2,maxIters=300,confidence=.98,refineIters=6)
    if matrix is None or inliers is None or inliers.sum()<3:return identity,0
    scale=math.hypot(matrix[0,0],matrix[0,1])
    if not (.74<scale<1.35) or abs(matrix[0,1])>.5 or abs(matrix[0,2])>now.shape[1]*.64 or abs(matrix[1,2])>now.shape[0]*.64:
        return identity,0
    return matrix.astype(np.float32),int(inliers.sum())

class Tracker:
    def __init__(self,rgb,alpha,cfg,seed):
        self.cfg=cfg
        self.smooth=cfg['smooth']
        self.h,self.w=alpha.shape
        self.alpha=alpha
        self.explicit=bool(seed.get('empty'))
        self.lost=False
        self.count=0
        self.rate={'flow':0,'adaptive':16,'detail':6,'frame':1}[cfg['mode']] if seed.get('box') or any(q[2] for q in seed['points']) else 0
        self.small,self.gray=work_image(rgb)
        v,u=self.gray.shape
        self.u=u;self.v=v
        self.convert=np.float32([self.w/u,self.h/v])
        self.scaleMap=np.float32([[1.,self.convert[0]/self.convert[1],self.convert[0]],[self.convert[1]/self.convert[0],1.,self.convert[1]]])
        self.grid=np.dstack(np.meshgrid(np.arange(self.w,dtype=np.float32),np.arange(self.h,dtype=np.float32)))
        self.flow=cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_FAST)
        self.flow.setFinestScale(1)
        self.flow.setUseSpatialPropagation(True)
        self.area=max(1,cv.countNonZero(hull(alpha)))
        self.paintLock=None
        if seed['strokes'] and self.rate:
            self.paintLock=paint(np.full_like(alpha,.5),seed['strokes'])-.5
    def disappear(self,why):
        self.lost=True
        self.alpha=np.zeros_like(self.alpha)
        return self.alpha,why
    def step(self,rgb):
        self.count+=1
        if self.explicit:return self.alpha,None
        if self.lost:return self.alpha,'lost'
        small,gray=work_image(rgb)
        mask=cv.resize(hull(self.alpha),(self.u,self.v),interpolation=cv.INTER_NEAREST)
        if cv.countNonZero(mask)<3:return self.disappear('lost')
        area0=cv.countNonZero(hull(self.alpha))
        transform,inliers=affine(self.gray,gray,mask)
        prev=cv.warpAffine(self.gray,transform,(self.u,self.v),flags=cv.INTER_LINEAR,borderMode=cv.BORDER_REPLICATE)
        # The flow points from each current pixel to its previous location.
        flow=self.flow.calc(gray,prev,None)
        old=cv.warpAffine(self.alpha,transform*self.scaleMap,(self.w,self.h))
        field=cv.resize(flow,(self.w,self.h),interpolation=cv.INTER_LINEAR)*self.convert+self.grid
        estimate=cv.remap(old,field,None,cv.INTER_LINEAR,borderMode=cv.BORDER_CONSTANT)
        core=hull(cv.resize(estimate,(self.u,self.v)),.63)
        if cv.countNonZero(core)<3:return self.disappear('lost')
        before=cv.warpAffine(self.small,transform,(self.u,self.v),borderMode=cv.BORDER_REPLICATE)
        yy,xx=np.mgrid[:self.v,:self.u].astype(np.float32)
        aligned=cv.remap(before,xx+flow[:,:,0],yy+flow[:,:,1],cv.INTER_LINEAR,borderMode=cv.BORDER_REPLICATE)
        diff=cv.absdiff(small,aligned)
        err=float(np.mean(cv.mean(diff,mask=core)[:3]))
        global_err=float(np.mean(cv.mean(diff)[:3]))
        if global_err>52 and err>52 and inliers<5:
            return self.disappear('cut')
        if err>80 and inliers<4:
            return self.disappear('lost')
        issue='unstable' if err>32 or global_err>44 or (err>16 and inliers<3) else None
        if self.smooth>.01:
            luma=cv.cvtColor(rgb,cv.COLOR_RGB2GRAY).astype(np.float32)/255.
            fine=guided(luma,estimate,max(2,round(max(self.h,self.w)/320)),.0009)
            estimate+=self.smooth*(fine-estimate)
        estimate=smoothstep(estimate*1.12-.06)
        if self.paintLock is not None:
            warped=cv.warpAffine(self.paintLock,transform*self.scaleMap,(self.w,self.h))
            self.paintLock=cv.remap(warped,field,None,cv.INTER_LINEAR,borderMode=cv.BORDER_CONSTANT)
        if self.rate and (self.count%self.rate==0 or (issue and self.count%5==0)):
            estimate,ok=rescan(rgb,estimate,self.smooth)
            if not ok:issue='weak'
            if self.paintLock is not None:
                lock=(self.paintLock*2).clip(-1.,1.)
                estimate=estimate*(1.-np.abs(lock))+np.maximum(lock,0)
        area1=cv.countNonZero(hull(estimate))
        if area1<max(3,min(self.area*.015,50)):return self.disappear('lost')
        if area1<.64*area0 or area1>1.58*area0:issue='unstable'
        self.alpha=estimate;self.small=small;self.gray=gray
        return estimate,issue

class Output:
    def __init__(self,cfg):
        self.cfg=cfg
        self.count=cfg['count']
        self.total=self.maximum=0.
        self.found=self.i=0
        self.weak=[]
        self.last=time.monotonic()
    def ping(self,stage=None,index=None):
        now=time.monotonic()
        if self.i!=self.count and self.i>2 and now-self.last<.22:return
        if self.i<=2 and stage and now-self.last<.7:return
        self.last=now
        result=dict(frame=self.i,stage=stage,position=index,maximum=self.maximum,average=self.total/max(self.i,1),found=self.found)
        if self.i==self.count:result['weak']=self.weak
        print(json.dumps(result),file=sys.stderr,flush=True)
    def send(self,idx,z,issue):
        assert self.i==idx
        coverage=float(z.mean())/255.
        if self.cfg['invert']:coverage=1.-coverage
        if coverage>.00005:self.found+=1
        self.total+=coverage;self.maximum=max(self.maximum,coverage)
        sys.stdout.buffer.write(z.tobytes())
        if issue:
            if self.weak and self.weak[-1]['end']==idx and (issue==self.weak[-1]['reason'] or issue=='lost' and self.weak[-1]['reason']=='cut'):
                self.weak[-1]['end']=idx+1
            elif len(self.weak)<200:
                self.weak.append(dict(f=idx,end=idx+1,reason=issue))
        self.i+=1
        self.ping()

class Pending:
    """Spool only frames that have a later, closer reference.
    Replay them backwards one frame at a time, then emit masks chronologically.
    Raw fixed-size records bound resident memory independently of clip length."""
    def __init__(self,w,h):
        self.file=tempfile.TemporaryFile(dir='.')
        self.shape=(h,w,3)
        self.area=w*h
        self.count=0
        self.mix={}
    def close(self):self.file.close()
    def put(self,i,rgb,mix=None):
        if not self.count:self.start=i
        assert i==self.start+self.count
        self.file.seek(self.count*self.area*3)
        self.file.write(rgb.tobytes())
        if mix is not None:self.mix[self.count]=mix
        self.count+=1
    def finish(self,anchor,cfg,out):
        if not self.count:return
        problems={}
        for j in reversed(range(self.count)):
            self.file.seek(j*self.area*3)
            raw=self.file.read(self.area*3)
            rgb=np.frombuffer(raw,np.uint8).reshape(self.shape)
            alpha,warning=anchor.step(rgb)
            if j in self.mix:
                local,error=self.mix[j]
                if not warning and not error:
                    weight=(j+1)/(len(self.mix)+1)
                    alpha=smoothstep(local*(1.-weight)+alpha*weight)
                elif warning and not error:
                    alpha=local
                    warning=None
            if warning:problems[j]=warning
            self.file.seek(j*self.area*3)
            self.file.write(finish(alpha,cfg).tobytes())
            if j%4==0:out.ping('back',self.start+j)
        for j in range(self.count):
            self.file.seek(j*self.area*3)
            z=np.frombuffer(self.file.read(self.area),np.uint8)
            out.send(self.start+j,z,problems.get(j))
        self.count=0
        self.mix.clear()
        self.file.seek(0);self.file.truncate()

def backwards(i,keys,index,tracker,seed):
    if not tracker:return True
    if tracker.explicit or not seed or seed.get('empty'):return False
    # A recovered anchor can only replace the exact interval that was missing.
    # In particular its reverse pass may not overwrite a successful first pass.
    prev=keys[index-1]
    if 'lo' in seed:return i>=seed['lo']
    if 'hi' in prev:return i>=prev['hi']
    return seed['f']-i<=i-prev['f']+3

def run(cfg):
    w,h,count=cfg['w'],cfg['h'],cfg['count']
    assert 16<=w<=1536 and 16<=h<=1536 and count>0
    out=Output(cfg)
    pending=Pending(w,h)
    keys=cfg['keys'];index=0;tracker=None
    try:
        for i in range(count):
            data=sys.stdin.buffer.read(w*h*3)
            if len(data)!=w*h*3:raise EOFError('Incomplete input frame '+str(i))
            rgb=np.frombuffer(data,np.uint8).reshape(h,w,3)
            seed=keys[index] if index<len(keys) else None
            if seed and seed['f']==i:
                out.ping('seed',i)
                alpha,scores,_,chosen=init_mask(rgb,seed,cfg['smooth'])
                warning=None if chosen is None or scores[chosen]>=.45 else 'weak'
                if not seed.get('empty') and not cv.countNonZero(hull(alpha)):warning='lost'
                if pending.count:pending.finish(Tracker(rgb,alpha,cfg,seed),cfg,out)
                tracker=Tracker(rgb,alpha,cfg,seed)
                index+=1
            elif backwards(i,keys,index,tracker,seed):
                mix=None
                if tracker and pending.count<4 and 'lo' not in seed and 'hi' not in keys[index-1]:
                    mix=tracker.step(rgb)
                pending.put(i,rgb,mix)
                if i%4==0:out.ping('read',i)
                continue
            else:
                alpha,warning=tracker.step(rgb)
            out.send(i,finish(alpha,cfg),warning)
        assert out.i==count and index==len(keys)
        sys.stdout.buffer.flush()
    finally:
        pending.close()

# The language model's location is an approximate hint. Generate independently
# reproducible masks, then return candidate crops for on-device visual review.
def candidates(cfg):
    w,h=cfg['w'],cfg['h']
    assert 16<=w<=1536 and 16<=h<=1536
    data=sys.stdin.buffer.read(w*h*3)
    rgb=np.frombuffer(data,np.uint8).reshape(h,w,3)
    net=network();emb=net.features(rgb)
    hint=cfg.get('hint') or {}
    box=hint.get('box')
    target=hint.get('points') or []
    pos=target[0][:2] if target else [.5,.5]
    proposals=[]
    small=cv.resize(rgb,(256,256),interpolation=cv.INTER_AREA)
    gray=cv.cvtColor(small,cv.COLOR_RGB2GRAY)
    hsv=cv.cvtColor(small,cv.COLOR_RGB2HSV)
    hue,sat,val=cv.split(hsv)
    color=cfg.get('color')
    colors={'red':(hue<=10)|(hue>=171),'orange':(hue>=6)&(hue<=21),'yellow':(hue>=14)&(hue<=36),'green':(hue>=35)&(hue<=90),'blue':(hue>=91)&(hue<=131),'purple':(hue>=127)&(hue<=160),'pink':(hue>=146)&(hue<=179)}
    like=None
    if color in colors:like=(colors[color]&(sat>48)&(val>46)).astype(np.uint8)
    elif color=='white':like=((sat<61)&(val>164)).astype(np.uint8)
    elif color=='black':like=(val<72).astype(np.uint8)
    def offer(points,rect=None):
        raw,scores,rank,presence=net.predict(emb,points,rect)
        if presence<-.5:return
        for i,m0 in enumerate(raw):
            mask=(m0>0).astype(np.uint8)
            area=cv.countNonZero(mask)
            if area<48 or area>63500 or scores[i]<.34:continue
            if points and not mask[min(255,int(points[0][1]*256)),min(255,int(points[0][0]*256))]:continue
            x,y,bw,bh=rectangle(mask)
            if min(bw,bh)<5:continue
            center=[(x+.5*bw)/256,(y+.5*bh)/256]
            dx,dy=center[0]-pos[0],center[1]-pos[1]
            dist=math.hypot(dx,dy)
            tabs=(x<=2)+(y<=2)+(x+bw>=254)+(y+bh>=254)
            hueRatio=float(cv.mean(like,mask=mask)[0]) if like is not None else 0.
            active=mask*255
            contours,_=cv.findContours(active,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)
            largest=max(contours,key=cv.contourArea)
            trueContour=largest.astype(np.float32)*np.float32([w/256.,h/256.])
            perimeter=cv.arcLength(trueContour,True)
            compact=min(1.,4*math.pi*cv.contourArea(trueContour)/max(1.,perimeter*perimeter))
            if box:
                left,top,ww,hh=box
                u=max(0,min(left+ww,(x+bw)/256)-max(left,x/256))
                v=max(0,min(top+hh,(y+bh)/256)-max(top,y/256))
                iou=u*v/max(1e-6,ww*hh+bw*bh/65536.-u*v)
            else:iou=0.
            if cfg.get('round'):
                ratio=min(w*bw/(h*bh),h*bh/(w*bw))
                shape=.6*compact+.4*ratio
            else:shape=0.
            grade=float(scores[i])*.48+.23*math.exp(-dist*3)+iou*.37+hueRatio*.48+shape*.34-max(0,tabs-1)*.09
            if cfg.get('side')=='left':grade-=.24*center[0]
            if cfg.get('side')=='right':grade+=.24*center[0]
            if like is not None and hueRatio<.04:grade-=.22
            seed=dict(points=points,strokes=[],choice=i)
            if rect:seed['box']=rect
            record=dict(seed=seed,rank=round(grade,4),score=round(float(scores[i]),4),area=round(area/65536,4),x=round(center[0],4),y=round(center[1],4),color=round(hueRatio,4),shape=round(shape,4))
            for k,(other,code) in enumerate(proposals):
                inter=cv.countNonZero(cv.bitwise_and(mask,other))
                if inter>.87*(area+cv.countNonZero(other)-inter):
                    if grade>code['rank']:proposals[k]=(mask,record)
                    break
            else:proposals.append((mask,record))
    if box:
        offer(target,box)
        offer([],box)
    probes=[]
    if target:probes.append(pos)
    if like is not None:
        closed=cv.morphologyEx(like,cv.MORPH_CLOSE,np.ones((3,3),np.uint8))
        count,labs,stats,ctr=cv.connectedComponentsWithStats(closed,8)
        for idx in sorted(range(1,count),key=lambda k:-int(stats[k,cv.CC_STAT_AREA]))[:4]:
            if stats[idx,cv.CC_STAT_AREA]>=54:probes.append(midpoint((labs==idx).astype(np.uint8))[:2])
    if box:
        for x in (.3,.7):
            for y in (.3,.7):probes.append([box[0]+x*box[2],box[1]+y*box[3]])
    # Probe high-contrast islands before the spatial grid. Even a misplaced hint
    # can be corrected by the independent masks from elsewhere in the image.
    lines=cv.Canny(gray,54,138)
    contours,_=cv.findContours(cv.morphologyEx(lines,cv.MORPH_CLOSE,np.ones((3,3),np.uint8)),cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)
    for contour in sorted(contours,key=cv.contourArea,reverse=True)[:5]:
        if cv.contourArea(contour)<80:continue
        m=cv.drawContours(np.zeros_like(gray),[contour],-1,255,cv.FILLED)
        probes.append(midpoint(m)[:2])
    for i in range(4):
        for j in range(5):
            probes.append([(j+.5)/5,(i+.5)/4])
    used=[]
    for x,y in probes:
        if any(math.hypot(u-x,v-y)<.038 for u,v in used):continue
        used.append((x,y))
        offer([[float(x),float(y),1]])
    final=[]
    for mask,code in sorted(proposals,key=lambda p:-p[1]['rank'])[:7]:
        x,y,bw,bh=rectangle(mask)
        scale=min(1.,max(256./max(w,h),196./max(bw*w/256,bh*h/256)))
        left=max(0,int((x-bw*.08)*w/256));top=max(0,int((y-bh*.08)*h/256))
        right=min(w,math.ceil((x+bw*1.08)*w/256));bottom=min(h,math.ceil((y+bh*1.08)*h/256))
        patch=rgb[top:bottom,left:right].copy()
        alpha=cv.resize(mask,(w,h),interpolation=cv.INTER_NEAREST)[top:bottom,left:right]
        patch[alpha==0]=[56,60,65]
        width=max(16,int(patch.shape[1]*scale));height=max(16,int(patch.shape[0]*scale))
        patch=cv.resize(patch,(width,height),interpolation=cv.INTER_AREA)
        code['jpg']=base64.b64encode(cv.imencode('.jpg',cv.cvtColor(patch,cv.COLOR_RGB2BGR),[cv.IMWRITE_JPEG_QUALITY,92])[1]).decode('ascii')
        final.append(code)
    print(json.dumps(final,allow_nan=False),flush=True)

def search_match(reference,matte,frame):
    """Compare only the marked subject, not the surrounding scene. Reject near-ties."""
    h,w=frame.shape[:2]
    x,y,bw,bh=rectangle(matte)
    if min(bw,bh)<8 or bw*bh>w*h*.72:return None
    px=reference[y:y+bh,x:x+bw]
    alpha=matte[y:y+bh,x:x+bw]
    if cv.countNonZero(alpha)<85:return None
    # Sparse and featureless patches cannot be located safely without a silhouette.
    core=cv.erode(alpha,np.ones((3,3),np.uint8))
    if cv.countNonZero(core)<48:return None
    proposals=[]
    for scale in (1.,.83,1.19):
        a,b=round(bw*scale),round(bh*scale)
        if a>w-2 or b>h-2:continue
        shape=cv.resize(alpha,(a,b),interpolation=cv.INTER_NEAREST)
        soft=cv.resize(core,(a,b),interpolation=cv.INTER_NEAREST)
        crop=cv.resize(px,(a,b))
        scores=cv.matchTemplate(frame,crop,cv.TM_SQDIFF,mask=soft.copy())
        # An absolute error, independent of patch scale and brightness.
        rms=np.sqrt(np.maximum(0.,scores)/(max(1,cv.countNonZero(soft))*3.))
        best,_,at,_=cv.minMaxLoc(rms)
        if not math.isfinite(best) or best>32:continue
        u,v=at
        if u==0 or v==0 or u+a>=w or v+b>=h:continue
        rms[max(v-b//2,0):v+b//2+1,max(u-a//2,0):u+a//2+1]=np.inf
        second=cv.minMaxLoc(rms)[0]
        if second<best+max(7.,best*.38):continue
        proposal=np.zeros((h,w),np.uint8)
        proposal[v:v+b,u:u+a]=shape
        outline=expand_border(proposal)
        boundary=cv.bitwise_and(proposal,255-cv.erode(proposal,np.ones((5,5),np.uint8)))
        contrast=np.linalg.norm(np.array(cv.mean(frame,mask=outline)[:3])-np.array(cv.mean(frame,mask=boundary)[:3]))
        if contrast<23 and best>8:continue
        proposals.append((best+abs(scale-1.)*15.-min(160.,contrast)*.045,proposal))
    if not proposals:return None
    return min(proposals,key=lambda k:k[0])

def expand_border(mask):
    return cv.bitwise_and(cv.dilate(mask,np.ones((9,9),np.uint8)),255-mask)

def recover(cfg):
    w,h=cfg['w'],cfg['h']
    assert 16<=w<=1536 and 16<=h<=1536 and 0<len(cfg['frames'])<=8
    def read(n):
        return np.frombuffer(sys.stdin.buffer.read(w*h*n),np.uint8).reshape((h,w,n) if n>1 else (h,w))
    reference=read(3)
    mask=read(1)
    if cfg.get('invert'):mask=255-mask
    ref,_=work_image(reference,384)
    v,u=ref.shape[:2]
    m=cv.threshold(cv.resize(mask,(u,v),interpolation=cv.INTER_AREA),127,255,cv.THRESH_BINARY)[1]
    proposed=[]
    for position in cfg['frames']:
        frame=read(3)
        small,_=work_image(frame,384)
        match=search_match(ref,m,small)
        if match is not None:
            score,target=match
            proposed.append((score,position,target,frame))
    if not proposed:return
    # A visual match must also survive an independent, full-resolution mask fit.
    for score,index,target,frame in sorted(proposed,key=lambda row:row[0])[:2]:
        x,y,a,b=rectangle(target)
        x0,y0=max(0,x-a*.06),max(0,y-b*.06)
        x1,y1=min(u,x+a*1.06),min(v,y+b*1.06)
        box=[x0/u,y0/v,(x1-x0)/u,(y1-y0)/v]
        points=[midpoint(target)]
        net=network()
        data,confidence,_,presence=net.predict(net.features(frame),points,box)
        if presence<-.4:continue
        region=cv.resize(target,(256,256),interpolation=cv.INTER_AREA)>127
        fits=[]
        for i,raw in enumerate(data):
            full=raw>0
            overlap=np.count_nonzero(full&region)/max(np.count_nonzero(full|region),1)
            if overlap>=.76 and confidence[i]>=.62:
                fits.append((overlap+.18*float(confidence[i]),i))
        if fits:
            return dict(f=index,box=box,points=points,choice=max(fits)[1],strokes=[],automatic=True)
    return None

def join_masks(begin,end,count):
    """Every FFV1 packet is intra-only. Keep all original timestamps and all
    original bytes outside the replacement window, regardless of clip length."""
    import av
    assert 0<=begin<end<=count
    opts={'protocol_whitelist':'file'}
    with av.open('../mask.nut',options=opts) as current, av.open('mask.nut',options=opts) as patch, av.open('joined.nut',mode='w',format='nut') as out:
        v=current.streams.video[0]
        u=patch.streams.video[0]
        for stream in (v,u):
            assert stream.codec_context.name=='ffv1'
        assert (v.width,v.height,v.codec_context.extradata)==(u.width,u.height,u.codec_context.extradata)
        dst=out.add_stream_from_template(v)
        dst.time_base=v.time_base
        changes=iter(k for k in patch.demux(u) if k.size)
        position=0
        for original in current.demux(v):
            if not original.size:continue
            data=next(changes) if begin<=position<end else original
            assert original.is_keyframe and data.is_keyframe and original.pts is not None
            data.pts=original.pts;data.dts=original.dts
            data.duration=original.duration
            data.time_base=original.time_base
            data.stream=dst
            out.mux(data)
            position+=1
        assert next(changes,None) is None and position==count

if __name__=='__main__':
    if sys.argv[1]=='preview':preview()
    elif sys.argv[1]=='join':
        join_masks(*(int(n) for n in sys.argv[2:5]))
    elif sys.argv[1]=='recover':
        print(json.dumps(recover(json.loads(sys.argv[2]))))
    elif sys.argv[1]=='candidates':candidates(json.loads(sys.argv[2]))
    else:
        with open('seed.json',encoding='utf-8') as source:
            run(json.load(source))
