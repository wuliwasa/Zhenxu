"""Offline speech activity and anonymous mouth-motion cues.

Pipe in mono 16 kHz PCM or BGR frames. Only levels, speech probability and
motion measurements leave this process. No microphone or camera device.
"""
from pathlib import Path
import json
import sys
import base64
import numpy as np

from zx_models import model_file

def send(n, data):
    payload=base64.b64encode(data.tobytes()).decode('ascii')
    print(json.dumps(dict(n=n,data=payload),separators=(',',':')),file=sys.stderr,flush=True)

def voice():
    import onnxruntime as ort
    cfg=ort.SessionOptions()
    cfg.intra_op_num_threads=2
    cfg.inter_op_num_threads=1
    cfg.add_session_config_entry('session.intra_op.allow_spinning','0')
    model=model_file('speech','Lib/site-packages/faster_whisper/assets/silero_vad_v6.onnx')
    net=ort.InferenceSession(str(model),sess_options=cfg,providers=['CPUExecutionProvider'])
    h=np.zeros((1,1,128),dtype=np.float32)
    c=h.copy()
    tail=np.zeros(64,dtype=np.float32)
    n=0
    while True:
        block=sys.stdin.buffer.read(1024*768)
        if not block:
            return
        count=(len(block)+1023)//1024
        pcm=np.zeros(count*512,dtype=np.float32)
        pcm[:len(block)//2]=np.frombuffer(block,'<i2')/32768.
        frames=pcm.reshape(count,512)
        signal=np.empty((count,576),dtype=np.float32)
        signal[0,:64]=tail
        signal[1:,:64]=frames[:-1,-64:]
        signal[:,64:]=frames
        tail=frames[-1,-64:].copy()
        scores,h,c=net.run(None,dict(input=signal,h=h,c=c))
        power=np.mean(frames*frames,axis=1)
        # Retain roughly 0.4 dB resolution over a 100 dB input range.
        levels=np.clip(25.5*np.log10(np.maximum(1e-10,power))+255.,0,255)
        data=np.stack((levels,scores.reshape(-1)*255),axis=1)
        n+=count
        send(n,np.rint(data).astype(np.uint8))

def normFace(gray,row):
    import cv2 as cv
    # Eyes fix orientation and scale. The mouth corners are kept entirely
    # out of the registration so that their motion survives stabilization.
    l,r,n,d,e=row[4:14].reshape(5,2)
    dx,dy=r-l
    q=dx*dx+dy*dy
    if q<80:
        return
    a=35.*dx/q
    b=35.*dy/q
    M=np.array([[a,b,0],[-b,a,0]],dtype=np.float32)
    M[:,2]=[48,28]-M[:,:2]@((l+r)*.5)
    mouth=M[:,:2]@((d+e)*.5)+M[:,2]
    if not (20<mouth[0]<76 and 43<mouth[1]<96):
        return
    patch=cv.warpAffine(gray,M,(96,105),flags=cv.INTER_LINEAR,borderMode=cv.BORDER_REPLICATE)
    return cv.GaussianBlur(patch,(3,3),.78),mouth

def motion(prev,now,mouth):
    import cv2 as cv
    # Small variations of the detector are corrected on nose and cheeks.
    # The response of the lips is measured relative to nearby stable skin.
    n=np.clip(np.rint(mouth),[24,50],[71,87]).astype(int)
    x,y=int(n[0]),int(n[1])
    reference=prev[31:55,20:76]
    if reference.std()<3:
        return 0.
    match=cv.matchTemplate(now[24:62,13:83],reference,cv.TM_CCOEFF_NORMED)
    _,peak,_,point=cv.minMaxLoc(match)
    if peak<.68:
        return 0.
    dx,dy=point[0]-7,point[1]-7
    clip=now[7+dy:98+dy,7+dx:89+dx].astype('float32')
    delta=clip-prev[7:98,7:89]
    delta-=np.median(delta[18:46,:])
    diff=np.abs(delta)
    lips=diff[y-17:y+4,x-24:x+10]
    skin=diff[22:43,9:-9]
    if lips.size<270 or skin.mean()>28.:
        return 0.
    value=(.48*float(np.percentile(lips,87))+.52*float(lips.mean())-
           .52*float(np.percentile(skin,87))-.64*float(skin.mean()))
    return max(0.,min(1.,(value-1.1)/12.5))*min(1.,(peak-.68)*5)

def video(width,height):
    import cv2 as cv
    cv.setNumThreads(2)
    # OpenCV's filename API cannot open some non-ASCII Windows directories.
    # Read the small local model with Python and pass its bytes, never a URL.
    weights=model_file('faces','yunet/model.onnx').read_bytes()
    net=cv.FaceDetectorYN.create('onnx',weights,b'',(width,height),.60,.27,96)
    n=0
    cache=[]
    previous=None
    while True:
        raw=sys.stdin.buffer.read(width*height*3)
        if not raw:
            break
        if len(raw)!=width*height*3:
            raise ValueError('truncated frame')
        image=np.frombuffer(raw,dtype=np.uint8).reshape((height,width,3))
        gray=cv.cvtColor(image,cv.COLOR_BGR2GRAY)
        _,hits=net.detect(image)
        p=0.
        trust=0.
        row=None
        if hits is not None:
            rows=[b for b in hits if b[2]>=24 and b[3]>=26]
            rows.sort(key=lambda a:a[2]*a[3]*a[-1],reverse=True)
            if rows:
                row=rows[0]
                data=normFace(gray,row)
                if data is not None:
                    face,mouth=data
                    trust=float(row[-1])*min(1,row[2]/68)
                    if len(rows)>1 and rows[1][2]>.66*row[2]:
                        trust*=.39
                    if previous is not None:
                        old,center,last=previous
                        if (np.linalg.norm(last[:2]-row[:2])<.34*row[2] and
                            abs(last[2]-row[2])<.27*row[2] and np.linalg.norm(center-mouth)<12):
                            p=motion(old,face,(center+mouth)*.5)
                    previous=(face,mouth,row)
        if not trust:
            previous=None
        n+=1
        cache.append([round(p*255),round(trust*255)])
        if len(cache)>=40:
            send(n,np.asarray(cache,dtype=np.uint8))
            cache=[]
    if cache:
        send(n,np.asarray(cache,dtype=np.uint8))

if __name__=='__main__':
    if sys.argv[1]=='voice':
        voice()
    elif sys.argv[1]=='visual':
        video(int(sys.argv[2]),int(sys.argv[3]))
    else:
        raise ValueError('unexpected signal type')
