import json,sys,cv2,numpy as np,librosa,os
from rig import Rig
from PIL import Image
FPS=30; T=json.load(open('timeline.json')); N=int(T['dur']*FPS); L=T['lines']
y,sr=librosa.load('voice.wav',sr=24000); rms=librosa.feature.rms(y=y,frame_length=960,hop_length=800,center=True)[0][:N+2]
ref=np.percentile(rms[rms>.01],90); env=np.clip(rms/ref,0,1.15)
# visemes: open, halfwidth, round
V={'ा':(.95,104,0),'अ':(.6,100,0),'आ':(.95,104,0),'ि':(.34,118,0),'ी':(.36,122,0),'इ':(.34,118,0),'ई':(.36,122,0),'ु':(.36,84,.9),'ू':(.36,82,1),'उ':(.36,84,.9),'े':(.52,116,0),'ै':(.68,112,0),'ए':(.52,116,0),'ऐ':(.7,112,0),'ो':(.58,90,.85),'ौ':(.68,92,.75),'ओ':(.58,90,.85),'औ':(.68,92,.75),'ॉ':(.75,94,.6),'ॅ':(.6,108,0),'a':(.58,102,0)}
closed='पबमभफ'; cons=lambda c:'क'<=c<='ह'
keys=[]
for l in L:
    for c in l['chunks']:
        for w in c:
            s=[k for k in w['d'] if k not in ' !,?।']; units=[]
            i=0
            while i<len(s):
                k=s[i]
                if cons(k):
                    j=i+1
                    if j<len(s) and s[j]=='़': j+=1
                    nx=s[j] if j<len(s) else None
                    if k in closed: units.append(('C',0,92 if k!='फ' else 104,.1,.55))
                    elif k=='व': units.append(('C',.12,86,.5,.4))
                    else: units.append(('c',.3,106,0,.35))
                    if nx=='्': i=j+1; continue
                    if nx in V: units.append(('v',*V[nx],1.)); i=j+1
                    elif nx is None or i==len(s)-1: i=j
                    else: units.append(('v',*V['a'],.7)); i=j
                elif k in V: units.append(('v',*V[k],1.)); i+=1
                else: i+=1
            tot=sum(u[4] for u in units) or 1; t=w['a']
            for u in units: d=(w['b']-w['a'])*u[4]/tot; keys.append((t+d/2,u[1],u[2],u[3],u[0])); t+=d
keys.sort(); kt=np.array([k[0] for k in keys]); K=np.array([k[1:4] for k in keys])
tt=np.arange(N)/FPS
O=np.interp(tt+.02,kt,K[:,0]);Wd=np.interp(tt+.02,kt,K[:,1]);Rd=np.interp(tt+.02,kt,K[:,2])
talk=np.array([max([1. if l['start']-.05<t<l['end'] else 0. for l in L]) for t in tt])
e2=np.clip(env[:N]/.55,0,1.15); O=np.clip(O*1.15*(.35+.75*e2),0,1)*talk; O[env[:N]<.05]*=.15
for k in keys:           # make sure lips really meet on p/b/m
    if k[4]=='C' and k[1]==0:
        f=int(round((k[0]-.02)*FPS)); 
        if 0<=f<N: O[f]=min(O[f],.02)
sm=lambda a,s:cv2.GaussianBlur(np.asarray(a,'float64')[None],(0,0),s,borderType=cv2.BORDER_REPLICATE)[0]
O=sm(O,.4);Wd=sm(Wd,1.2);Rd=sm(Rd,1.2)
# emotion per line: smile, brow raise, worry
E=[(.15,.9,.35),(.05,.15,1.),(.85,.45,0),(.75,.3,0),(.8,.5,0),(1.,.7,0)]
S=np.zeros((N,3))
for f,t in enumerate(tt):
    i=max([k for k,l in enumerate(L) if t>=l['start']-.15] or [0]); S[f]=E[i]
    if i==5 and t>L[5]['end']-.1: S[f]=(1,.35,0)
S=np.stack([sm(S[:,k],4) for k in range(3)],1)
en=sm(env[:N]*talk,4); acc=sm(env[:N]*talk,1.6)-en
rng=np.random.default_rng(4); bl=np.zeros(N); t=1.3
while t<tt[-1]-1:
    f=int(t*FPS); 
    for d,v in enumerate((.35,.9,1,.6,.2)): 
        if f+d<N: bl[f+d]=max(bl[f+d],v)
    t+=rng.uniform(1.9,3.6)
tail=np.clip((tt-L[-1]['end']+.15)/.25,0,1)
def params(f):
    t=tt[f]; s,b,w=S[f]
    i=max([k for k,l in enumerate(L) if t>=l['start']-.15] or [0]); u=t-L[i]['start']
    side=(-1)**i; rot=2.0*np.sin(t*1.7)+1.2*np.sin(t*2.9+1)+side*1.6*np.tanh(u*3)+acc[f]*5
    if i==0: rot=-2.5*np.exp(-u*2)+1.5*np.sin(t*2.3)
    if i==1: rot+=2.2*np.sin(u*3.2)*np.exp(-u*.25)
    arm=3+2.6*np.sin(t*3.1)*(.4+en[f])+acc[f]*8
    op=O[f]*(1-tail[f])+.62*tail[f]; wd=Wd[f]*(1+.12*s)*(1-tail[f])+124*tail[f]
    return dict(open=float(op),wide=float(wd),round=float(Rd[f]*(1-tail[f])),smile=float(s),blink=float(bl[f]),brow=float(b*(.75+.5*en[f])+acc[f]*1.3),worry=float(w),rot=float(sroot[f] if sroot is not None else rot),hx=float(5*np.sin(t*1.3)),hy=float(-9*acc[f]-5*en[f]),arm=float(np.clip(arm,0,9)),breath=float(3*np.sin(t*2.1)),sway=float(5*np.sin(t*1.1)))
sroot=None; sroot=sm([params(f)['rot'] for f in range(N)],3)
if __name__=='__main__':
    r=Rig(); a,b=int(sys.argv[1]),int(sys.argv[2]); st=int(sys.argv[3]) if len(sys.argv)>3 else 0
    fs=range(N) if len(sys.argv)<=4 else [int(x) for x in sys.argv[4].split(',')]
    for f in fs:
        if f%b!=a or f<st: continue
        o=r.frame(params(f)); p=o.astype('float32'); p[...,:3]*=p[...,3:]/255; p=cv2.resize(p,(1140,1368),interpolation=cv2.INTER_AREA); al=np.maximum(p[...,3:],1); q=np.dstack([np.clip(p[...,:3]*255/al,0,255),p[...,3]]).round().astype('uint8')
        Image.fromarray(q[:,:,[2,1,0,3]]).save(f'frames/{f:05d}.webp',quality=90,method=1)
    print('done',a,N)
