# picks best take per line, trims, aligns known text -> timeline.json + voice.wav
import sys,glob,json,re,numpy as np,librosa,soundfile as sf,whisper,torch,difflib
from whisper.timing import find_alignment
from whisper.tokenizer import get_tokenizer
from script import LINES,TEXT
torch.set_num_threads(3)
m=whisper.load_model('../wh/small.pt'); tk=get_tokenizer(True,num_languages=m.num_languages,language='hi',task='transcribe')
from whisper.model import *
import os
def mel(y): return whisper.log_mel_spectrogram(whisper.pad_or_trim(y.astype('float32')))
mode=sys.argv[1]
if mode=='score':
    R=json.load(open('scores.json')) if os.path.exists('scores.json') else {}
    for f in sorted(glob.glob('../takes/A*_s*_l*.wav')):
        if f in R: continue
        y,_=librosa.load(f,sr=16000); i=int(f[-5]); t=torch.tensor(tk.encode(' '+TEXT[i]))
        me=mel(y)[None]
        with torch.no_grad():
            seq=torch.tensor([*tk.sot_sequence,tk.no_timestamps,*t.tolist(),tk.eot])[None]
            lp=m(me,seq).log_softmax(-1)[0]; k=len(tk.sot_sequence); s=lp[k:-1].gather(1,seq[0,k+1:,None]).mean().item()
        e=librosa.feature.rms(y=y)[0]; gap=(e<e.max()*.03); run=mx=0
        for g in gap[8:-8]: run=run+1 if g else 0; mx=max(mx,run)
        f0=librosa.yin(y,fmin=70,fmax=350,sr=16000)[:len(e)]; f0=f0[e[:len(f0)]>e.max()*.2]
        R[f]=dict(ll=round(s,3),dur=round(len(y)/16000,2),gap=round(mx*512/16000,2),f0sd=round(float((12*np.log2(f0/np.median(f0))).std()),1)); print(f[9:],R[f],flush=True)
        json.dump(R,open('scores.json','w'))
else:
    pick=sys.argv[2].split(','); sp=float(sys.argv[3]); gaps=[.18,.28,.22,.22,.22,.25]
    out=[];T=[];t0=.12;SR=24000
    for i,p in enumerate(pick):
        y,_=librosa.load(f'../takes/{p}_l{i}.wav',sr=SR); y,_=librosa.effects.trim(y,top_db=34,frame_length=1024,hop_length=256)
        y=np.concatenate([np.zeros(600),y,np.zeros(1200)]); sf.write('_l.wav',y,SR); os.system(f'ffmpeg -v error -y -i _l.wav -af asetrate={int(SR*sp)},aresample=24000 _s.wav'); y,_=librosa.load('_s.wav',sr=SR)
        y=y/np.sqrt((y[abs(y)>.02]**2).mean())*.13
        y16=librosa.resample(y,orig_sr=SR,target_sr=16000); me=mel(y16)
        W=find_alignment(m,tk,tk.encode(' '+TEXT[i]),me,int(len(y16)/160))
        # map to char timeline
        ch=[]
        for w in W:
            s=w.word.strip()
            for c,k in enumerate(s): ch.append((k,w.start+(w.end-w.start)*c/len(s),w.start+(w.end-w.start)*(c+1)/len(s)))
        flat=[w for c in LINES[i] for w in c]; pos=0; words=[]
        for (d,cap,h) in flat:
            n=len(d.replace(' ','')); seg=ch[pos:pos+n]; pos+=n
            words.append(dict(d=d,cap=cap,h=h,a=round(t0+seg[0][1],3),b=round(t0+seg[-1][2],3)))
        k=0;chunks=[]
        for c in LINES[i]: chunks.append(words[k:k+len(c)]);k+=len(c)
        assert pos==len(ch),(pos,len(ch))
        dur=len(y)/SR; T.append(dict(start=round(t0,3),end=round(t0+dur,3),chunks=chunks)); out.append((t0,y)); t0+=dur+gaps[i]
    total=t0+2.1; mix=np.zeros(int(total*SR)+SR)
    for a,y in out: k=int(a*SR); mix[k:k+len(y)]+=y
    mix=mix[:int(total*SR)]; sf.write('voice.wav',mix,SR); json.dump(dict(dur=round(total,2),lines=T),open('timeline.json','w'),ensure_ascii=False,indent=1)
    for l in T: print(l['start'],l['end'],' '.join(f"{w['cap']}@{w['a']:.2f}" for c in l['chunks'] for w in c))
    print(total)
