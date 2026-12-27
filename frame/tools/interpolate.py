"""Timestamp-aware bidirectional optical flow interpolation. Input is a local NUT pipe."""
import sys
import math
import json
import tempfile
import zlib
import numpy as np
import cv2 as cv
import av

cv.setNumThreads(4)
cv.ocl.setUseOpenCL(False)
cv.setRNGSeed(3713)
linear = cv.INTER_LINEAR
border = cv.BORDER_REPLICATE

def coords(w, h):
    a = np.empty((h, w, 2), np.float32)
    a[:, :, 0] = np.arange(w, dtype=np.float32)
    a[:, :, 1] = np.arange(h, dtype=np.float32)[:, None]
    return a

def remap(frame, uv):
    return cv.remap(frame, uv, None, linear, borderMode=border)

def luma(x):
    y = cv.cvtColor(x, cv.COLOR_BGR2GRAY)
    if x.shape[-1] == 4:
        # Silhouette motion carries information even on a dark transparent shape.
        y = cv.addWeighted(y, .77, x[:, :, 3], .23, 0)
    return y

def lab_delta(x, y):
    v = cv.absdiff(x,y)
    if x.shape[2] == 4:
        a = cv.cvtColor(v, cv.COLOR_BGRA2GRAY)
        return cv.max(a,v[:,:,3])
    return cv.cvtColor(v, cv.COLOR_BGR2GRAY)

def confidence(a, b, f, g, grid):
    uv = grid+f
    warped = remap(b,uv)
    loop = remap(g,uv)+f
    mismatch = cv.magnitude(loop[:,:,0],loop[:,:,1])
    error = lab_delta(a,warped).astype(np.float32)
    certainty = 1.0/(1.0+error*(1/19)+np.maximum(0,mismatch-.5)*.42)
    return certainty*certainty, float(error.mean())

def weighted(a, b, ratio):
    r = ratio[:,:,None]
    return cv.convertScaleAbs(a+(b.astype(np.float32)-a)*r)

def premultiplied(a):
    if a.shape[2] == 3:
        return a
    b = a.copy()
    b[:,:,:3] = cv.convertScaleAbs(b[:,:,:3]*(b[:,:,3:4].astype(np.float32)*(1/255)))
    return b

def straight(a):
    if a.shape[2] == 3:
        return a
    b = a.copy()
    b[:,:,:3] = cv.convertScaleAbs(a[:,:,:3]*(255/np.maximum(1,a[:,:,3:4].astype(np.float32))))
    return b

