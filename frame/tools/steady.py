"""Estimate background camera motion on the local decoder's gray frame stream."""
import json, math, sys, os
os.environ["OPENCV_OPENCL_RUNTIME"] = "disabled"
import numpy as np
import cv2 as cv

cv.setNumThreads(3)
cv.setRNGSeed(1148)
job = json.loads(sys.argv[1])
w, h, count = job["w"], job["h"], job["count"]
center = np.array([w / 2., h / 2.], dtype=np.float64)
mask = np.full((h,w),255,np.uint8)
mask[:5,:]=0
mask[-5:,:]=0
mask[:,:5]=0
mask[:,-5:]=0
if job.get("background"):
    y,x=np.ogrid[:h,:w]
    mask[((x-w*.5)/(w*.29))**2+((y-h*.53)/(h*.42))**2 < 1]=0

def observe(a,b):
    feature = cv.goodFeaturesToTrack(a, maxCorners=460,qualityLevel=.008,minDistance=max(w,h)//105+2,mask=mask,blockSize=5)
    if feature is None or len(feature)<5:
        return None
    mode=dict(winSize=(21,21),maxLevel=3,criteria=(cv.TERM_CRITERIA_EPS|cv.TERM_CRITERIA_COUNT,20,.018),minEigThreshold=5e-5)
    found, ok, err=cv.calcOpticalFlowPyrLK(a,b,feature,None,**mode)
    if found is None:
        return None
    back, status, _=cv.calcOpticalFlowPyrLK(b,a,found,None,**mode)
    if back is None:
        return None
    ids=(ok[:,0]!=0)&(status[:,0]!=0)&(err[:,0]<30)&(np.linalg.norm((back-feature)[:,0,:],axis=1)<1.3)
    pa=feature[ids,0,:]
    pb=found[ids,0,:]
    if len(pa)<5:
        return None
    # Keep a small quota in each grid cell. A textured foreground object cannot
    # dominate hundreds of background tracks in other parts of the frame.
    groups = (pa[:,0]*7/w).astype(int)+7*(pa[:,1]*5/h).astype(int)
    slots=[0]*35
    keep=[]
    for i,g in enumerate(groups.tolist()):
        if slots[g]>=10:
            continue
        slots[g]+=1
        keep.append(i)
    pa,pb=pa[keep],pb[keep]
    if len(pa)<5:
        return None
    m,inliers=cv.estimateAffinePartial2D(pa,pb,method=cv.RANSAC,ransacReprojThreshold=1.9,maxIters=1800,confidence=.996,refineIters=12)
    if m is None or inliers is None or not np.isfinite(m).all():
        return None
    hits=int(inliers.sum())
    if hits<5 or hits<.31*len(pa):
        return None
    u,v=m[0,0],m[1,0]
    angle=math.atan2(v,u)
    zoom=math.hypot(v,u)
    shift=m[:,2]+m[:,:2].dot(center)-center
    if abs(angle)>.20 or abs(zoom-1)>.12 or max(abs(shift[0])/w,abs(shift[1])/h)>.30:
        return None
    score=(hits/len(pa))*min(1.,hits/40)*min(1.,len(pa)/26)
    if hits<15 or np.ptp(pa[inliers[:,0]==1,0])<w*.18 or np.ptp(pa[inliers[:,0]==1,1])<h*.18:
        shift=np.median((pb-pa)[inliers[:,0]==1],axis=0)
        angle=0.
        zoom=1.
        score*=.5
    return (shift,angle,zoom,score)

def send(rows,upto):
    print(json.dumps({"samples":rows,"end":upto},separators=(',',':')),file=sys.stderr,flush=True)

prior=None
rows=[]
origin=np.zeros(2,dtype=np.float64)
theta=0.
logscale=0.
low=0
for i in range(count):
    d=sys.stdin.buffer.read(w*h)
    if len(d)!=w*h:
        raise ValueError("incomplete frame at %d" % i)
    raw=np.frombuffer(d,dtype=np.uint8).reshape(h,w)
    thumb=cv.resize(raw,(48,32),interpolation=cv.INTER_AREA)
    cut=0
    score=1.
    if prior is not None:
        diff=cv.absdiff(thumb,prevthumb)
        level=float(diff.mean())
        if level>.05:
            motion=observe(prior,raw)
            if motion is not None:
                shift,r,z,score=motion
                u=math.cos(r)*z
                v=math.sin(r)*z
                origin=np.array([u*origin[0]-v*origin[1],v*origin[0]+u*origin[1]])+shift
                theta+=r
                logscale+=math.log(z)
                low=0
                if abs(logscale)>1.8 or abs(theta)>6.28 or max(abs(origin[0])/w,abs(origin[1])/h)>6:
                    cut=1
            else:
                low+=1
                cut=int(level>12 or low==6)
                score=0.
            if cut:
                origin[:]=0.
                theta=0.
                logscale=0.
                low=0
    rows.append([round(float(origin[0])/w,8),round(float(origin[1])/h,8),round(theta,8),round(logscale,8),round(score,3),cut])
    prior=raw
    prevthumb=thumb
    if len(rows)>=25 or i+1==count:
        send(rows,i+1)
        rows=[]
