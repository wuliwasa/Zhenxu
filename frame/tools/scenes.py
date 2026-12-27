"""Per-presentation-frame edit point detection for local footage.
The decoder emits low-resolution, timestamped frames in a private NUT pipe.
Only numbers leave the process. Nothing scales with the running time except
the selected candidates retained by the host.
"""
import sys
import json
from collections import deque
from statistics import median
import math
import av
import cv2 as cv
import numpy as np

cv.setNumThreads(1)
cv.ocl.setUseOpenCL(False)
params = json.loads(sys.argv[1])
seek, fps = params['start'], params['rate']
WIN = min(12, max(4, round(fps*.22)))
FLASH = max(2, min(WIN-1, round(fps*.105)))
LEN = min(210, max(12, round(fps*3.2)))
report = []
profile = []
step = params['step']

# For a timing reference, estimate global image displacement between samples.
# A hard cut or an unreliable transform has no asserted motion direction.
pace=params.get('pace',False)
previous_sample=None
def look(item):
    global previous_sample
    prev=previous_sample
    previous_sample=item
    dx=dy=zoom=reliable=0.
    means=cv.mean(item.rgb)
    if prev is not None and not item.dark and not prev.dark and item.sd>7 and .01<item.t-prev.t<=.47:
        try:
            prev_pts=cv.goodFeaturesToTrack(prev.y,64,.016,4,blockSize=3)
            if prev_pts is not None and len(prev_pts)>=7:
                next_pts,good,err=cv.calcOpticalFlowPyrLK(prev.y,item.y,prev_pts,None,winSize=(13,13),maxLevel=2)
                valid=good.ravel().astype(bool)&(err.ravel()<30)
                if valid.sum()>=7:
                    pp=prev_pts[valid];qq=next_pts[valid]
                    back,keep,_=cv.calcOpticalFlowPyrLK(item.y,prev.y,qq,None,winSize=(13,13),maxLevel=2)
                    ok=keep.ravel().astype(bool)&(np.linalg.norm(back-pp,axis=2).ravel()<1.6)
                    if ok.sum()>=7:
                        m,inside=cv.estimateAffinePartial2D(pp[ok],qq[ok],method=cv.RANSAC,ransacReprojThreshold=1.7,maxIters=130,confidence=.975,refineIters=4)
                        score=0 if m is None else int(inside.sum())/len(prev_pts)
                        if score>=.32 and np.isfinite(m).all():
                            sy,sx=item.y.shape
                            t=item.t-prev.t
                            vx=(m[0,0]-1)*.5+m[0,1]*.5*sy/sx+m[0,2]/sx
                            vy=(m[1,1]-1)*.5+m[1,0]*.5*sx/sy+m[1,2]/sy
                            z=math.hypot(m[0,0],m[0,1])
                            if .64<z<1.5 and abs(vx)<.36 and abs(vy)<.36:
                                dx=vx/t;dy=vy/t;zoom=math.log(z)/t;reliable=score
        except (cv.error,ValueError):
            pass
    # Store robust low-dimensional color statistics only. The team file
    # excludes pixel data, source addresses, audio and transcript information.
    bright=item.y
    hist=np.bincount(bright.ravel(),minlength=256).cumsum()
    points=np.searchsorted(hist,bright.size*np.array([.035,.13,.29,.5,.71,.87,.965]))/255
    stats=[means[2]/255,means[1]/255,means[0]/255,item.sd/255,dx,dy,zoom,reliable,*points]
    return [round(max(-3.,min(3.,float(q))),5) for q in stats]

def summarize(item):
    y = item.y
    dark = (item.dark or (item.luma > 248 and item.sd < 9))
    gx = cv.absdiff(y[1:,1:],y[1:,:-1])
    gy = cv.absdiff(y[1:,1:],y[:-1,1:])
    detail = (cv.mean(gx)[0]+cv.mean(gy)[0])/23
    midrange = cv.countNonZero(cv.inRange(y,14,244))/y.size
    motion = min(1.,item.dis/88)
    light = max(0.,1.-abs(item.luma-122)/135)
    score = .3*light+.4*min(1.,detail)+.19*midrange+.11*min(1.,motion*3)
    thumb = cv.resize(y,(6,4),interpolation=cv.INTER_AREA)
    sig = ''.join(format(round(int(z)/17),'x') for z in thumb.flat)
    profile.append([round(item.t,6),round(score,4),sig,round(motion,5),dark]+([look(item)] if pace else []))
