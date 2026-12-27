"""Tracked selections, selective effects and conservative temporal clean plates.

Only accepts raw RGBA on stdin and the fixed local mask.nut in the private job
directory. RAM is bounded independently of shot length. A single-frame preview
uses the identical spatial code, with temporal references available on render.
"""
import sys, json, math, time, tempfile, os
import cv2 as cv
import numpy as np
cv.setNumThreads(4)
cv.ocl.setUseOpenCL(False)
cv.setRNGSeed(9472)

def size(image, long_edge):
    h,w=image.shape[:2]
    r=min(1,long_edge/max(w,h))
    return max(1,round(w*r)),max(1,round(h*r))

def colors(t):
    return tuple(bytes.fromhex(t['color'][1:]))

def expand(matte,r):
    if r<=0:return matte
    d=r*2+1
    return cv.dilate(matte,cv.getStructuringElement(cv.MORPH_ELLIPSE,(d,d)))

def merge(base,fx,matte):
    """Straight coverage; do not touch transparent pixels or unselected colors."""
    if len(fx.shape)==2:fx=cv.cvtColor(fx,cv.COLOR_GRAY2RGB)
    return cv.blendLinear(base,fx,(255-matte).astype(np.float32)/255.,matte.astype(np.float32)/255.)

def fast_blur(image,sigma):
    if sigma<.3:return image
    h,w=image.shape[:2]
    scale=min(1,4./sigma)
    a,b=max(1,round(w*scale)),max(1,round(h*scale))
    m=image if (a,b)==(w,h) else cv.resize(image,(a,b),interpolation=cv.INTER_AREA)
    g=cv.GaussianBlur(m,(0,0),sigma*scale,borderType=cv.BORDER_REPLICATE)
    return g if (a,b)==(w,h) else cv.resize(g,(w,h),interpolation=cv.INTER_LINEAR)

def defocus(rgb,mask,strength):
    """Normalized convolution prevents a sharp foreground bleeding into its background."""
    h,w=mask.shape
    sigma=max(1.,min(h,w)*(.004+.062*strength))
    a,b=size(rgb,min(1400,max(w,h)*min(1.,5/sigma)))
    layer=cv.merge((*cv.split(rgb),mask))
    if (a,b)!=(w,h):
        layer=cv.resize(layer,(a,b),interpolation=cv.INTER_AREA)
    z=layer.astype(np.float32)
    z[:,:,:3]*=z[:,:,3:4]/255.
    z=cv.GaussianBlur(z,(0,0),max(.3,sigma*a/w),borderType=cv.BORDER_REPLICATE)
    out=cv.convertScaleAbs(z[:,:,:3]*(255./np.maximum(z[:,:,3:4],.025)))
    return out if (a,b)==(w,h) else cv.resize(out,(w,h),interpolation=cv.INTER_LINEAR)

def rect(mask,pad=8):
    h,w=mask.shape
    x,y,u,v=cv.boundingRect(mask)
    return np.s_[max(0,y-pad):min(h,y+v+pad),max(0,x-pad):min(w,x+u+pad)]

def local_fill(rgb,unknown):
    if not cv.countNonZero(unknown):return rgb
    if cv.countNonZero(unknown)==unknown.size:return rgb
    h,w=unknown.shape
    a,b=size(unknown,1024)
    if (a,b)!=(w,h):
        z=cv.resize(unknown,(a,b),interpolation=cv.INTER_AREA)
        low=cv.resize(rgb,(a,b),interpolation=cv.INTER_AREA)
        out=cv.inpaint(low,cv.threshold(z,0,255,cv.THRESH_BINARY)[1],3.,cv.INPAINT_TELEA)
        full=cv.resize(out,(w,h),interpolation=cv.INTER_CUBIC)
        return cv.copyTo(full,unknown,rgb.copy())
    return cv.inpaint(rgb,unknown,3.,cv.INPAINT_TELEA)

