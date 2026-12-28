
"""帧序离线语音识别。只读取本机传入的模型与单声道 PCM 文件。"""
import os, sys, json, pathlib
os.environ["HF_HUB_OFFLINE"]="1"
os.environ["HF_HUB_DISABLE_TELEMETRY"]="1"
os.environ["TOKENIZERS_PARALLELISM"]="false"
os.environ["OMP_NUM_THREADS"]="4"
from faster_whisper import WhisperModel, vad
from zx_models import model_file
from opencc import OpenCC
home=model_file("speech","model/model.bin").parent
vad_assets=model_file("speech","Lib/site-packages/faster_whisper/assets/silero_vad_v6.onnx").parent
vad.get_assets_path=lambda: str(vad_assets)
HZ=16000
def send(**kwargs):
    print(json.dumps(kwargs,ensure_ascii=True,separators=(",",":")),flush=True)
def main():
    source=sys.argv[1]
    lang=sys.argv[2]
    base,first,chunk,overlap=map(int,sys.argv[3:7])
    send(step="正在加载本地语音模型")
    model=WhisperModel(str(home),device="cpu",compute_type="int8",cpu_threads=min(8,max(2,(os.cpu_count() or 4)//2)),local_files_only=True)
    import numpy as np
    samples=os.stat(source).st_size//2
    if not samples:
        raise RuntimeError("音轨没有可读的声音采样")
    current=first
    convert=OpenCC("t2s")
    with open(source,"rb") as stream:
        while (current-base)*HZ<samples:
            lo=max(current-overlap,base)
            hi=current+chunk+overlap
            stop=min(current+chunk,base+samples/HZ)
            stream.seek((lo-base)*HZ*2)
            pcm=np.frombuffer(stream.read((hi-lo)*HZ*2),dtype="<i2").astype(np.float32)/32768
            send(step="识别人声与停顿",position=current)
            segments,info=model.transcribe(pcm,language=None if lang=="auto" else lang,word_timestamps=True,
                beam_size=3,vad_filter=True,vad_parameters=dict(min_silence_duration_ms=430,speech_pad_ms=270),
                condition_on_previous_text=False,temperature=0,hallucination_silence_threshold=1.5)
            last=0.
            def text(x):
                return convert.convert(x) if info.language=="zh" else x
            for seg in segments:
                data=[]
                for word in seg.words or []:
                    if not word.word.strip():
                        continue
                    s=round(max(0,last,word.start+lo),3)
                    e=round(max(s+.01,word.end+lo),3)
                    last=e
                    if current<=(s+e)/2<stop:
                        data.append(dict(s=s,e=e,t=text(word.word),confidence=round(word.probability,3)))
                if not seg.words and seg.text.strip() and current<=lo+(seg.start+seg.end)/2<stop:
                    data.append(dict(s=seg.start+lo,e=seg.end+lo,t=text(seg.text.strip())))
                if data:
                    send(words=data,end=data[-1]["e"],language=info.language)
                    if lang=="auto" and info.language_probability>=.70:
                        lang=info.language
            current+=chunk
            if (current-base)*HZ<samples:
                send(checkpoint=current,language=lang)
    send(done=True)
if __name__=="__main__":
    main()
