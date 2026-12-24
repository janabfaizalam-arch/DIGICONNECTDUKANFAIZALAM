import cv2,numpy as np
cv2.setNumThreads(1)
W,H=1500,1800   # canvas in 2x reference px (x offset 0)
def load():
    im=cv2.imread('up2.png')[:H,:W].astype('float32'); a=np.load('a.npy')[:H,:W]; a=np.clip((a-.35)/.5,0,1).astype('float32')
    keep=np.zeros((H,W),'uint8')
    cv2.fillPoly(keep,[np.array([(60,780),(170,760),(230,300),(420,60),(900,60),(1040,400),(1100,700),(1060,900),(1120,985),(1498,1000),(1498,1330),(1370,1640),(1120,1660),(1100,H),(380,H),(380,1430),(60,1420)],'int32')],1)
    a*=keep
    add=np.zeros((H,W),'uint8')
    dome=[(450,127),(500,105),(550,85),(600,71),(650,70),(700,76),(750,87),(800,104),(850,250),(420,250)]
    sh=[(940,968),(996,981),(1040,996),(1071,1017),(1101,1040),(1086,1092),(1046,1292),(890,1292),(896,1067),(940,1050)]
    for p in(dome,sh): cv2.fillPoly(add,[np.array(p,'int32')],255,cv2.LINE_AA)
    body=[(480,1000),(900,1000),(1000,1300),(1000,1600),(480,1600)]; cv2.fillPoly(add,[np.array(body,'int32')],255)
    a=np.maximum(a,cv2.GaussianBlur(add,(0,0),1.2)/255.)
    a[1772:]=0
    return im,a
def membrane(im,mask):
    ys,xs=np.where(mask); y0,y1,x0,x1=ys.min()-3,ys.max()+4,xs.min()-3,xs.max()+4
    p=im[y0:y1,x0:x1].copy(); m=mask[y0:y1,x0:x1]>0
    from scipy.sparse import lil_matrix,csr_matrix; from scipy.sparse.linalg import splu
    idx=-np.ones(m.shape,int); idx[m]=np.arange(m.sum()); n=m.sum(); r,c,v=[],[],[]; b=np.zeros((n,3)); yy,xx=np.where(m); I=idx[yy,xx]
    for dy,dx in((1,0),(-1,0),(0,1),(0,-1)):
        q=idx[yy+dy,xx+dx]; k=q>=0; r+=list(I[k]);c+=list(q[k]);v+=[-1]*k.sum(); np.add.at(b,I[~k],p[yy[~k]+dy,xx[~k]+dx])
    r+=list(range(n));c+=list(range(n));v+=[4]*n
    s=splu(csr_matrix((v,(r,c)),(n,n)).tocsc()).solve(b); p[m]=s; o=im.copy(); o[y0:y1,x0:x1]=p; return o