def spatial(rgb,z,t):
    op=t['op']
    h,w=rgb.shape[:2]
    if (h,w)!=z.shape:z=cv.resize(z,(w,h),interpolation=cv.INTER_CUBIC)
    if op=='alpha':return cv.cvtColor(z,cv.COLOR_GRAY2RGB)
    if op=='isolate' or not cv.countNonZero(z):return rgb
    strength=t['power']/100.
    d=min(h,w)
    if op=='repair':
        return repair(rgb,z,t,())[0]
    if op=='blur':
        fx=defocus(rgb,z,strength)
    elif op=='mosaic':
        k=max(2,round((.01+.087*strength)*d))
        low=cv.resize(rgb,(max(1,round(w/k)),max(1,round(h/k))),interpolation=cv.INTER_AREA)
        fx=cv.resize(low,(w,h),interpolation=cv.INTER_NEAREST)
    elif op=='mute':
        fx=cv.cvtColor(rgb,cv.COLOR_RGB2GRAY)
        z=cv.convertScaleAbs(z,alpha=strength)
    elif op=='shade':
        fx=np.zeros_like(rgb)
        z=cv.convertScaleAbs(z,alpha=strength)
    elif op=='color':
        fx=np.full_like(rgb,colors(t))
        z=cv.convertScaleAbs(z,alpha=strength)
    elif op=='neon':
        r=max(1,round(d*(.001+.005*strength)))
        outside=expand(z,r)
        ring=cv.subtract(outside,z)
        glow=fast_blur(ring,max(.8,r*3.5))
        white=fast_blur(ring,max(.35,r*.48))
        rgb=merge(rgb,np.full_like(rgb,colors(t)),cv.addWeighted(ring,.86,glow,5.*strength,0.))
        return merge(rgb,np.full_like(rgb,255),cv.convertScaleAbs(white,alpha=strength*.6))
    else:raise ValueError('Unsupported treatment')
    return merge(rgb,fx,z)

def clearance(mask,t):
    radius=round(min(mask.shape)*.015*t['power']/100)
    solid=cv.threshold(mask,48,255,cv.THRESH_BINARY)[1]
    return expand(solid,radius)

class Guide:
    """Low-resolution motion model on background pixels only."""
    def __init__(self,rgb,z,ignore=False):
        h,w=rgb.shape[:2]
        self.w,self.h=size(rgb,784)
        self.fx=self.w/w
        self.fy=self.h/h
        small=cv.resize(rgb,(self.w,self.h),interpolation=cv.INTER_AREA)
        self.gray=cv.cvtColor(small,cv.COLOR_RGB2GRAY)
        m=cv.resize(z,(self.w,self.h),interpolation=cv.INTER_AREA)
        self.block=expand(cv.threshold(m,8,255,cv.THRESH_BINARY)[1],4)
        self.keep=255-self.block
        self.invalid=ignore
        self.pts=None
        self.scanned=False
    def features(self):
        if not self.scanned:
            self.pts=cv.goodFeaturesToTrack(self.gray,maxCorners=320,qualityLevel=.006,minDistance=8,mask=self.keep,blockSize=5)
            self.scanned=True
        return self.pts
    def register(self,other):
        # Candidate maps the current pixel to its corresponding reference point.
        # Validate on both the shared background and the target's local border.
        if other.invalid:return None
        w,h=self.w,self.h
        base=cv.bitwise_and(self.keep,other.keep)
        pixels=cv.countNonZero(base)
        threshold=max(120,.13*w*h)
        if pixels<threshold:return None
        y0,y1=self.gray,other.gray
        fixed=cv.absdiff(y0,y1)
        stable=cv.mean(fixed,mask=base)[0]
        ident=np.eye(2,3,dtype=np.float64)
        band=cv.bitwise_and(cv.dilate(self.block,np.ones((27,27),np.uint8)),self.keep)
        local=cv.bitwise_and(base,band)
        if stable<=.65 and (not cv.countNonZero(local) or cv.mean(fixed,mask=local)[0]<1.7):
            return ident
        pts=self.features()
        best=ident if stable<7 else None
        if pts is not None and len(pts)>=9:
            nxt,ok,error=cv.calcOpticalFlowPyrLK(y0,y1,pts,None,winSize=(25,25),maxLevel=3,
                    criteria=(cv.TERM_CRITERIA_EPS|cv.TERM_CRITERIA_COUNT,20,.03),minEigThreshold=5e-5)
            good=(ok.ravel()>0)&(error.ravel()<19)
            p,q=pts[good].reshape(-1,2),nxt[good].reshape(-1,2)
            x,y=np.rint(q).astype(int).T
            visible=(x>=0)&(x<w)&(y>=0)&(y<h)&(other.keep[y.clip(0,h-1),x.clip(0,w-1)]>0)
            p,q=p[visible],q[visible]
            if len(p)>=8:
                m,inliers=cv.estimateAffinePartial2D(p,q,method=cv.RANSAC,ransacReprojThreshold=1.8,maxIters=900,confidence=.995,refineIters=12)
                if m is not None and .72<np.linalg.det(m[:,:2])<1.38 and int(inliers.sum())>=max(8,len(p)*.55):
                    warped=cv.warpAffine(y1,m,(w,h),flags=cv.WARP_INVERSE_MAP|cv.INTER_LINEAR)
                    fav=cv.warpAffine(other.keep,m,(w,h),flags=cv.WARP_INVERSE_MAP|cv.INTER_NEAREST)
                    overlap=cv.bitwise_and(self.keep,fav)
                    if cv.countNonZero(overlap)>threshold:
                        err=cv.mean(cv.absdiff(y0,warped),mask=overlap)[0]
                        if err<min(12.,stable*.95):
                            best=m
        if best is None:return None
        warped=cv.warpAffine(y1,best,(w,h),flags=cv.WARP_INVERSE_MAP|cv.INTER_LINEAR)
        good=cv.warpAffine(other.keep,best,(w,h),flags=cv.WARP_INVERSE_MAP|cv.INTER_NEAREST)
        near=cv.bitwise_and(band,good)
        if cv.countNonZero(near)>=40 and cv.mean(cv.absdiff(warped,y0),mask=near)[0]>16:return None
        a=self.fx;b=self.fy
        m=best.copy()
        m[0,1]*=b/a;m[1,0]*=a/b
        m[0,2]/=a;m[1,2]/=b
        if np.all(np.abs(m[:,:2]-ident[:,:2])<.00045):
            m[:,:2]=ident[:,:2]
            if np.max(np.abs(m[:,2]-np.rint(m[:,2])))<.12:m[:,2]=np.rint(m[:,2])
        return m

