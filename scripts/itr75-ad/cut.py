import onnxruntime as ort,cv2,numpy as np
im=cv2.imread('up2.png'); h,w=im.shape[:2]
so=ort.SessionOptions(); so.intra_op_num_threads=2
s=ort.InferenceSession('isnet.onnx',so)
x=cv2.resize(im,(1024,1024))[:,:,::-1].astype('float32')/255-0.5
a=s.run(None,{s.get_inputs()[0].name:x.transpose(2,0,1)[None]})[0][0,0]
a=(a-a.min())/(a.max()-a.min()); a=cv2.resize(a,(w,h),interpolation=cv2.INTER_CUBIC)
np.save('a.npy',a)
a=np.clip((a-.25)/.6,0,1)
bg=np.full_like(im,(60,160,60)); o=(im*a[...,None]+bg*(1-a[...,None])).astype('uint8'); cv2.imwrite('cutprev.png',cv2.resize(o,None,fx=.6,fy=.6,interpolation=3))
