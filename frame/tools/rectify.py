"""Detect opaque quadrilateral reference surfaces in a single local gray frame."""
import json, math, sys, os
os.environ["OPENCV_OPENCL_RUNTIME"] = "disabled"
import cv2 as cv
import numpy as np

cv.setNumThreads(2)
cv.setRNGSeed(37)
w, h = map(int,sys.argv[1:3])
assert 32 <= w <= 1920 and 32 <= h <= 1920
gray = np.frombuffer(sys.stdin.buffer.read(w*h), dtype=np.uint8).reshape(h,w)
blur = cv.GaussianBlur(gray, (5,5), .85)
edge = cv.Canny(blur, 28, 78, L2gradient=True)
dist = cv.distanceTransform(255-edge, cv.DIST_L2, 3)
observed = []
area = w*h
minside = .05*min(w,h)
def fit(cnt):
    length = cv.arcLength(cnt, True)
    if length < minside*5 or cv.contourArea(cnt) < area*.022:
        return
    hull = cv.convexHull(cnt)
    area0 = float(cv.contourArea(hull))
    if area0 > area*.94 or cv.contourArea(cnt) < area0*.73:
        return
    for scale in (.009,.02,.035):
        approx = cv.approxPolyDP(hull, length*scale, True)
        if len(approx) <= 4:
            break
    if len(approx)!=4 or not cv.isContourConvex(approx) or cv.contourArea(approx)<area0*.9:
        return
    corners = np.reshape(approx, (4,2)).astype(np.float32)
    if (corners[:,0] < 3).any() or (corners[:,0] >= w-3).any() or (corners[:,1] < 3).any() or (corners[:,1] >= h-3).any():
        return
    if cv.contourArea(corners, oriented=True)<0:
        corners=corners[::-1].copy()
    # Choose the most upward facing top edge, while penalizing vertical sides.
    direction=np.roll(corners,-1,axis=0)-corners
    side=np.linalg.norm(direction,axis=1)
    if min(side)<minside or max(side)/min(side)>12:
        return
    axis=direction/side[:,None]
    if np.max(np.abs(np.sum(axis*np.roll(axis,1,axis=0),axis=1)))>.91:
        return
    start=int(np.argmax(axis[:,0]+np.roll(axis[:,1],-1)-np.roll(axis[:,0],-2)-np.roll(axis[:,1],-3)))
    corners=np.roll(corners,-start,axis=0)
    cv.cornerSubPix(blur,corners,(4,4),(-1,-1),(cv.TERM_CRITERIA_EPS|cv.TERM_CRITERIA_COUNT,14,.02))
    if not cv.isContourConvex(corners):
        return
    scores=[]
    for p,q in zip(corners,np.roll(corners,-1,axis=0)):
        coords=np.rint(np.linspace(p,q,num=64)).astype(np.int32)
        ds=dist[np.clip(coords[:,1],0,h-1),np.clip(coords[:,0],0,w-1)]
        scores.append(float(np.mean(ds<2.65)))
    if min(scores)<.48 or sum(scores)<2.83:
        return
    # Rate complete, broad and well textured planes first.
    box=(corners+.5)/[w,h]
    if not ((box>0).all() and (box<1).all()):
        return
    mask=np.zeros_like(gray)
    cv.fillConvexPoly(mask,np.rint(corners).astype(np.int32),255)
    mask=cv.erode(mask, np.ones((9,9),np.uint8))
    count=cv.goodFeaturesToTrack(blur,maxCorners=80,qualityLevel=.035,minDistance=7,mask=mask)
    features=0 if count is None else len(count)
    confidence=min(1.,.67*np.mean(scores)+.33*min(1,features/32))
    score=math.sqrt(area0/area)*confidence*(1-.22*np.linalg.norm(box.mean(axis=0)-.5))
    observed.append((float(score),box,float(confidence),features))

kernel=cv.getStructuringElement(cv.MORPH_RECT,(5,5))
thresh,_=cv.threshold(blur,0,255,cv.THRESH_BINARY+cv.THRESH_OTSU)
for mat in (edge,cv.morphologyEx(edge,cv.MORPH_CLOSE,kernel),
            cv.threshold(blur,max(8,thresh),255,cv.THRESH_BINARY)[1],
            cv.threshold(blur,max(8,thresh),255,cv.THRESH_BINARY_INV)[1],
            cv.threshold(blur,170,255,cv.THRESH_BINARY)[1]):
    contours,_=cv.findContours(mat,cv.RETR_LIST,cv.CHAIN_APPROX_SIMPLE)
    for cnt in sorted(contours,key=cv.contourArea,reverse=True)[:60]:
        fit(cnt)
results=[]
for score,box,confidence,n in sorted(observed,key=lambda v:-v[0]):
    if any(np.mean(np.linalg.norm(np.reshape(a["q"],(4,2))-box,axis=1))<.033 for a in results):
        continue
    results.append(dict(q=box.flatten().tolist(),confidence=confidence,features=n))
    if len(results)>=8:
        break
print(json.dumps(dict(found=results)),file=sys.stderr,flush=True)
