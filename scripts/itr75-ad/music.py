import json,numpy as np,soundfile as sf,sys
SR=44100; T=json.load(open('timeline.json')); D=T['dur']; n=int(D*SR); L=T['lines']; t=np.arange(n)/SR; mus=np.zeros(n); fx=np.zeros(n); rng=np.random.default_rng(2)
def put(b,x,at,g=1):
    k=int(at*SR); 
    if k<0 or k>=n: return
    m=min(len(x),n-k); b[k:k+m]+=x[:m]*g
hz=lambda m:440*2**((m-69)/12)
def pluck(m,d=.5):
    x=np.arange(int(d*SR))/SR; f=hz(m); return (np.sin(2*np.pi*f*x)+.35*np.sin(4*np.pi*f*x)*np.exp(-x*9)+.15*np.sin(6*np.pi*f*x)*np.exp(-x*16))*np.exp(-x*6.5)*np.minimum(1,x*300)
def pad(ms,d):
    x=np.arange(int(d*SR))/SR; e=np.minimum(1,x/.25)*np.minimum(1,(d-x)/.3); return sum(np.sin(2*np.pi*hz(m)*x+.4*np.sin(2*np.pi*.3*x)) for m in ms)*e/len(ms)
kick=lambda:(lambda x:np.sin(2*np.pi*(48*x+9*(1-np.exp(-x*28))))*np.exp(-x*13))(np.arange(int(.3*SR))/SR)
hat=lambda:rng.normal(0,1,int(.05*SR))*np.exp(-np.arange(int(.05*SR))/SR*90)
B=60/104; sol=L[2]['start']
# tension part: minor pulse + ticking; then bright major groove
b=0.;i=0
while b<sol-.05: put(mus,pluck(45 if (i//8)%2==0 else 44,.4),b,.5); put(mus,hat(),b+B/2,.10); put(mus,pluck(69+(i%2)*3,.25),b,.12); b+=B/1; i+=1
put(mus,pad([45,52,57,60],min(sol,sol)),0,.35)
ch=[[48,55,64,67],[43,55,62,67],[45,57,60,64],[41,53,60,65]]; b=sol;k=0
while b<D-.2:
    c=ch[k%4]; put(mus,pad([x for x in c],4*B+.2),b,.32)
    for s in range(8): put(mus,pluck(c[1+[0,1,2,1,2,1,0,2][s]%3]+12,.45),b+s*B/2,.24)
    for s in range(4): put(mus,kick(),b+s*B,.55); put(mus,hat(),b+s*B+B/2,.12)
    put(mus,pluck(c[0]-12 if c[0]>45 else c[0],.8),b,.55); b+=4*B;k+=1
mus*=np.minimum(1,(D-t)/1.0)
def whoosh(d=.4):
    x=np.arange(int(d*SR)); z=rng.normal(0,1,len(x)); c=np.cumsum(z-z.mean()); a=np.abs(np.fft.rfftfreq(len(x),1/SR)); F=np.fft.rfft(z); F*=np.exp(-((a-1500)/1100)**2); z=np.fft.irfft(F,len(x)); return z/abs(z).max()*np.sin(np.pi*x/len(x))**2
pop=lambda:(lambda x:np.sin(2*np.pi*(420*x+900*x*x*4))*np.exp(-x*38))(np.arange(int(.13*SR))/SR)
def ding():
    x=np.arange(int(1.0*SR))/SR; return sum(g*np.sin(2*np.pi*f*x) for f,g in((1318.5,1),(1975.5,.6),(2637,.35)))*np.exp(-x*4.5)*np.minimum(1,x*400)
boom=lambda:(lambda x:np.sin(2*np.pi*(38*x+14*(1-np.exp(-x*12))))*np.exp(-x*4.5))(np.arange(int(.8*SR))/SR)
W={}
for i,l in enumerate(L):
    for c in l['chunks']:
        for w in c: W.setdefault((i,w['cap'].strip(',.!?')),w['a'])
json.dump({f'{a}|{b}':v for (a,b),v in W.items()},open('marks.json','w'))
put(fx,boom(),0,.8)
for l in L[1:]: put(fx,whoosh(),l['start']-.28,.30)
for k in((0,'December'),(1,'extra tax'),(1,'penalty'),(3,'PAN'),(3,'Aadhaar'),(3,'bank'),(4,'Loan'),(4,'visa'),(4,'refund'),(5,'WhatsApp')): put(fx,pop(),W[k]-.04,.45)
put(fx,ding(),W[(2,'₹75')],.42); put(fx,boom(),W[(2,'₹75')],.5); put(fx,ding(),W[(3,'sambhal lenge')]+.3,.25); put(fx,ding(),W[(5,'WhatsApp')]+.1,.25)
v,sr=sf.read('voice.wav'); v=np.interp(t,np.arange(len(v))/sr,v)
e=np.convolve(np.abs(v),np.ones(4410)/4410,'same'); duck=1-.55*np.clip(e/.05,0,1); duck=np.convolve(duck,np.ones(6000)/6000,'same')
mus=mus/np.abs(mus).max(); x=v*2.0+mus*.17*duck+fx*.26
sf.write('mix_raw.wav',np.tanh(x*.95),SR)
