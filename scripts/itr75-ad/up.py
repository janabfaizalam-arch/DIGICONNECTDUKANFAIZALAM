import torch,cv2,numpy as np
from spandrel import ModelLoader
torch.set_num_threads(3)
m=ModelLoader().load_from_file('../esr.pth').eval()
im=cv2.imread('ref.png')[:, :790]
t=torch.from_numpy(im[:,:,::-1].copy()).permute(2,0,1)[None].float()/255
out=torch.zeros(1,3,im.shape[0]*2,im.shape[1]*2)
P=16;T=256
with torch.no_grad():
  for y in range(0,im.shape[0],T):
    for x in range(0,im.shape[1],T):
      y0,x0=max(0,y-P),max(0,x-P);y1,x1=min(im.shape[0],y+T+P),min(im.shape[1],x+T+P)
      p=t[:,:,y0:y1,x0:x1]; ph,pw=p.shape[2]%2,p.shape[3]%2
      p=torch.nn.functional.pad(p,(0,pw,0,ph),mode='replicate'); o=m(p)
      ye,xe=min(im.shape[0],y+T),min(im.shape[1],x+T)
      out[:,:,y*2:ye*2,x*2:xe*2]=o[:,:,(y-y0)*2:(ye-y0)*2,(x-x0)*2:(xe-x0)*2]
cv2.imwrite('up2.png',(out[0].clamp(0,1).permute(1,2,0).numpy()[:,:,::-1]*255).round().astype('uint8'))