def repair(rgb,matte,t,refs):
    remove=clearance(matte,t)
    total=cv.countNonZero(remove)
    if not total:return rgb,(0,0)
    if total>=.80*matte.size:raise ValueError('选区占画面八成以上，请缩小移除范围')
    ys,xs=rect(remove,max(24,round(min(matte.shape)*.065)))
    border=remove[ys,xs]
    left=border.copy()
    local=rgb[ys,xs].copy()
    h,w=left.shape
    for frame,exclude,affine in refs:
        if affine is None:continue
        m=affine.copy()
        m[:,2]+=m[:,:2]@np.array([xs.start,ys.start])
        invalid=cv.warpAffine(exclude,m,(w,h),flags=cv.WARP_INVERSE_MAP|cv.INTER_LINEAR,
               borderMode=cv.BORDER_CONSTANT,borderValue=255)
        ready=cv.bitwise_and(left,cv.compare(invalid,4,cv.CMP_LT))
        if cv.countNonZero(ready):
            candidate=cv.warpAffine(frame,m,(w,h),flags=cv.WARP_INVERSE_MAP|cv.INTER_LINEAR)
            cv.copyTo(candidate,ready,local)
            left[ready>0]=0
        if not cv.countNonZero(left):break
    coverage=1.-cv.countNonZero(left)/float(total)
    if coverage<1:local=local_fill(local,left)
    if cv.countNonZero(left)==left.size:raise ValueError('选区周围没有可用背景，请缩小移除范围')
    edge=cv.GaussianBlur(expand(border,1),(0,0),sigmaX=.8)
    # Cover every selected pixel. Only smooth the exterior transition.
    result=rgb.copy()
    result[ys,xs]=merge(rgb[ys,xs],local,cv.max(edge,border))
    return result,(total-cv.countNonZero(left),total)