class Motion:
    def __init__(self, w, h, method):
        self.full = (w,h)
        self.flow = method != 'blend'
        self.max_detail = method == 'flow'
        scale = min(1,(1400 if self.max_detail else 740 if self.flow else 280)/max(w,h))
        self.w = max(32,round(w*scale))
        self.h = max(32,round(h*scale))
        self.grid = coords(self.w,self.h)
        if self.flow:
            self.dis = cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_MEDIUM if self.max_detail else cv.DISOPTICAL_FLOW_PRESET_FAST)
            if self.max_detail:
                self.dis.setGradientDescentIterations(22)
                self.dis.setVariationalRefinementIterations(6)
        self.cut = False
        self.same = False

    def prepare(self, prev, nxt):
        a = cv.resize(prev,(self.w,self.h),interpolation=cv.INTER_AREA)
        b = cv.resize(nxt,(self.w,self.h),interpolation=cv.INTER_AREA)
        errors = lab_delta(a,b)
        change = float(errors.mean())
        self.cut = change > 85 and np.count_nonzero(errors<20) < errors.size*.12
        self.same = not np.any(errors) and not np.any(cv.absdiff(prev,nxt))
        if self.same or self.cut:
            return
        if self.flow:
            ga,gb = luma(a),luma(b)
            f = self.dis.calc(ga,gb,None)
            g = self.dis.calc(gb,ga,None)
            ca,da = confidence(a,b,f,g,self.grid)
            cb,db = confidence(b,a,g,f,self.grid)
            self.cut = change>22 and (da+db) > max(32, 1.28*change)
            if self.cut:
                return
            self.f,self.g,self.ca,self.cb = f,g,ca,cb
            # Prevent motion bleeding into stationary foreground occluders.
            # Repeated patterns that merely coincide at one pixel need no lock.
            self.prev = prev
            d = prev.shape[2]
            static = cv.inRange(cv.absdiff(prev,nxt),(0,)*d,(2,)*d)
            radius = min(31,max(11,(self.full[0]//150)|1))
            self.protect = cv.morphologyEx(static,cv.MORPH_OPEN,np.ones((radius,radius),np.uint8))
        else:
            self.cut = change>42 and np.count_nonzero(errors<15)<errors.size*.18
        self.a,self.b = premultiplied(prev),premultiplied(nxt)

    def at(self, q):
        if not self.flow:
            return straight(cv.addWeighted(self.a,1-q,self.b,q,0))
        # Invert the two motion maps at an intermediate instant. Reproject each
        # estimate to the opposite frame, using cycle error to limit occlusions.
        p = 1-q
        f,g = self.f,self.g
        uv = self.grid
        fa = f*q
        gb = g*p
        for _ in range(2 if self.max_detail else 1):
            fa = remap(f,uv-fa)*q
            gb = remap(g,uv-gb)*p
        ca = remap(self.ca,uv-fa)*p
        cb = remap(self.cb,uv-gb)*q
        ratio = (cb+.004*q)/(ca+cb+.004)
        w,h = self.full
        dx = w/self.w
        dy = h/self.h
        if w!=self.w or h!=self.h:
            fa = cv.resize(fa,self.full)
            gb = cv.resize(gb,self.full)
            fa[:,:,0]*=dx
            gb[:,:,0]*=dx
            fa[:,:,1]*=dy
            gb[:,:,1]*=dy
            ratio = cv.resize(ratio,self.full)
        # Strip processing bounds transient allocations at UHD resolutions.
        out = np.empty_like(self.a)
        rows = min(h,max(48,680000//w))
        grid = coords(w,rows)
        for start in range(0,h,rows):
            r = slice(start,min(start+rows,h))
            count = r.stop-start
            xy = grid[:count]
            xy[:,:,1] = np.arange(start,start+count,dtype=np.float32)[:,None]
            a = remap(self.a,xy-fa[r])
            b = remap(self.b,xy-gb[r])
            out[r] = straight(weighted(a,b,ratio[r]))
        cv.copyTo(self.prev,self.protect,out)
        return out

def integral(curve, z):
    result = 0.
    for (x0,v0),(x1,v1) in zip(curve,curve[1:]):
        if z<=x1:
            dt = max(0,z-x0)
            return result + dt*(v0 + dt*.5*(v1-v0)/(x1-x0))
        result += (v0+v1)*.5*(x1-x0)
    return result

def progress(i,c,k,e,rev=False):
    print(json.dumps(dict(frame=i,cuts=c,interpolated=k,duplicates=e,reversing=rev)),file=sys.stderr,flush=True)

class InputPipe:
    # Windows stdin may claim seek support even when connected to a named pipe.
    def read(self, n):
        return sys.stdin.buffer.read1(n)
    def readable(self):
        return True
    def seekable(self):
        return False

def work(spec, spool):
    w,h,alpha = spec['w'],spec['h'],spec['alpha']
    curve = spec['curve']
    count = spec['count']
    base = spec['begin']
    span = spec['span']
    unit = span/integral(curve,1.)
    reverse = spec['reverse']
    render = Motion(w,h,spec['method'])
    index = []
    pts = lambda i: base+integral(curve,i/count)*unit
    tol = max(.000003,min(.00051,.02/max(1,spec.get('rate') or 30)))
    cuts = 0
    improved = 0
    original = 0
    out = sys.stdout.buffer
    def emit(data,i):
        if reverse:
            packed = zlib.compress(data,1)
            index.append((spool.tell(),len(packed)))
            spool.write(packed)
        else:
            out.write(data)
        if i<=4 or i%4==0 or i==count:
            progress(i,cuts,improved,original)
    i = 0
    a,ta = None,-1.
    with av.open(InputPipe(),mode='r',format='nut',buffer_size=1024*512) as stream:
        for packet in stream.demux(video=0):
            if not packet.size or i==count:
                continue
            if packet.pts is None:
                raise RuntimeError('no frame timestamp')
            tb = float(packet.pts*packet.time_base)
            if tb<=ta:
                continue
            b = np.frombuffer(packet,dtype=np.uint8).reshape((h,w,4 if alpha else 3))
            if a is None:
                a,ta = b,tb
                continue
            prepared = False
            while i<count and pts(i)<tb-tol:
                t = pts(i)
                # Do not draw data from a trimmed-out scene at the outgoing cut.
                if t<=ta+tol or tb>=base+span-tol:
                    result = a
                    original += 1
                else:
                    if not prepared:
                        render.prepare(a,b)
                        prepared = True
                        cuts += int(render.cut)
                    if render.cut or render.same:
                        result = a
                        original += 1
                    else:
                        result = render.at(max(.0001,min(.9999,(t-ta)/(tb-ta))))
                        improved += 1
                i+=1
                emit(result,i)
            a,ta = b,tb
    if a is None:
        raise RuntimeError('empty input')
    while i<count:
        i+=1
        original+=1
        emit(a,i)
    if reverse:
        for j,(position,length) in enumerate(reversed(index),1):
            spool.seek(position)
            out.write(zlib.decompress(spool.read(length)))
            if j<=4 or j%4==0 or j==count:
                progress(j,cuts,improved,original,True)
    out.flush()

if __name__=='__main__':
    cfg=json.loads(sys.argv[1])
    if cfg['reverse']:
        with tempfile.TemporaryFile(dir='.') as tmp:
            work(cfg,tmp)
    else:
        work(cfg,None)
