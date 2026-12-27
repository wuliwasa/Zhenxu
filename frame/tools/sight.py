"""Read sampled BGR24 images on stdin. Emit normalized detection boxes only."""
import json
import os
from pathlib import Path
import sys
import struct
import numpy as np
import onnxruntime as ort


def session():
    config = ort.SessionOptions()
    config.intra_op_num_threads = min(4, max(1, (os.cpu_count() or 4)//3))
    config.inter_op_num_threads = 1
    config.add_session_config_entry('session.intra_op.allow_spinning', '0')
    name = Path(__file__).resolve().parent / 'yunet' / 'model.onnx'
    return ort.InferenceSession(str(name), sess_options=config, providers=['CPUExecutionProvider'])


def boxes(net, frame, w, h):
    outputs = net.run(None, {'input': frame})
    candidates = []
    for level, stride in enumerate((8, 16, 32)):
        cls, obj, bbox = (outputs[level+3*i][0] for i in range(3))
        p = np.clip(cls.ravel(), 0, 1) * np.clip(obj.ravel(), 0, 1)
        for idx in np.flatnonzero(p > .66**2):
            row, col = divmod(int(idx), frame.shape[-1]//stride)
            dx, dy, logw, logh = bbox[idx]
            width = float(np.exp(logw)) * stride / w
            height = float(np.exp(logh)) * stride / h
            x = (col + float(dx)) * stride / w
            y = (row + float(dy)) * stride / h
            if not (.005 < x < .995 and .005 < y < .995 and .022 < width < 1.15 and .022 < height < 1.15):
                continue
            candidates.append((float(p[idx])**.5, x-width/2, y-height/2, width, height))
    selected = []
    for prob, x, y, bw, bh in sorted(candidates, reverse=True)[:250]:
        for l, t, a, b, _ in selected:
            cross = max(0., min(x+bw, l+a)-max(x, l))*max(0., min(y+bh, t+b)-max(y, t))
            if cross > .25*(a*b + bw*bh - cross):
                break
        else:
            selected.append([round(t, 5) for t in (x, y, bw, bh, prob)])
            if len(selected) == 20:
                break
    return selected


def main():
    pipe = sys.stdin.buffer
    net = session()
    while True:
        header = pipe.read(8)
        if not header:
            return
        w, h, n = struct.unpack('<HHI', header)
        assert 16 <= w <= 672 and 16 <= h <= 672 and n <= 1024
        raw = bytearray(w*h*3)
        bgr = np.frombuffer(raw, np.uint8).reshape(h, w, 3)
        data = np.zeros((1, 3, (h+31)//32*32, (w+31)//32*32), np.float32)
        detections = []
        for i in range(n):
            if pipe.readinto(raw) != len(raw):
                raise EOFError('预览帧不完整')
            data[0, :, :h, :w] = bgr.transpose((2, 0, 1))
            detections.append(boxes(net, data, w, h))
        print(json.dumps(detections, separators=(',', ':')), flush=True)


if __name__ == '__main__':
    main()