class Ring:
    """Bound both the resident working set and time spent searching."""
    def __init__(self,w,h,n,t,weak):
        self.w,self.h,self.n=w,h,n
        self.t=t
        self.range=min(t['span'],n-1)
        self.cap=min(n,self.range*2+1)
        self.weak=weak
        self.bytes=w*h*4
        self.disk=tempfile.TemporaryFile(dir='.') if self.cap*self.bytes>256*1024**2 else None
        self.frames={}
        self.info={}
        self.offsets=sorted({min(self.range,j) for j in (2,5,9,15,22,31,43,58,75,90) if self.range})
    def close(self):
        if self.disk:self.disk.close()
    def store(self,i,frame,matte):
        if self.disk:
            self.disk.seek((i%self.cap)*self.bytes)
            self.disk.write(frame)
        else:self.frames[i]=frame
        key=any(r['f']<=i<r['end'] for r in self.weak)
        self.info[i]=(matte,Guide(frame,matte,key))
    def discard(self,i):
        self.frames.pop(i,None)
        self.info.pop(i,None)
    def frame(self,i):
        if not self.disk:return self.frames[i]
        self.disk.seek((i%self.cap)*self.bytes)
        return np.frombuffer(self.disk.read(self.bytes),np.uint8).reshape(self.h,self.w,4)
    def full(self,z):
        return z if z.shape==(self.h,self.w) else cv.resize(z,(self.w,self.h),interpolation=cv.INTER_CUBIC)
    def references(self,i):
        anchor=self.info[i][1]
        for d in self.offsets:
            for j in (i-d,i+d):
                if j not in self.info:continue
                # A missing target can be the same object after a tracking failure.
                # Never use it as a clean plate without a supported trajectory.
                mask,reference=self.info[j]
                if reference.invalid or any(r['reason']=='cut' and min(i,j)<r['end'] and max(i,j)>=r['f'] for r in self.weak):continue
                if not cv.countNonZero(mask):continue
                m=anchor.register(reference)
                if m is not None:
                    exclude=expand(clearance(self.full(mask),self.t),2)
                    frame=self.frame(j)
                    if int(frame[:,:,3].min())<255:exclude[frame[:,:,3]<244]=255
                    yield cv.cvtColor(frame,cv.COLOR_RGBA2RGB),exclude,m
    def render(self,i):
        rgba=self.frame(i)
        rgb=cv.cvtColor(rgba,cv.COLOR_RGBA2RGB)
        value,ratio=repair(rgb,self.full(self.info[i][0]),self.t,self.references(i))
        self.discard(i-self.range)
        return rgba_result(value,rgba),ratio

def rgba_result(rgb,rgba):
    out=cv.cvtColor(rgb,cv.COLOR_RGB2RGBA)
    out[:,:,3]=rgba[:,:,3]
    return out

class Report:
    def __init__(self,count):
        self.count=count
        self.done=0
        self.support=0
        self.total=0
        self.low=[]
        self.last=time.monotonic()
    def heartbeat(self):
        now=time.monotonic()
        if self.done!=self.count and now-self.last<.25:return
        self.last=now
        progress={'frame':self.done,'average':self.support/max(1,self.total)}
        if self.done==self.count:progress['weak']=self.low
        print(json.dumps(progress),file=sys.stderr,flush=True)
    def out(self,image,counts):
        covered,pixels=counts
        if pixels and covered<pixels*.60:
            if self.low and self.low[-1]['end']==self.done:
                self.low[-1]['end']+=1
            elif len(self.low)<100:
                self.low.append(dict(f=self.done,end=self.done+1,reason='fill'))
        sys.stdout.buffer.write(image)
        self.done+=1
        self.support+=covered
        self.total+=pixels
        self.heartbeat()

def render(cfg):
    import av
    w,h,count=cfg['w'],cfg['h'],cfg['count']
    assert 0<w<=32768 and 0<h<=32768 and 0<count<=103680000
    t=cfg['treatment']
    cap=Ring(w,h,count,t,cfg.get('weak',[])) if t['op']=='repair' else None
    report=Report(count)
    try:
        with av.open('mask.nut',options={'protocol_whitelist':'file'}) as maskfile:
            for i,sample in enumerate(maskfile.decode(video=0)):
                if i>=count:raise ValueError('surplus mask')
                mask=sample.to_ndarray(format='gray')
                data=sys.stdin.buffer.read(w*h*4)
                if len(data)!=w*h*4:raise EOFError('unavailable frame '+str(i))
                frame=np.frombuffer(data,np.uint8).reshape(h,w,4)
                if cap:
                    cap.store(i,frame,mask)
                    if i>=cap.range:report.out(*cap.render(i-cap.range))
                    else:report.heartbeat()
                else:
                    effect=spatial(cv.cvtColor(frame,cv.COLOR_RGBA2RGB),mask,t)
                    report.out(rgba_result(effect,frame),(0,0))
            if cap:
                while report.done<count:report.out(*cap.render(report.done))
            if report.done!=count:raise EOFError('incomplete selection')
            sys.stdout.buffer.flush()
    finally:
        if cap:cap.close()

if __name__=='__main__':
    with open('effect.json',encoding='utf-8') as config:render(json.load(config))