last = -1
seq = 0

def emit(data):
    print(json.dumps(data, separators=(',', ':'), allow_nan=False), file=sys.stderr, flush=True)

def diff(a, b):
    return sum(cv.mean(cv.absdiff(a, b))[:3])/3

def distance(a, b):
    return float(cv.norm(a, b, cv.NORM_L2)/math.sqrt(a.size))

def compare(a, b):
    return float(cv.matchTemplate(a,b,cv.TM_CCOEFF_NORMED)[0,0])

class Info:
    def __init__(self, rgb, t, n, prev):
        self.t, self.n, self.rgb = t, n, rgb
        self.y = cv.cvtColor(rgb,cv.COLOR_BGR2GRAY)
        self.small = cv.resize(rgb,(24,14),interpolation=cv.INTER_AREA).astype(np.float32)
        self.luma, self.sd = [float(a[0,0]) for a in cv.meanStdDev(self.y)]
        self.dark = self.luma<9 and self.sd<14
        self.dis = 0. if prev is None else diff(prev.rgb,rgb)
        self.change = None if prev is None else self.small-prev.small

    def agreement(self, other):
        if min(self.sd,other.sd)<4:
            return 0.
        a = self.y
        b = other.y
        return max(compare(a,b),float(cv.minMaxLoc(cv.matchTemplate(a,b[9:-9,16:-16],cv.TM_CCOEFF_NORMED))[1]))

def add(first, mark, last, kind, value):
    if not math.isfinite(value) or value<.145 or mark.n<=0:
        return
    report.append([mark.n, round(mark.t,6),kind,round(min(1.,value),4),round(first.t,6),round(last.t,6)])

def check(q, i):
    # A real edit usually connects two locally coherent shots. Compare a
    # bounded neighborhood on each side and reject flashes that return.
    if i<=0 or i>=len(q):
        return
    l,r = q[i-1],q[i]
    d = r.dis
    if d < 6:
        return
    before = q[max(1,i-WIN):i]
    after = q[i+1:i+1+WIN]
    neighborhood = [f.dis for f in before+after]
    typical = median(neighborhood) if neighborhood else 0
    prominence = (d+1)/(4+typical)
    if prominence<1.22 and d<58:
        return
    for j in range(1,FLASH+1):
        if i+j<len(q) and q[i+j].dis>d*.28:
            end = q[i+j]
            around = diff(l.rgb,end.rgb)
            if around < d*.49 and abs(l.luma-end.luma)<max(14,d*.34):
                return
        if i-j>0 and q[i-j].dis>d*.28:
            begin = q[i-j-1]
            if diff(begin.rgb,r.rgb)<d*.49 and abs(begin.luma-r.luma)<max(14,d*.34):
                return
    current = cv.absdiff(l.rgb,r.rgb)
    widespread = cv.countNonZero(cv.threshold(cv.cvtColor(current,cv.COLOR_BGR2GRAY),min(12,d*.6),1,cv.THRESH_BINARY)[1])/l.y.size
    if widespread<.085:
        return
    same = l.agreement(r)
    lch = cv.cvtColor(l.rgb,cv.COLOR_BGR2YCrCb)
    rch = cv.cvtColor(r.rgb,cv.COLOR_BGR2YCrCb)
    dc = cv.mean(cv.absdiff(lch,rch))
    hue = .5*(dc[1]+dc[2])
    if same>.95 and hue<6 and abs(l.luma-r.luma)>d*.79:
        return
    if same>.78 and hue<11 and not l.dark and not r.dark:
        return
    # A large displacement of identical scenery is camera motion. Penalize
    # it even if most pixels differ; retain actual colour field changes.
    residual = max(0.,1.-same)
    broad = min(1.,widespread*1.65)
    size = min(1.,(d-4)/41)
    isolation = min(1.,max(0.,(prominence-.9)/2.35))
    score = .34*size+.18*broad+.24*isolation+.24*min(1.,residual*1.45)
    if same>.53 and hue<22:
        score *= max(.08,1.-(same-.53)*2.3)
    if prominence<1.74:
        score *= max(0.,(prominence-.91)/.83)
    if d < 18:
        score *= (d-3)/15
    if widespread<.34:
        score *= widespread/.34
    if l.dark!=r.dark and d>16:
        score = max(score,.66)
    # Prefer a single boundary when compression spreads a cut across 2 frames.
    if i>=2 and l.dis>.56*d and l.dis>typical*2 and l.change is not None:
        if alignment(r.change,l.change)>.60 and l.dis>=d:
            return
    if i+1<len(q) and q[i+1].dis>.56*d and q[i+1].dis>typical*2:
        if alignment(r.change,q[i+1].change)>.60 and q[i+1].dis>d:
            return
    add(r,r,r,'cut',score)

