"""Streaming 48 kHz separation. Input is interleaved float stereo, paths supplied by the host only."""
import sys, json, math, struct, os, hashlib, time
from pathlib import Path
from zx_models import model_file
from contextlib import ExitStack
import numpy as np
import onnxruntime as ort

WEIGHTS = {
    "clean": ("dpdfnet2_48khz_hr.onnx", "7f0575a5cec0ba4ffd8f8bd657e06d007e4ccdd955d76faab922b9d3291dc14b"),
    "high": ("dpdfnet8_48khz_hr.onnx", "7b3afbb260a08fe9af3d16e3bda992971be1e7e951d1dee7c2d235f5c43f5631"),
    "stems": ("htdemucs.onnx", "abaac48bc8fd55fa672268c8f13228b9b00f52f0c4cd10945048982eca4643bc"),
}

def engine(root, name):
    leaf, pin = WEIGHTS[name]
    with open(root / leaf, 'rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != pin:
            raise RuntimeError("分离模型校验失败，请用已验证的程序包修复")
    opt = ort.SessionOptions()
    opt.inter_op_num_threads = 1
    opt.intra_op_num_threads = max(1, min(6, (os.cpu_count() or 2) // 2)) if name == 'stems' else 1
    opt.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return ort.InferenceSession(str(root / leaf), sess_options=opt, providers=["CPUExecutionProvider"])

def voice(net, audio, mono):
    # At 48 kHz the network reports each result four hops late. Feed through
    # the end of the window and the four lookahead hops before closing.
    hop = 480
    win = np.sin(np.pi * 0.5 * np.square(np.sin((np.arange(960)+.5) * np.pi / 960))).astype('f')
    setup = net.get_modelmeta().custom_metadata_map
    width = 1 if mono else 2
    feat = np.fromstring(setup["erb_norm_init"] + ',' + setup["spec_norm_init"], dtype='f', sep=',')
    init = np.zeros((width, int(setup['state_size'])), dtype='f')
    init[:, :len(feat)] = feat
    state = list(init)
    count = (len(audio) + hop - 1)//hop
    tail = np.zeros((width, hop), dtype='f')
    for start in range(0, count+5, 50):
        end = min(count+5, start+50)
        left = (start-1)*hop
        right = end*hop
        data = audio[max(0, left):right, :width].T
        if left < 0 or right > len(audio):
            limit = len(audio)-1
            ix = np.arange(left,right) % max(1,limit*2)
            data = audio[limit-np.abs(limit-ix), :width].T
        tiles = np.lib.stride_tricks.sliding_window_view(data, 960, axis=-1)[:, ::hop, :]
        z = np.ascontiguousarray(np.fft.rfft(tiles * win), dtype=np.complex64)
        planes = z.view('f').reshape(width, end-start, 1, 1, 481, 2)
        for k in range(width):
            for row in planes[k]:
                y, state[k] = net.run(None, {"state_in":state[k], "spec":row})
                row[:] = y
        fx = np.fft.irfft(z)*win
        frames = fx[:, :, :hop].copy()
        frames[:, 0] += tail
        frames[:, 1:] += fx[:, :-1, hop:]
        tail = fx[:, -1, hop:].copy()
        first = max(5-start, 0)
        remain = len(audio)-max(start-5, 0)*hop
        segment = frames[:, first:].reshape(width, -1)[:, :remain]
        if segment.shape[1]:
            yield np.broadcast_to(segment, (2, segment.shape[1]))[None]

class Converter:
    """Exact rational phase table, symmetric windowed sinc. Windows use whole cycles."""
    def __init__(self, a, b):
        self.a, self.b = a, b
        self.radius = 40
        phase = np.arange(b)*a/b
        self.index = phase.astype('i')
        dx = (self.index-phase)[:, None] + np.arange(1-self.radius, self.radius+1)
        cutoff = min(1.0,b/a)*.964
        taps = np.sinc(dx * cutoff)*np.i0(8.6*np.sqrt(np.maximum(0,1-(dx/self.radius)**2)))
        self.coeff = np.ascontiguousarray(taps/taps.sum(axis=1, keepdims=True), dtype='f')

    def __call__(self, x):
        assert x.shape[-1] % self.a == 0
        shape = x.shape[:-1]
        data = np.ascontiguousarray(x.reshape(-1, x.shape[-1]))
        padded = np.pad(data, ((0,0), (self.radius-1,self.radius)), mode='reflect')
        tiles = np.lib.stride_tricks.sliding_window_view(padded, 2*self.radius, axis=1)
        n = data.shape[1]//self.a
        result = np.empty((len(data),n,self.b), dtype='f')
        for i,offset in enumerate(self.index):
            np.einsum("abc,c->ab", tiles[:,offset::self.a], self.coeff[i], out=result[:,:,i])
        return result.reshape(*shape, n*self.b)

class Music:
    """Two-branch 7.8 s HTDemucs. Reassemble only the requested foreground planes."""
    def __init__(self, net):
        self.net = net
        self.down, self.up = Converter(160,147), Converter(147,160)
        self.hann = np.hanning(4097)[:-1].astype('f')
        self.samples = 374400

    def separate(self, signal, bands):
        mix = self.down(signal)
        block = np.pad(mix, ((0,0), (1536,1620)), mode='reflect')
        tiles = np.lib.stride_tricks.sliding_window_view(block, 4096, axis=1)[:,::1024]
        # Discard Nyquist; interleave real and imaginary parts of each channel.
        z = np.fft.rfft(tiles*self.hann, norm='ortho')[:,:,:2048].transpose(0,2,1)
        mag = np.stack([z.real,z.imag], axis=1).reshape(1,4,2048,336)
        spec, wav = self.net.run(None, {"mix":mix[None], "mag":np.ascontiguousarray(mag)})
        parts = []
        for i in ([3,0,1] if bands else [3]):
            sub = spec[0,i].transpose(0,2,1)
            bins = sub[::2]+1j*sub[1::2]
            y = np.fft.irfft(bins,n=4096,norm="ortho") * self.hann
            ola = np.zeros((2,347136), dtype='f')
            for j in range(336):
                t = 1024*j
                ola[:,t:t+4096] += y[:,j]
            parts.append(wav[0,i] + (ola[:,1536:345516]/1.5))
        return self.up(np.stack(parts))

    def stream(self, audio, bands):
        length = len(audio)
        # Global level, with fallback for pure opposite-phase stereo.
        total = energy = sides = 0.
        for left in range(0, length, 480000):
            block = audio[left:left+480000]
            center = block.mean(axis=1, dtype='d')
            total += center.sum()
            energy += np.dot(center,center)
            sides += np.square(block).sum(dtype='d')*.5
        dc = total/length
        rms = math.sqrt(max(1e-12, energy/length-dc*dc, (sides/length-dc*dc)*.0001))
        width = self.samples
        # Actual adjacent windows differ by 75%, except for the final flush.
        shared = width//4
        step = width-shared
        weight = (.5-.5*np.cos(np.pi*(np.arange(shared)+.5)/shared)).astype('f')
        carry = None
        for left in range(0, length, step):
            right = min(left+width,length)
            count = right-left
            # Use real history where possible when centering a partial window.
            pos = left-(width-count)//2
            pad = max(0,-pos)
            samples = audio[max(pos,0):pos+width].T
            wave = np.zeros((2,width),dtype='f')
            wave[:,pad:pad+samples.shape[1]] = (samples-dc)/rms
            frag = self.separate(wave,bands)[:,:,left-pos:left-pos+count]*rms
            if carry is not None:
                frag[:,:,:shared] *= weight
                frag[:,:,:shared] += carry
            if right == length:
                yield frag
                break
            carry = frag[:,:,step:]*(1-weight)
            yield frag[:,:,:step]

def wave_header(samples,channels):
    size = samples*channels*4
    spec = struct.pack("<4sIHHIIHHH", b'fmt ',18,3,channels,48000,192000*channels,channels*4,32,0)
    spec += struct.pack("<4sII", b'fact',4,min(samples,0xffffffff))
    body = size+len(spec)+12
    if body > 0xfffffffe:
        return struct.pack("<4sI4s4sIQQQI",b'RF64',0xffffffff,b'WAVE',b'ds64',28,body+36,size,samples,0)+spec+struct.pack("<4sI",b'data',0xffffffff)
    return struct.pack("<4sI4s",b'RIFF',body,b'WAVE')+spec+struct.pack("<4sI",b'data',size)

def output(**evt):
    print(json.dumps(evt, ensure_ascii=True, allow_nan=False), flush=True)

def run(folder, method, channels, length, preview, levels=None):
    assert channels in (1,2) and length>0 and method in ('clean','high','voice','bands')
    raw = folder/'source.f32le'
    if raw.stat().st_size!=length*8:
        raise ValueError("读取的音频长度不符")
    audio = np.memmap(raw,mode='r',dtype='<f4',shape=(length,2))
    count = 4 if method=='bands' else 2
    mono = channels==1
    out_channels = 2 if preview else channels
    options = [list(levels) if levels is not None else [0]*count]
    if method in ('clean','high') and options[0]==[0,-18]:
        options.extend([[0,-10],[0,-4]])
    factors = np.array(options,dtype='d')
    assert factors.shape[1]==count and (factors>=-60).all() and (factors<=12).all()
    factors=np.where(factors<=-60,0,10**(factors/20))
    stats = np.zeros((count+1+len(options),3),'d')
    # Silence and invalid samples get distinct handling. Validate before ORT.
    for i in range(0,length,480000):
        block=audio[i:i+480000]
        if not np.isfinite(block).all() or np.max(np.abs(block))>128:
            raise ValueError("原片含无效或过载采样，请先检查音源")
    net = engine(model_file('audio','isolation/htdemucs.onnx').parent, 'stems' if method in ('voice','bands') else method)
    stream = voice(net,audio,mono) if method in ('clean','high') else Music(net).stream(audio,count==4)
    output(progress=0)
    cursor = 0
    last = peak_diff = 0.
    with ExitStack() as stack:
        files = [stack.enter_context(open(folder/(str(i)+('.f32le' if preview else '.wav')),'xb')) for i in range(count)]
        if not preview:
            for sink in files:
                sink.write(wave_header(length,channels))
        for found in stream:
            n = found.shape[-1]
            stop = cursor+n
            src = audio[cursor:stop].T
            if mono:
                found = np.broadcast_to(found.mean(axis=1,keepdims=True),found.shape)
            if not np.isfinite(found).all() or np.max(np.abs(found))>256:
                raise ValueError("分离结果含失真或无效采样，未改动工程")
            # Keep the mixture-consistent complement, including high frequencies
            # and the conversion difference. Never normalize one stem in isolation.
            main = found.sum(axis=0,dtype='d')
            remainder = (src-main).astype('f')
            peak_diff = max(peak_diff, float(np.max(np.abs(main+remainder-src))))
            stems=[*found,remainder]
            checks=[sum(x*g for x,g in zip(stems,row)) for row in factors]
            for j,sound in enumerate([*stems,src,*checks]):
                values = np.ascontiguousarray(sound[:out_channels].T,dtype='<f4')
                stats[j,0] = max(stats[j,0], np.abs(values).max())
                stats[j,1] += np.square(values).sum(dtype='d')
                stats[j,2] += np.count_nonzero(np.abs(values)>1)
                if j<count:
                    files[j].write(values.tobytes())
            cursor=stop
            stamp = time.monotonic()
            if stamp-last>.15:
                last = stamp
                output(progress=cursor/length)
    if cursor!=length or peak_diff>1e-5:
        raise ValueError("分轨长度或合并校验未通过")
    levels = [dict(peak=p,rms=(e/(cursor*out_channels))**.5,over=int(c)) for p,e,c in stats]
    output(result=dict(samples=cursor, error=peak_diff, levels=levels[:count+1],
        checks=[dict(gain=o,**m) for o,m in zip(options,levels[count+1:])]))

if __name__=='__main__':
    try:
        run(Path(sys.argv[1]),sys.argv[2],int(sys.argv[3]),int(sys.argv[4]),sys.argv[5]=='1',json.loads(sys.argv[6]) if len(sys.argv)>6 else None)
    except Exception as error:
        output(error=str(error)[:300])
        raise SystemExit(1)
