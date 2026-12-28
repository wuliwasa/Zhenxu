"""Local portrait matte worker. Input is fixed-size RGB24. Output is 8-bit coverage."""
import json, sys, os
from pathlib import Path
from zx_models import model_file
import numpy as np
import onnxruntime as ort

def segment():
    cfg = json.loads(sys.argv[1])
    w,h,count = cfg['w'],cfg['h'],cfg['count']
    assert 32 <= w <= 1280 and 32 <= h <= 1280 and not (w % 32 or h % 32)
    opt=ort.SessionOptions()
    opt.intra_op_num_threads=max(1,min(6,(os.cpu_count() or 4)//2))
    opt.inter_op_num_threads=1
    opt.add_session_config_entry('session.intra_op.allow_spinning','0')
    opt.add_session_config_entry('session.inter_op.allow_spinning','0')
    model=str(model_file('cutout','portrait/model.onnx'))
    session=ort.InferenceSession(model, sess_options=opt, providers=['CPUExecutionProvider'])
    key=session.get_inputs()[0].name
    buf=bytearray(w*h*3)
    rgb=np.frombuffer(buf,dtype=np.uint8).reshape(h,w,3)
    x=np.empty((1,3,h,w),dtype=np.float32)
    old=None
    smooth=cfg['smooth']*0.74
    total=maximum=0.
    found=0
    margin=int(cfg['margin'])
    for i in range(count):
        read=sys.stdin.buffer.readinto(buf)
        if read!=len(buf):
            raise EOFError(f'输入帧不完整 {i+1}/{count}')
        np.multiply(rgb.transpose((2,0,1)),np.float32(1./127.5),out=x[0],casting='unsafe')
        x-=1
        a=session.run(None,{key:x})[0][0,0]
        np.clip(a,0,1,out=a)
        # Do not pull a newly exposed background toward the previous silhouette.
        if old is not None and smooth:
            delta=old-a
            a+=delta*np.maximum(0,1-2.4*np.abs(delta))*smooth
        old=a
        if margin:
            op=np.minimum if margin<0 else np.maximum
            p=abs(margin)
            pad=np.pad(a,((p,p),(p,p)),mode='edge')
            horizontal=op.reduce([pad[:,j:w+j] for j in range(p*2+1)])
            a=op.reduce([horizontal[j:h+j,:] for j in range(p*2+1)])
        amt=float(a.mean())
        total+=amt
        maximum=max(maximum,amt)
        if amt>.004:
            found+=1
        mask=a if not cfg['invert'] else 1-a
        sys.stdout.buffer.write((mask*255+.5).astype(np.uint8).tobytes())
        if i<2 or (i+1)%4==0 or i==count-1:
            print(json.dumps(dict(frame=i+1,maximum=maximum,average=total/(i+1),found=found)),file=sys.stderr,flush=True)
    sys.stdout.buffer.flush()

if __name__=='__main__':
    segment()