def alignment(a,b):
    return float(np.sum(a*b))/(cv.norm(a)*cv.norm(b)+1.e-5)

class Transition:
    def __init__(self):
        self.rows = []
        self.prev = None
        self.before = None

    def finish(self):
        x = self.rows
        self.rows = []
        if len(x) < max(5, round(.095*fps)) or len(x)>LEN:
            return
        a,b=x[0],x[-1]
        if b.t-a.t<.085:
            return
        delta = b.small-a.small
        amount = distance(b.small,a.small)
        if amount<23:
            return
        norms = np.array([cv.norm(z.change) for z in x[1:]])
        if max(norms)>norms.sum()*.5:
            return
        efficiency = cv.norm(delta)/max(.1,sum(norms))
        if efficiency<.68:
            return
        pos = []
        errors = []
        denom = cv.norm(delta)**2
        for k in range(1,len(x)-1):
            w=x[k].small-a.small
            q=float(np.sum(w*delta))/denom
            pos.append(q)
            errors.append(cv.norm(w-q*delta)/math.sqrt(denom))
        if max(errors)>.3 or median(errors)>.17 or min(pos)<-.08 or max(pos)>1.08:
            return
        agreement=a.agreement(b)
        black=a.dark or b.dark
        if not black and agreement>.75:
            return
        middle = x[1+min(range(len(pos)),key=lambda i:abs(pos[i]-.5))]
        score = min(1.,efficiency*(1.-median(errors))*min(1.,amount/38))
        if black:
            middle=a if a.dark else b
        add(a,middle,b,'fade' if black else 'mix',score)

    def take(self, item):
        if self.before and item.dis>.68 and self.prev.dis>.68 and alignment(item.change,self.prev.change)>.54:
            if not self.rows:
                self.rows = [self.before,self.prev]
            self.rows.append(item)
            if len(self.rows)>LEN+1:
                self.rows.pop(0)
        elif self.rows:
            self.finish()
        self.before,self.prev=self.prev,item

class InputPipe:
    def read(self, n):
        return sys.stdin.buffer.read1(n)
    def readable(self):
        return True
    def seekable(self):
        return False

def main():
    global last,seq
    q = deque(maxlen=2*WIN+1)
    fade = Transition()
    previous = None
    next_sample = seek
    with av.open(InputPipe(),format='nut',mode='r',buffer_size=1024*256) as reader:
        for frame in reader.demux(video=0):
            if not frame.size:
                continue
            time = float(frame.pts*frame.time_base)+seek if frame.pts is not None else seek+seq/fps
            if not math.isfinite(time):
                raise RuntimeError('时间戳无效')
            item = Info(np.frombuffer(frame,dtype=np.uint8).reshape((72,128,3)),max(0.,time),seq,previous)
            if item.t+.000002 >= next_sample or not seq:
                summarize(item)
                next_sample = seek+step*(1+math.floor((item.t-seek+.000002)/step))
            q.append(item)
            if seq>WIN:
                check(list(q),len(q)-WIN-1)
            fade.take(item)
            previous=item
            seq+=1
            last=time
            if seq%160==0 or len(report)>120:
                emit(dict(n=seq,t=time,changes=report,profile=profile))
                report.clear()
                profile.clear()
        fade.finish()
    for i in range(max(1,len(q)-WIN),len(q)):
        check(list(q),i)
    emit(dict(n=seq,t=last,changes=report,profile=profile,done=True))

if __name__ == '__main__':
    main()
