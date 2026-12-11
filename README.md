# stillness
# old_code
<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Binaural Beats Studio</title>
<style>
:root{--bg:#eef2f7;--fg:#16202e;--mut:#56637a;--card:#fff;--bd:#d5dde8;--ac:#5b4fd1;--on:#fff;--tag:#e8e5fb;
box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0c1424;--fg:#e6ecf7;--mut:#9aa8c2;--card:#141e33;--bd:#27344f;--ac:#9d93ff;--on:#0c1424;--tag:#232a52}}
:root[data-theme="dark"]{--bg:#0c1424;--fg:#e6ecf7;--mut:#9aa8c2;--card:#141e33;--bd:#27344f;--ac:#9d93ff;--on:#0c1424;--tag:#232a52}
html{scroll-padding-top:env(safe-area-inset-top,0px)}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 Georgia,"Times New Roman",serif}
main{max-width:760px;margin:0 auto;padding:20px 16px 48px}
h1{font-size:1.9rem;margin:.2em 0 .1em;letter-spacing:-.01em}
h2{font-size:1.05rem;margin:1.4em 0 .5em}
h3{font-size:1rem;margin:0 0 .5em}
.sub,.cap{color:var(--mut);font-size:.88rem;margin:.2em 0 .6em}
button,select,input{font:inherit;color:inherit}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chip{background:var(--card);border:1px solid var(--bd);border-radius:999px;padding:7px 14px;cursor:pointer}
.chip[aria-pressed=true]{background:var(--ac);color:var(--on);border-color:var(--ac)}
.card{background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:16px;margin:14px 0}
.row{display:grid;grid-template-columns:90px 1fr 80px;gap:10px;align-items:center;margin:8px 0;font-family:system-ui,sans-serif;font-size:.9rem}
.row output{text-align:right;font-variant-numeric:tabular-nums}
input[type=range]{width:100%;accent-color:var(--ac)}
.ctl{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:12px}
#play{background:var(--ac);color:var(--on);border:0;border-radius:12px;padding:12px 28px;font-weight:700;cursor:pointer;font-size:1.05rem}
select{background:var(--bg);border:1px solid var(--bd);border-radius:8px;padding:8px}
canvas{width:100%;height:auto;display:block}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.grid .card{margin:0}
@media(max-width:620px){.grid{grid-template-columns:1fr}}
.tag{display:inline-block;background:var(--tag);border-radius:6px;padding:2px 8px;font:.8rem system-ui,sans-serif;margin-top:6px}
code{font-family:ui-monospace,Menlo,monospace;font-size:.88rem;background:var(--bg);padding:1px 5px;border-radius:4px}
.m p{margin:.55em 0}
table{border-collapse:collapse;width:100%;font:.88rem system-ui,sans-serif}
td,th{border-bottom:1px solid var(--bd);padding:5px 6px;text-align:left}
:focus-visible{outline:3px solid var(--ac);outline-offset:2px}
</style></head><body><main>
<h1>Binaural Beats Studio</h1>
<p class="sub">Stereo headphones required. Keep the volume low and comfortable.</p>

<h2>Everyday states</h2><div class="chips" id="gb"></div>
<h2>Intentions</h2><div class="chips" id="gi"></div>
<div class="card" id="info"></div>

<div class="card">
 <div class="row"><label for="beat">Beat</label><input id="beat" type="range" min="0.5" max="40" step="0.5" value="10"><output id="ob"></output></div>
 <div class="row"><label for="car">Carrier</label><input id="car" type="range" min="100" max="700" step="1" value="250"><output id="oc"></output></div>
 <div class="row"><label for="vol">Volume</label><input id="vol" type="range" min="0" max="40" step="1" value="15"><output id="ov"></output></div>
 <div class="ctl"><button id="play">Play</button>
 <label>Stop after <select id="tm"><option value="0">never</option><option value="10">10 min</option><option value="20">20 min</option><option value="30">30 min</option><option value="60">60 min</option></select></label>
 <span class="sub" id="left"></span></div>
</div>

<div class="card"><h3>Waveforms: what each ear gets</h3><canvas id="c1" width="600" height="240" role="img" aria-label="Left ear wave, right ear wave and their combined beat envelope"></canvas>
<p class="cap" id="cap1"></p></div>

<div class="grid">
<div class="card"><h3>Ear-to-ear pattern</h3><canvas id="c2" width="320" height="320" role="img" aria-label="Lissajous figure of left versus right signal"></canvas>
<p class="cap">Left signal plotted against right (a Lissajous figure). Higher beat = bigger ratio difference = a different shape. Frequencies are compressed for display.</p></div>
<div class="card"><h3>Standing-wave pattern</h3><canvas id="c3" width="200" height="200" role="img" aria-label="Chladni style nodal pattern"></canvas>
<p class="cap">Illustrative only: a Chladni-style nodal pattern whose complexity grows with the beat frequency. A binaural beat is not a physical vibration, so real cymatics would not look like this.</p></div>
</div>

<div class="card m" id="math"></div>

<div class="card">
<h3>Brainwave bands (approximate; edges vary by source)</h3>
<table><tr><th>Band</th><th>Range</th><th>Commonly associated with</th></tr>
<tr><td>Delta</td><td>0.5–4 Hz</td><td>deep sleep</td></tr>
<tr><td>Theta</td><td>4–8 Hz</td><td>drowsiness, light sleep, meditative states</td></tr>
<tr><td>Alpha</td><td>8–12 Hz</td><td>relaxed wakefulness</td></tr>
<tr><td>Beta</td><td>12–30 Hz</td><td>alert, active thinking</td></tr>
<tr><td>Gamma</td><td>30+ Hz</td><td>fast activity linked to attention</td></tr></table>
<h3 style="margin-top:1em">Please read</h3>
<p class="cap">Research on binaural beats is mixed and limited: some small studies report effects on relaxation or anxiety, results for focus and memory are inconsistent, and I could not verify strong evidence for any specific preset here. Treat this as a relaxation and intention tool, not a treatment. Don't use while driving or operating machinery. If you have epilepsy or another seizure disorder, hearing problems or a psychiatric condition, check with a clinician first, and stop if anything feels uncomfortable. Animations run slowly on purpose and never flash at the real beat rate.</p>
</div>
</main>
<script>
const $=i=>document.getElementById(i),PI=Math.PI;
const BAND='Band-based preset. Evidence for effects is mixed; try it and judge for yourself.';
const SYM='Symbolic preset. There is no scientific evidence that a specific frequency produces love, gratitude or abundance. The beat and carrier here are my own choices (carriers borrowed from popular "solfeggio" labels); use it as a ritual cue alongside the intention itself.';
const P=[
['b','Deep sleep',2,200,'Delta-range beat (0.5–4 Hz), the band linked to deep sleep.'],
['b','Meditation',6,200,'Theta-range beat (4–8 Hz), linked to drowsy, meditative states.'],
['b','Reading / relax',10,250,'Alpha-range beat (8–12 Hz), linked to relaxed wakefulness.'],
['b','Focus / study',15,300,'Low-beta beat (12–30 Hz), linked to alert, active thinking.'],
['b','Gamma 40',40,400,'40 Hz is the best-known gamma target in research; whether beats entrain it is unsettled.'],
['i','Love',10,528,'A calm alpha beat on a 528 Hz carrier, which popular tradition labels "love".'],
['i','Gratitude',8,432,'Low-alpha beat on a 432 Hz carrier: a soft, settled state for a thankfulness practice.'],
['i','Compassion',6,639,'Theta beat on a 639 Hz carrier (labelled "connection" in popular tradition).'],
['i','Abundance',12,417,'Relaxed-but-alert beat on a 417 Hz carrier, for visualizing goals.'],
['i','Inner peace',5,396,'Slow theta beat on a 396 Hz carrier for quiet, release and letting go.']];
let S={beat:10,car:250,vol:15},cur=2,A=null,iv=null,endAt=0;
const band=b=>b<4?['Delta','0.5–4 Hz','deep sleep']:b<8?['Theta','4–8 Hz','drowsiness, light sleep, meditative states']:b<12?['Alpha','8–12 Hz','relaxed wakefulness']:b<30?['Beta','12–30 Hz','alert, active thinking']:['Gamma','30+ Hz','fast activity linked to attention'];
const K=()=>Math.max(2,Math.min(14,Math.round(30/S.beat)));
const f=n=>+n.toFixed(2);

P.forEach((p,i)=>{const b=document.createElement('button');b.className='chip';b.textContent=p[1];b.id='p'+i;b.onclick=()=>{cur=i;S.beat=p[2];S.car=p[3];$('beat').value=p[2];$('car').value=p[3];sync()};$(p[0]=='b'?'gb':'gi').append(b)});
['beat','car','vol'].forEach(k=>$(k).oninput=e=>{S[k]=+e.target.value;if(k!='vol')cur=-1;sync()});

function sync(){
 P.forEach((_,i)=>$('p'+i).setAttribute('aria-pressed',i==cur));
 $('ob').textContent=S.beat+' Hz';$('oc').textContent=S.car+' Hz';$('ov').textContent=S.vol+'%';
 const b=band(S.beat),p=P[cur];
 $('info').innerHTML=`<b>${p?p[1]:'Custom'}</b>: ${S.beat} Hz beat (${b[0]}), carrier ${S.car} Hz<br>${p?p[4]:'Custom mix in the '+b[0]+' range ('+b[1]+'), commonly linked to '+b[2]+'.'}<br><span class="tag">${p&&p[0]=='i'?SYM:BAND}</span>`;
 $('cap1').textContent=`One full beat period (${f(1/S.beat)} s) is shown. Carrier cycles are compressed for display: the real signal has about ${Math.round(S.car/S.beat)} carrier cycles per beat. Dashed line = the beat envelope.`;
 const c=S.car,b2=c+S.beat;
 $('math').innerHTML=`<h3>The mathematics</h3>
 <p>Left ear: <code>L(t) = sin(2π·${c}·t)</code>, so f₁ = ${c} Hz.<br>Right ear: <code>R(t) = sin(2π·${f(b2)}·t)</code>, so f₂ = ${f(b2)} Hz.</p>
 <p><b>Beat frequency:</b> <code>f_beat = |f₂ − f₁| = ${S.beat} Hz</code>, one pulse every <code>T = 1/f_beat = ${f(1/S.beat)} s</code>.</p>
 <p><b>Sum-to-product identity:</b> <code>sin A + sin B = 2·sin((A+B)/2)·cos((A−B)/2)</code>. Applied here: <code>L + R = 2·sin(2π·${f(c+S.beat/2)}·t)·cos(2π·${f(S.beat/2)}·t)</code>. That is a tone at the average pitch ${f(c+S.beat/2)} Hz multiplied by a slow envelope <code>cos(π·f_beat·t)</code>, whose size peaks f_beat = ${S.beat} times per second (the dashed line above).</p>
 <p><b>Ratio:</b> f₂/f₁ = ${(b2/c).toFixed(4)}. The two tones are nearly identical in pitch, which is why you hear one steady tone plus a slow pulse rather than two notes.</p>
 <p><b>Important caveat:</b> with headphones the two tones never mix in the air. The identity above is the envelope you would get if they did (a "monaural" beat). A true binaural beat is generally described as arising in the auditory brainstem from the phase difference between ears; I'd recommend checking a current auditory-neuroscience source for details. Beats are usually reported as easiest to perceive with carriers below roughly 1000 Hz and beat frequencies up to about 30 Hz (approximate; verify).</p>`;
 chl();
 if(A){const t=A.ctx.currentTime;A.oL.frequency.setTargetAtTime(S.car,t,.1);A.oR.frequency.setTargetAtTime(S.car+S.beat,t,.1);A.g.gain.setTargetAtTime(S.vol/100,t,.1)}
}

function start(){
 const ctx=new(window.AudioContext||window.webkitAudioContext)(),g=ctx.createGain(),oL=ctx.createOscillator(),oR=ctx.createOscillator(),pl=ctx.createStereoPanner(),pr=ctx.createStereoPanner();
 pl.pan.value=-1;pr.pan.value=1;oL.frequency.value=S.car;oR.frequency.value=S.car+S.beat;
 g.gain.value=0;oL.connect(pl).connect(g);oR.connect(pr).connect(g);g.connect(ctx.destination);
 oL.start();oR.start();g.gain.setTargetAtTime(S.vol/100,ctx.currentTime,.8);
 A={ctx,g,oL,oR};$('play').textContent='Stop';
 const m=+$('tm').value;endAt=m?Date.now()+m*60000:0;
 iv=setInterval(()=>{if(!endAt){$('left').textContent='';return}const s=Math.max(0,Math.round((endAt-Date.now())/1000));$('left').textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+' left';if(!s)stop()},500);
}
function stop(){
 if(!A)return;const a=A;A=null;clearInterval(iv);$('left').textContent='';$('play').textContent='Play';
 a.g.gain.setTargetAtTime(0,a.ctx.currentTime,.25);setTimeout(()=>{a.oL.stop();a.oR.stop();a.ctx.close()},1500);
}
$('play').onclick=()=>A?stop():start();

const C={l:'#3b82f6',r:'#ec4899',s:'#8b5cf6',t:'#888'};
function wave(t){
 const x=$('c1').getContext('2d'),W=600,k=K(),u=(t/6000)%1,two=2*PI;
 x.clearRect(0,0,W,240);x.font='12px system-ui';x.lineWidth=2;
 const R=[['Left ear (f₁)',C.l,s=>Math.sin(two*k*s)],['Right ear (f₂)',C.r,s=>Math.sin(two*(k+1)*s)],['Combined (L+R)/2 and envelope',C.s,s=>Math.sin(two*(k+.5)*s)*Math.cos(PI*s)]];
 R.forEach((r,i)=>{const cy=46+i*76;x.fillStyle=C.t;x.fillText(r[0],6,cy-32);x.strokeStyle=r[1];x.setLineDash([]);x.beginPath();
  for(let j=0;j<=W;j++){const y=cy-26*r[2](j/W);j?x.lineTo(j,y):x.moveTo(j,y)}x.stroke();
  if(i==2){x.setLineDash([5,5]);x.lineWidth=1;[1,-1].forEach(sg=>{x.beginPath();for(let j=0;j<=W;j++){const y=cy-sg*26*Math.abs(Math.cos(PI*j/W));j?x.lineTo(j,y):x.moveTo(j,y)}x.stroke()});x.lineWidth=2;x.setLineDash([]);
   x.fillStyle=C.s;x.beginPath();x.arc(u*W,cy-26*Math.abs(Math.cos(PI*u)),4+5*Math.abs(Math.cos(PI*u)),0,two);x.fill()}});
 x.strokeStyle=C.t;x.lineWidth=1;x.beginPath();x.moveTo(u*W,8);x.lineTo(u*W,232);x.stroke();
}
function liss(t){
 const x=$('c2').getContext('2d'),k=K(),ph=t/6000*2*PI;x.clearRect(0,0,320,320);x.strokeStyle=C.s;x.lineWidth=1.6;x.beginPath();
 for(let i=0;i<=1600;i++){const a=i/1600*2*PI,X=160+145*Math.sin(k*a),Y=160+145*Math.sin((k+1)*a+ph);i?x.lineTo(X,Y):x.moveTo(X,Y)}x.stroke();
}
function chl(){
 const x=$('c3').getContext('2d'),N=200,im=x.createImageData(N,N),n=Math.max(1,Math.round(S.beat/3))+1,m=n+1;
 for(let j=0;j<N;j++)for(let i=0;i<N;i++){const X=i/N,Y=j/N,v=Math.cos(n*PI*X)*Math.cos(m*PI*Y)-Math.cos(m*PI*X)*Math.cos(n*PI*Y);im.data.set([139,92,246,Math.exp(-Math.abs(v)*7)*255],4*(j*N+i))}
 x.putImageData(im,0,0);
}
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
function loop(t){C.t=getComputedStyle(document.body).getPropertyValue('--mut')||'#888';const tt=still?1500:t;wave(tt);liss(tt);if(!still)requestAnimationFrame(loop)}
sync();requestAnimationFrame(loop);
</script></body></html>