ax=np.array([124.5,-23.]);ax/=np.linalg.norm(ax);ay=np.array([-ax[1],ax[0]])
MC=np.array([372.7*2,379.5*2])          # midpoint of mouth corners
EYES=[((293.5,331.5),(39,39)),((427.5,306.5),(33.5,38))]
class Rig:
    def __init__(s):
        im,a=load(); s.a=a
        m=np.zeros((H,W),'uint8')
        # original mouth + lip rim + corner creases
        u=np.linspace(-1,1,60); top=[MC+ax*(x*134)+ay*(-14+26*(1-x*x)-12*abs(x)**6) for x in u]; bot=[MC+ax*(x*134)+ay*(130*(1-abs(x)**2.3)+12) for x in u[::-1]]
        cv2.fillPoly(m,[np.array(top+bot,'int32')],1)
        for c in(-1,1): cv2.circle(m,tuple(int(v) for v in MC+ax*(c*126)+ay*-6),36,1,-1)
        s.skin=membrane(im,m); g=np.random.default_rng(1).normal(0,1.0,(H,W,1)); s.skin+=g*m[...,None]
        # eyelid versions
        e=np.zeros((H,W),'uint8')
        for (cx,cy),(rx,ry) in EYES: cv2.ellipse(e,(int(cx*2),int(cy*2)),(int(rx*2+7),int(ry*2+7)),0,0,360,1,-1)
        s.lid=membrane(s.skin,e)*np.array([.955,.965,.975],'float32')
        Y,X=np.mgrid[0:H,0:W].astype('float32'); s.X,s.Y=X,Y
        ss=lambda v,a,b:(lambda t:t*t*(3-2*t))(np.clip((v-a)/(b-a),0,1))
        thumb=np.exp(-(((X-250)/170)**2+((Y-1010)/210)**2)**2)
        s.wh=(1-ss(Y,860,1120))*(1-thumb)
        d=np.hypot(X-330,Y-1330); s.warm=ss(d,60,300)*(1-ss(X,390,470))*(1-ss(Y,1330,1500))*ss(Y,740,800)
        O=np.array([40,760]); pg=lambda L:np.array(L,'int32')+O.astype('int32')
        fist=pg([(210,56),(240,66),(260,100),(264,140),(259,180),(257,209),(285,213),(310,236),(322,265),(320,290),(307,303),(317,325),(315,350),(300,362),(303,388),(298,408),(278,432),(278,458),(264,483),(225,489),(200,498),(160,492),(120,462),(100,420),(96,320),(130,236),(165,212),(183,170),(172,90),(185,62)])
        P=np.zeros((H,W),'uint8'); cv2.fillPoly(P,[fist],255,cv2.LINE_AA); P=cv2.GaussianBlur(cv2.dilate(P,np.ones((3,3))),(0,0),.9)/255.
        A=np.zeros((H,W),'uint8'); cv2.fillPoly(A,[pg([(78,400),(110,350),(160,325),(230,320),(290,372),(290,500),(80,500)])],255,cv2.LINE_AA)
        B=np.zeros((H,W),'uint8'); cv2.fillPoly(B,[pg([(330,268),(312,285),(292,330),(285,365),(292,378),(340,420),(340,300)])],255,cv2.LINE_AA)
        near=P>.3
        un=s.skin.copy(); hole=(near&(A+B>0)).astype('uint8'); yy=slice(1000,1300);xx=slice(300,420)
        un[yy,xx]=cv2.inpaint(np.clip(s.skin[yy,xx],0,255).astype('uint8'),(near[yy,xx]).astype('uint8'),4,cv2.INPAINT_TELEA)
        row=s.skin[1268:1280,100:360].mean(0); row=cv2.GaussianBlur(row[None],(0,0),14)[0]*1.09
        sel=near[1070:1270,100:330]&(A[1070:1270,100:330]>0); un[1070:1270,100:330]=np.where(sel[...,None],np.broadcast_to(row[None,:230],(200,230,3)),un[1070:1270,100:330])
        s.under=un; F=np.maximum(A,B)/255.
        s.arma=(s.a*P).astype('float32'); s.bodya=np.maximum(s.a*(1-P)*(1-((X>90)&(X<np.where(Y<885,297,318))&(Y>780)&(Y<1085))),F*(near)).astype('float32'); s.near=near; s.warm=np.ones((H,W),'float32')
        s.wb=ss(-Y,-1800,-1100)
        G=lambda cx,cy,r1,r2:np.exp(-((X-cx)/r1)**2-((Y-cy)/r2)**2)
        s.bl_o=G(500,560,60,60);s.bl_i=G(620,510,60,60);s.br_i=G(795,470,55,55);s.br_o=G(895,460,55,60)
        s.jaw=G(760,900,190,95)
        s.mx0,s.mx1,s.my0,s.my1=560,930,650,930
    def mouth(s,img,op,wd,rd,sm):
        """op 0..1 open, wd half width px, rd 0..1 rounding, sm smile lift"""
        x0,y0=s.mx0,s.my0; S=3; h,w=(s.my1-y0)*S,(s.mx1-x0)*S
        P=lambda pts:np.array([((MC+ax*p[0]+ay*p[1])-(x0,y0))*S*8 for p in pts]).round().astype('int32')
        n=np.linspace(-1,1,50); hw=wd*(1-.42*rd); lift=sm*26; HH=op*118*(1+.05*rd)
        base=lambda x:22-lift*x*x
        up=lambda x:base(x)-HH*(.10+.28*rd)*np.sqrt(max(0,1-x*x))
        lo=lambda x:base(x)+HH*(1-abs(x)**(2.3-.2*rd))**(1-.4*rd)
        U=[(x*hw,up(x)) for x in n]; Lw=[(x*hw,lo(x)) for x in n]
        patch=cv2.resize(img[y0:s.my1,x0:s.mx1],(w,h),interpolation=cv2.INTER_LINEAR)
        def blend(mask,col,k=1.):
            nonlocal patch
            m=(mask.astype('float32')/255*k)[...,None]; patch=patch*(1-m)+np.array(col,'float32')*m
        def fill(pts):
            m=np.zeros((h,w),'uint8'); cv2.fillPoly(m,[P(pts)],255,cv2.LINE_AA,3); return m
        def line(pts,t):
            m=np.zeros((h,w),'uint8'); cv2.polylines(m,[P(pts)],False,255,int(t*S),cv2.LINE_AA,3); return m
        # soft lower lip light + shade
        sh=[(x*hw*.62,lo(x*.62)+13+4*op) for x in n]; blend(cv2.GaussianBlur(line(sh,9),(0,0),4*S),(60,110,190),.30)
        hl=[(x*hw*.6,lo(x*.6)+5.5) for x in n]; blend(cv2.GaussianBlur(line(hl,4),(0,0),1.6*S),(185,214,252),.5)
        for c in(-1,1):
            q=[(c*hw+dx*c,base(1)+dy) for dx,dy in((-2,3),(4,-3),(7,-10))]; blend(cv2.GaussianBlur(line(q,4),(0,0),2*S),(55,100,175),.55*(.4+.6*max(0,sm)))
        if HH>4:
            M=fill(U+Lw[::-1]); blend(cv2.GaussianBlur(cv2.dilate(M,np.ones((5*S,5*S))),(0,0),1.6*S),(70,115,190),.55)
            blend(M,(14,8,62)); inside=cv2.erode(M,np.ones((2*S+1,2*S+1)))
            # tongue
            th=HH*.52; tw=hw*(.62-.1*rd); yb=lo(0)
            T=fill([(np.cos(t)*tw,yb-th*.18+np.sin(t)*-th*.62*(1-.10*np.exp(-(np.cos(t)/.18)**2))) for t in np.linspace(0,2*np.pi,60)])
            T=cv2.GaussianBlur(cv2.min(T,inside),(0,0),1.0*S)
            if op>.22: blend(T,(88,100,226)); 
            hi=cv2.GaussianBlur(line([(x*tw*.6,yb-th*.52) for x in(-1,1)],4),(0,0),4*S); 
            if op>.35: blend(cv2.min(hi,inside),(140,160,250),.6)
            # teeth
            tt=min(25,HH*.42)*(1-.55*rd); k=.80
            tp=[(x*hw*k,up(x*k)-3) for x in n]+[(x*hw*k*.985,up(x*k)+tt*(1-.35*abs(x)**6)) for x in n[::-1]]
            D=cv2.GaussianBlur(cv2.min(fill(tp),inside),(0,0),.7*S); blend(D,(238,242,247))
            shd=cv2.GaussianBlur(line(U,5),(0,0),2.5*S); blend(cv2.min(shd,inside),(20,20,60),.45)
        else:
            blend(cv2.GaussianBlur(line(U,3.2+HH*.8),(0,0),.8*S),(28,38,95),.95)
        img[y0:s.my1,x0:s.mx1]=cv2.resize(patch,(s.mx1-x0,s.my1-y0),interpolation=cv2.INTER_AREA)
    def frame(s,p,out=None):
        """p: open,wide,round,smile,blink,brow(raise),worry,rot(deg),hx,hy,arm(deg),breath,sway"""
        g=lambda k,d=0.:p.get(k,d)
        img=s.skin.copy(); s.mouth(img,g('open'),g('wide',100),g('round'),g('smile',.5))
        b=g('blink')
        if b>.02:
            for (cx,cy),(rx,ry) in EYES:
                cx,cy,rx,ry=cx*2,cy*2,rx*2+6,ry*2+6; ya,yb,xa,xb=int(cy-ry-3),int(cy+ry+3),int(cx-rx-3),int(cx+rx+3)
                X,Y=s.X[ya:yb,xa:xb],s.Y[ya:yb,xa:xb]
                el=np.clip((1-np.sqrt(((X-cx)/rx)**2+((Y-cy)/ry)**2))*rx/1.5,0,1)
                t=(X-cx)/rx; edge=cy-ry+(2*ry*.80)*b + (1-t*t)*ry*.34*(2*b-1) -(X-cx)*.16
                lidm=np.clip((edge-Y)/1.5+.5,0,1)*el
                lash=np.clip(1-abs(Y-edge)/(4.5),0,1)*np.clip(el*3,0,1)*np.clip((1.02-abs(t))*6,0,1)
                r=img[ya:yb,xa:xb]; r[:]=r*(1-lidm[...,None])+s.lid[ya:yb,xa:xb]*lidm[...,None]; r[:]=r*(1-lash[...,None])+np.array([22,26,42.])*lash[...,None]
        # displacement (inverse map)
        br,wo=g('brow')*16,g('worry')*15
        dy=-(br*(s.bl_o+s.bl_i+s.br_i+s.br_o)*.8) - wo*(s.bl_i+s.br_i) + wo*.7*(s.bl_o+s.br_o)
        dy=dy+g('open')*15*s.jaw
        mx,my=s.X.copy(),s.Y-dy
        def rot(mx,my,cx,cy,deg,w,tx=0,ty=0):
            th=-np.deg2rad(deg)*w; c,sn=np.cos(th),np.sin(th); x,y=mx-cx-tx*w,my-cy-ty*w
            return cx+x*c-y*sn, cy+x*sn+y*c
        # order: outermost motion first
        X,Y=s.X,s.Y
        X1=X-g('sway')*s.wb; Y1=Y-g('breath')*s.wb
        X2,Y2=rot(X1,Y1,740,960,g('rot'),s.wh,g('hx'),g('hy'))
        def samp(X3,Y3,A,im=None):
            X3,Y3=X3.astype('float32'),Y3.astype('float32'); d=cv2.remap(dy.astype('float32'),X3,Y3,1); Y4=(Y3-d).astype('float32')
            return cv2.remap((img if im is None else im).astype('float32'),X3,Y4,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE), cv2.remap(A,X3,Y4,1)[...,None]
        bim=img.copy(); z=(slice(780,1290),slice(90,400)); bim[z]=np.where(s.near[z][...,None],s.under[z],bim[z]); c0,a0=samp(X2,Y2,s.bodya,bim)
        yy=slice(700,1430); xx=slice(0,520)
        AX,AY=rot(X1[yy,xx],Y1[yy,xx],235,1235,g('arm'),s.warm[yy,xx]); c1,a1=samp(AX,AY,s.arma)
        A0=a0[yy,xx]; ao=a1+A0*(1-a1); c0[yy,xx]=np.where(ao>1e-3,(c1*a1+c0[yy,xx]*A0*(1-a1))/np.maximum(ao,1e-3),c0[yy,xx]); a0[yy,xx]=ao
        rgb,al=c0,a0[...,0]
        o=np.dstack([np.clip(rgb,0,255),np.clip(al,0,1)*255]).astype('uint8')
        return o
if __name__=='__main__':
    import time
    r=Rig(); T=[dict(open=.9,wide=122,smile=1,round=0),dict(open=0,wide=95,smile=.6),dict(open=.6,wide=100,round=1,smile=.1,brow=1,rot=-3),dict(open=.35,wide=112,smile=.4,worry=1,rot=3,blink=.5),dict(open=.15,wide=115,smile=.7,blink=1,arm=8),dict(open=.7,wide=104,smile=.3,worry=.6,brow=.6,arm=11)]
    rows=[]
    for t in T:
        a=time.time(); f=r.frame(t); print(time.time()-a); al=f[...,3:]/255.; o=f[...,:3]*al+np.array([250,225,200])*(1-al); rows.append(cv2.resize(o[760:1460,40:540],None,fx=1,fy=1,interpolation=3))
    cv2.imwrite('t.png',np.vstack([np.hstack(rows[:3]),np.hstack(rows[3:])]))
