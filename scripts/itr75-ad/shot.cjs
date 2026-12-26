const {chromium}=require('playwright'),fs=require('fs'),{spawn}=require('child_process');
(async()=>{const [,,mode,...r]=process.argv;const T=JSON.parse(fs.readFileSync('timeline.json'));const NF=Math.floor(T.dur*30);if(mode==='s')fs.writeFileSync('data.js','const T='+JSON.stringify(T)+',NF='+NF);
const b=await chromium.launch(),p=await b.newPage({viewport:{width:1080,height:1920}});p.on('pageerror',e=>console.log('ERR',e.message));await p.goto('file://'+process.cwd()+'/reel.html'+(process.env.FEED?'#feed':''));await p.evaluate(()=>window.ready);
if(mode==='s'){for(const t of r){await p.evaluate(t=>window.render(t),+t);await p.screenshot({path:`shot_${t}.jpg`,type:'jpeg',quality:85})}}
else{const [a,z,out]=[+r[0],+r[1],r[2]];const ff=spawn('ffmpeg',['-y','-v','error','-f','image2pipe','-c:v','mjpeg','-framerate','30','-i','-','-c:v','libx264','-preset','veryfast','-crf','14','-pix_fmt','yuv420p','-threads','1',out],{stdio:['pipe','inherit','inherit']});
for(let i=a;i<Math.min(z,NF);i++){await p.evaluate(t=>window.render(t),i/30);const s=await p.screenshot({type:'jpeg',quality:96,clip:process.env.FEED?{x:0,y:226,width:1080,height:1350}:undefined});if(!ff.stdin.write(s))await new Promise(r=>ff.stdin.once('drain',r))}ff.stdin.end();await new Promise(r=>ff.on('close',r));console.log('ok',out)}
await b.close()})()
