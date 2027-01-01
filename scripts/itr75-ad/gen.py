import sys,torch,soundfile as sf,time,os
torch.set_num_threads(2)
from chatterbox.mtl_tts import ChatterboxMultilingualTTS as C
d,tag,ref,ex,cfg,seeds,idx=sys.argv[1:8]
L=["रुको! इकतीस दिसंबर के बाद, रिफंड अटक सकता है!",
"आई टी आर अभी तक पेंडिंग? बाद में एक्स्ट्रा टैक्स और पेनल्टी, दोनों लग सकते हैं।",
"टेंशन मत लो! डिजीकनेक्ट दुकान पर, आई टी आर फाइलिंग सिर्फ पचहत्तर रुपये में!",
"ना लाइन, ना झंझट। पैन, आधार और बैंक स्टेटमेंट वॉट्सऐप करो, बाकी हम संभाल लेंगे।",
"लोन हो, वीज़ा हो, या रिफंड, आई टी आर सबके काम आता है।",
"लास्ट डेट का वेट मत करो। अभी वॉट्सऐप करो!"]
m=C.from_local(d,"cpu"); os.makedirs("takes",exist_ok=True)
if ref!='-': m.prepare_conditionals(ref,exaggeration=float(ex))
for s in seeds.split(','):
  for i in map(int,idx.split(',')):
    torch.manual_seed(int(s)*100+i);t=time.time()
    w=m.generate(L[i],language_id="hi",exaggeration=float(ex),cfg_weight=float(cfg))
    sf.write(f"takes/{tag}_s{s}_l{i}.wav",w.squeeze().numpy(),m.sr);print(tag,s,i,w.shape[-1]/m.sr,round(time.time()-t),flush=True)
