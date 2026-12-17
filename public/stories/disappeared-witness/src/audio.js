/* =====================================================================
   幻光 · 程序化音频引擎  v2
   全部由 Web Audio 实时合成：零音频文件、零外链、零依赖。
   层级：音色（加法合成）→ 段落（每 8 小节换织体）→ 音乐总线
        ＋ 环境音层（每站一条，交叉淡化）
        ＋ 音效层（16 种，短、克制）
        ＋ 程序化混响 + 三段均衡 + 旁白压低（ducking）
   ===================================================================== */

const AU={
  ctx:null,master:null,comp:null,eq1:null,eq2:null,mus:null,musLP:null,sfx:null,amb:null,rv:null,
  vol:.8,mvol:.5,warm:.62,muted:false,ready:false,noise:null,
  cur:null,curId:null,ambNode:null,ambId:null,duckT:null,lastDuck:0
};
const auF=m=>440*Math.pow(2,(m-69)/12);
const auRnd=(a,b)=>a+Math.random()*(b-a);
/* 亮暗：一条低通，0=很暗（闷在屋里），1=很亮 */
const auWarmF=m=>900*Math.pow(2,Math.max(0,Math.min(1,m))*3.2);

/* ---------------- 基础素材 ---------------- */
function auNoiseBuf(c){
  if(AU.noise&&AU.noise.sampleRate===c.sampleRate)return AU.noise;
  const n=Math.floor(c.sampleRate*2),b=c.createBuffer(1,n,c.sampleRate),d=b.getChannelData(0);
  for(let i=0;i<n;i++)d[i]=Math.random()*2-1;
  AU.noise=b;return b;
}
/* 混响脉冲：预延迟 + 高低频分别衰减（高频先掉，尾巴才是软的） */
function auIR(c,sec,dec){
  const r=c.sampleRate,n=Math.floor(r*sec),b=c.createBuffer(2,n,r);
  const pre=Math.floor(r*.016);
  for(let ch=0;ch<2;ch++){
    const d=b.getChannelData(ch);
    let lp=0;
    for(let i=0;i<n;i++){
      if(i<pre){d[i]=0;continue;}
      const t=(i-pre)/(n-pre);
      const k=.62-.5*t;                      /* 越往后越暗 */
      lp=lp+(Math.random()*2-1-lp)*k;
      d[i]=lp*Math.pow(1-t,dec)*Math.min(1,t*30);
    }
  }
  return b;
}

/* ---------------- 初始化 ---------------- */
function auInit(){
  if(AU.ctx)return AU.ctx;
  const AC=window.AudioContext||window.webkitAudioContext;
  if(!AC)return null;
  let c;try{c=new AC();}catch(_){return null;}
  AU.ctx=c;

  /* 主链：master → 高通(去隆隆) → 低架(去闷) → 高架(去刺) → 压缩 → 输出 */
  const master=c.createGain();master.gain.value=AU.muted?0:AU.vol;
  const hp=c.createBiquadFilter();hp.type='highpass';hp.frequency.value=32;hp.Q.value=.6;
  const lo=c.createBiquadFilter();lo.type='lowshelf';lo.frequency.value=220;lo.gain.value=-1.5;
  const hi=c.createBiquadFilter();hi.type='highshelf';hi.frequency.value=6800;hi.gain.value=-2.5;
  const comp=c.createDynamicsCompressor();
  comp.threshold.value=-16;comp.knee.value=24;comp.ratio.value=3.2;comp.attack.value=.006;comp.release.value=.32;
  master.connect(hp);hp.connect(lo);lo.connect(hi);hi.connect(comp);comp.connect(c.destination);
  AU.master=master;AU.comp=comp;

  /* 混响 */
  const rv=c.createConvolver();
  try{rv.buffer=auIR(c,2.4,3.0);}catch(_){}
  const rvOut=c.createGain();rvOut.gain.value=.5;
  rv.connect(rvOut);rvOut.connect(master);AU.rv=rv;

  /* 音乐总线：gain → 亮暗低通 → 主链 */
  const mus=c.createGain();mus.gain.value=AU.mvol;
  const musLP=c.createBiquadFilter();musLP.type='lowpass';musLP.Q.value=.5;
  musLP.frequency.value=auWarmF(AU.warm);
  mus.connect(musLP);musLP.connect(master);
  const mSend=c.createGain();mSend.gain.value=(STYLE[AU.style]||STYLE.keys).rev;
  mus.connect(mSend);mSend.connect(rv);
  AU.mus=mus;AU.musLP=musLP;AU.mSend=mSend;

  /* 环境音总线（比音乐更干、更轻） */
  const amb=c.createGain();amb.gain.value=(AU._av!=null?AU._av:.9);amb.connect(master);
  const aSend=c.createGain();aSend.gain.value=.3;amb.connect(aSend);aSend.connect(rv);
  AU.amb=amb;

  /* 音效总线 */
  const sfx=c.createGain();sfx.gain.value=(AU._sv!=null?AU._sv:.95);sfx.connect(master);
  const sSend=c.createGain();sSend.gain.value=.13;sfx.connect(sSend);sSend.connect(rv);
  AU.sfx=sfx;

  /* 黑胶底噪：常驻，只有 Lofi 档打开 */
  const vn=c.createBufferSource();vn.buffer=auNoiseBuf(c);vn.loop=true;
  const vf=c.createBiquadFilter();vf.type='highpass';vf.frequency.value=2100;
  const vg=c.createGain();vg.gain.value=0;
  vn.connect(vf);vf.connect(vg);vg.connect(master);vn.start();
  AU.vinyl=vg;

  AU.ready=true;
  return c;
}
function auResume(){
  const c=auInit();if(!c)return;
  if(c.state==='suspended'){
    try{c.resume().then(()=>{ if(AU.cur)AU.cur.next=c.currentTime+.3; }).catch(()=>{});}catch(_){}
  }
}

/* ---------------- 发声体 ----------------
   o: {t,f,f2,dur,g,a,sus,type,partials:[{r,g,d,det}],cut,cut2,q,ftype,pan,noise} */
function auVoice(bus,o){
  const c=AU.ctx;if(!c||!bus)return;
  const t0=(o.t!=null?o.t:c.currentTime);
  const dur=Math.max(.05,o.dur||.5);
  const a=Math.max(.0015,Math.min(o.a!=null?o.a:.01,dur*.6));
  const peak=Math.max(.0004,o.g||.07);

  let out=bus;
  if(o.cut){
    const f=c.createBiquadFilter();
    f.type=o.ftype||'lowpass';
    f.frequency.setValueAtTime(Math.max(60,o.cut),t0);
    if(o.cut2)f.frequency.exponentialRampToValueAtTime(Math.max(60,o.cut2),t0+dur);
    f.Q.value=(o.q!=null?o.q:.7);
    f.connect(bus);out=f;
  }
  if(o.pan!=null&&c.createStereoPanner){
    const p=c.createStereoPanner();p.pan.value=Math.max(-1,Math.min(1,o.pan));
    p.connect(out);out=p;
  }
  const kill=[];
  const envFor=(pk,d)=>{
    const g=c.createGain();
    if(o.sus){
      g.gain.setValueAtTime(.0001,t0);
      g.gain.linearRampToValueAtTime(pk,t0+a);
      g.gain.setValueAtTime(pk,t0+dur*.72);
      g.gain.exponentialRampToValueAtTime(.0001,t0+dur);
    }else{
      g.gain.setValueAtTime(.0001,t0);
      g.gain.exponentialRampToValueAtTime(pk,t0+a);
      g.gain.exponentialRampToValueAtTime(.0001,t0+Math.max(a+.02,d));
    }
    g.connect(out);kill.push(g);return g;
  };
  const go=(src,d)=>{try{src.start(t0);src.stop(t0+d+.06);}catch(_){}};

  if(o.type==='noise'){
    const s=c.createBufferSource();s.buffer=auNoiseBuf(c);s.loop=true;
    if(o.rate)s.playbackRate.value=o.rate;
    s.connect(envFor(peak,dur));go(s,dur);kill.push(s);
  }else{
    const parts=o.partials||[{r:1,g:1}];
    parts.forEach(p=>{
      const one=(typeof p==='number')?{r:p,g:1}:p;
      const pg=(one.g==null)?1:one.g;
      if(!pg)return;
      const osc=c.createOscillator();
      osc.type=o.type||'sine';
      const fr=o.f*one.r;
      osc.frequency.setValueAtTime(fr,t0);
      if(o.f2)osc.frequency.exponentialRampToValueAtTime(o.f2*one.r,t0+(o.gl||dur*.8));
      osc.detune.value=(one.det||0)+(o.det?(Math.random()*2-1)*o.det:0);
      const d=one.d?Math.max(a+.03,dur/one.d):dur;
      osc.connect(envFor(peak*pg,d));
      go(osc,Math.max(dur,d));kill.push(osc);
    });
  }
  setTimeout(()=>{kill.forEach(n=>{try{n.disconnect();}catch(_){}});},Math.round((dur+.7)*1000));
}

/* ---------------- 音色库（加法合成，避开"电子琴"） ---------------- */
const TONE={
  /* 铺底：三角波 + 极轻泛音，刻意不做失谐
     （同音微失谐会产生拍频，人耳听成"走音 / 发晕"，这是上一版"怪"的主因） */
  pad:(b,o)=>auVoice(b,Object.assign({type:'triangle',sus:1,cut:1500,q:.4,
      partials:[{r:1,g:.55},{r:2,g:.13},{r:3,g:.04}],a:1.2},o)),
  /* 更干净的一层：正弦为主，只有一丝泛音 */
  soft:(b,o)=>auVoice(b,Object.assign({type:'sine',sus:1,cut:2200,
      partials:[{r:1,g:1},{r:2,g:.07}],a:1.5},o)),
  /* 电钢 / 槌子：泛音按不同速度衰减，这是"琴"的来源 */
  keys:(b,o)=>auVoice(b,Object.assign({type:'sine',cut:4600,a:.006,
      partials:[{r:1,g:1,d:1},{r:2.01,g:.30,d:.55},{r:3.01,g:.11,d:.36},{r:4.3,g:.05,d:.22}]},o)),
  /* 铃 / 木琴 */
  bell:(b,o)=>auVoice(b,Object.assign({type:'sine',a:.004,
      partials:[{r:1,g:1,d:1},{r:2.76,g:.18,d:.5},{r:5.42,g:.05,d:.26}]},o)),
  /* 低音：正弦 + 一点二次谐波 */
  bass:(b,o)=>auVoice(b,Object.assign({type:'sine',cut:340,q:.5,
      partials:[{r:1,g:1},{r:2,g:.13}]},o)),
  /* 拨弦：短、亮、有木头味 */
  pluck:(b,o)=>auVoice(b,Object.assign({type:'triangle',cut:2800,q:1.1,a:.004,
      partials:[{r:1,g:1,d:1},{r:2,g:.16,d:.42}]},o)),
  /* 弦乐：只留很小的失谐（±5 音分），慢起音 */
  str:(b,o)=>auVoice(b,Object.assign({type:'sawtooth',sus:1,cut:1400,q:.6,
      partials:[{r:1,g:.30,det:-5},{r:1,g:.30,det:5},{r:2,g:.05}],a:1.0},o))
};

/* ---------------- 音效 ---------------- */
const SFX={
  tick:(b,t)=>{auVoice(b,{t,f:1500,f2:1080,dur:.05,g:.042,type:'sine'});
               auVoice(b,{t,f:0,type:'noise',cut:2800,cut2:1200,dur:.028,g:.022});},
  hover:(b,t)=>{auVoice(b,{t,f:2100,dur:.03,g:.016,type:'sine'});},
  click:(b,t)=>{auVoice(b,{t,f:790,f2:530,dur:.10,g:.066,type:'triangle',cut:2400});
                auVoice(b,{t,f:0,type:'noise',cut:3200,dur:.032,g:.024});},
  open:(b,t)=>{auVoice(b,{t,f:420,f2:880,dur:.2,g:.058,type:'sine'});
               auVoice(b,{t:t+.01,f:0,type:'noise',cut:800,cut2:2800,dur:.16,g:.022});},
  close:(b,t)=>{auVoice(b,{t,f:860,f2:330,dur:.18,g:.054,type:'sine'});
                auVoice(b,{t,f:0,type:'noise',cut:2600,cut2:420,dur:.14,g:.019});},
  folder:(b,t)=>{auVoice(b,{t,f:300,f2:620,dur:.13,g:.05,type:'triangle',cut:1600});
                 auVoice(b,{t:t+.04,f:0,type:'noise',cut:1800,dur:.1,g:.018});},
  key:(b,t)=>{auVoice(b,{t,f:2400+Math.random()*500,dur:.025,g:.022,type:'sine'});
              auVoice(b,{t,f:0,type:'noise',cut:5200,ftype:'highpass',dur:.014,g:.014});},
  err:(b,t)=>{auVoice(b,{t,f:196,dur:.16,g:.045,type:'triangle',cut:900});
              auVoice(b,{t:t+.13,f:147,dur:.3,g:.042,type:'triangle',cut:720});},
  login:(b,t)=>{[523.25,659.25,783.99].forEach((f,i)=>TONE.bell(b,{t:t+i*.08,f,dur:.9,g:.032}));},
  ok:(b,t)=>{TONE.bell(b,{t,f:784,dur:.8,g:.03});TONE.bell(b,{t:t+.07,f:1175,dur:.9,g:.024});},
  ev:(b,t)=>{TONE.bell(b,{t,f:1174.7,dur:.9,g:.028});TONE.bell(b,{t:t+.07,f:1760,dur:1.2,g:.018});},
  msg:(b,t)=>{TONE.bell(b,{t,f:880,dur:.5,g:.032});TONE.bell(b,{t:t+.11,f:1318.5,dur:.7,g:.026});},
  page:(b,t)=>{auVoice(b,{t,f:0,type:'noise',cut:760,cut2:2800,dur:.24,g:.026,q:1.6});},
  type:(b,t)=>{auVoice(b,{t,f:2300,f2:1800,dur:.02,g:.02,type:'sine'});
               auVoice(b,{t,f:0,type:'noise',cut:4600,ftype:'highpass',dur:.012,g:.015});},
  photo:(b,t)=>{auVoice(b,{t,f:0,type:'noise',cut:1200,cut2:5200,dur:.07,g:.05,ftype:'bandpass',q:1.2});
                auVoice(b,{t:t+.09,f:0,type:'noise',cut:3000,cut2:900,dur:.12,g:.028});},
  boot:(b,t)=>{auVoice(b,{t,f:170,f2:640,dur:.75,g:.045,type:'sine'});
               auVoice(b,{t:t+.12,f:0,type:'noise',cut:300,cut2:3200,dur:.6,g:.022});},
  shut:(b,t)=>{auVoice(b,{t,f:700,f2:88,dur:.95,g:.046,type:'triangle',cut:1800,cut2:190});
               auVoice(b,{t:t+.05,f:0,type:'noise',cut:2200,cut2:140,dur:.85,g:.022});}
};
const SFX_NAME={tick:'选中 / 划过',click:'按钮 / 点一下',open:'开窗口',close:'关窗口',
  folder:'打开文件夹',key:'输入一个字',err:'密码错',login:'登录成功',ok:'确认',
  ev:'记下一条',msg:'来消息了',page:'翻页',type:'打字',photo:'照片',boot:'开机',shut:'关机'};
function sfx(k){
  if(AU.muted)return;
  const c=AU.ctx;if(!c||!AU.ready)return;
  if(c.state==='suspended')auResume();
  try{(SFX[k]||SFX.click)(AU.sfx,c.currentTime+.006);}catch(_){}
}

/* ---------------- 环境音 ---------------- */
const AMB={
  room:  {name:'屋子 · 底噪',   cut:420, q:.7,  g:.13, mod:.05, depth:.35, amb:['家','终局','补记']},
  street:{name:'车行街 · 远处车流',cut:230, q:.5,  g:.15, mod:.07, depth:.45, amb:['修车铺']},
  hall:  {name:'机房 · 日光灯', cut:150, q:1.6, g:.32, mod:.11, depth:.2,  hum:100, amb:['育才']},
  fridge:{name:'诊室 · 冰柜',   cut:95,  q:1.1, g:.34, mod:.03, depth:.15, hum:58,  amb:['卫生站']},
  water: {name:'江边 · 风和水', cut:640, q:.45, g:.09, mod:.13, depth:.5,  amb:['老码头']}
};
function ambStop(fade){
  const n=AU.ambNode;AU.ambNode=null;AU.ambId=null;
  if(!n)return;
  const c=AU.ctx,t=c.currentTime,f=fade||1.5;
  try{
    n.g.gain.cancelScheduledValues(t);
    n.g.gain.setValueAtTime(Math.max(.0001,n.g.gain.value),t);
    n.g.gain.exponentialRampToValueAtTime(.0001,t+f);
  }catch(_){}
  setTimeout(()=>{try{n.s.stop();}catch(_){}try{n.lfo.stop();}catch(_){}
    try{n.s.disconnect();n.g.disconnect();n.f.disconnect();}catch(_){}},Math.round((f+.4)*1000));
}
function amb(id){
  const c=auInit();if(!c)return;
  const A=AMB[id];
  if(!A){ambStop(1.6);return;}
  if(AU.ambId===id)return;
  ambStop(1.6);
  const s=c.createBufferSource();s.buffer=auNoiseBuf(c);s.loop=true;s.playbackRate.value=auRnd(.95,1.05);
  const f=c.createBiquadFilter();f.type='bandpass';f.frequency.value=A.cut;f.Q.value=A.q;
  const g=c.createGain();g.gain.setValueAtTime(.0001,c.currentTime);
  g.gain.exponentialRampToValueAtTime(A.g,c.currentTime+3);
  s.connect(f);f.connect(g);g.connect(AU.amb);
  s.start();
  /* 慢调制：让底噪"呼吸"，不是一条死线 */
  const lfo=c.createOscillator();lfo.frequency.value=A.mod;
  const lg=c.createGain();lg.gain.value=A.cut*(A.depth||.35);
  lfo.connect(lg);lg.connect(f.frequency);lfo.start();
  /* 低频嗡（日光灯 / 冰柜） */
  let hum=null;
  if(A.hum){
    hum=c.createOscillator();hum.type='sine';hum.frequency.value=A.hum;
    const hg=c.createGain();hg.gain.value=.012;
    hum.connect(hg);hg.connect(g);hum.start();
  }
  AU.ambNode={s,f,g,lfo,lg,hum};
  AU.ambId=id;
}

/* ---------------- 配乐 ---------------- */
const TRACKS={
  /* 和声统一走 I-V-vi-IV 家族：最"顺耳"的一类进行。
     每小节从和弦音里取 1-3 个音当旋律（mel），旋律才是听感的主体。
     trim 只是逐曲的音量配平，不参与写作。 */
  home:{name:'家 · 书桌',desc:'日常，但底下压着一层雾',bpm:56,amb:'room',trim:1.06,
    chords:[[48,55,60,64],[43,50,55,59],[45,52,57,60],[41,48,53,57]],
    mel:[[[1,3],[2,1]],[[1,2],[3,2]],[[0,2],[2,2]],[[1,4]]],
    arpPat:[0,null,2,null,1,null,null,null],padG:.05,arpG:.02,bassG:.075,melG:.05},
  home2:{name:'晚上 · 回家',desc:'同一个屋子，灯没开',bpm:50,amb:'room',trim:.96,
    chords:[[45,52,57,60],[41,48,53,57],[48,55,60,64],[43,50,55,59]],
    mel:[[[0,2],[2,2]],[[1,3],[0,1]],[[2,2],[1,2]],[[0,4]]],
    arpPat:[0,null,null,null,2,null,null,null],padG:.052,arpG:.016,bassG:.08,melG:.046},
  shop:{name:'修车铺 · 车行街',desc:'机油、铁皮、低频在挪',bpm:48,amb:'street',trim:.91,
    chords:[[45,52,57,60],[41,48,53,57],[48,55,60,64],[43,50,55,59]],
    mel:[[[0,3],[1,1]],[[1,4]],[[2,2],[3,2]],[[1,4]]],
    arpPat:[0,null,null,2,null,null,1,null],padG:.048,arpG:.018,bassG:.09,melG:.042,
    perc:[[.26,'metal',.4],[.78,'metal',.22],[0,'kick',.3]]},
  school:{name:'育才 · 教学楼',desc:'日光灯、走廊、秩序',bpm:68,amb:'hall',trim:1.19,
    chords:[[48,55,60,64],[45,52,57,60],[41,48,53,57],[43,50,55,59]],
    mel:[[[1,1],[2,1],[3,1],[2,1]],[[1,2],[3,2]],[[0,2],[2,1],[1,1]],[[2,4]]],
    arpPat:[0,null,2,null,3,null,2,null],padG:.042,arpG:.022,bassG:.055,melG:.05,arpTone:'bell'},
  clinic:{name:'卫生站 · 诊室',desc:'消毒水，冰柜在嗡',bpm:40,amb:'fridge',trim:.68,
    chords:[[45,52,57,60],[40,47,52,55],[41,48,53,57],[43,50,55,59]],
    mel:[[[1,4]],[[2,4]],[[1,4]],[[0,4]]],
    arpPat:[null,null,null,null,null,null,null,null],padG:.05,arpG:0,bassG:.082,melG:.042,tone:'soft',
    perc:[[.62,'ping',.22]]},
  dock:{name:'老码头 · 傍晚',desc:'水、铁、以及很远的回声',bpm:44,amb:'water',trim:.69,
    chords:[[45,52,57,60],[43,50,55,59],[41,48,53,57],[43,50,55,59]],
    mel:[[[0,3],[1,1]],[[2,2],[1,2]],[[1,4]],[[2,3],[1,1]]],
    arpPat:[0,null,null,null,2,null,null,null],padG:.05,arpG:.016,bassG:.075,melG:.048,tone:'soft'},
  final:{name:'终局 · 那份材料',desc:'心跳，以及一支笔',bpm:60,amb:'room',trim:.92,
    chords:[[50,57,62,65],[46,53,58,62],[41,48,53,57],[48,55,60,64]],
    mel:[[[0,1],[0,1],[1,2]],[[0,2],[2,2]],[[1,2],[0,2]],[[2,1],[1,1],[0,2]]],
    arpPat:[0,null,null,null,2,null,null,null],padG:.045,arpG:.016,bassG:.095,melG:.05,
    perc:[[0,'kick',.55],[.5,'kick',.4],[.25,'tick',.3],[.75,'tick',.3]]},
  recap:{name:'补记 · 把故事说清',desc:'松开，但没放下',bpm:52,amb:'room',trim:1.14,
    chords:[[41,48,53,57],[43,50,55,59],[45,52,57,60],[48,55,60,64]],
    mel:[[[1,2],[2,2]],[[2,1],[3,1],[2,2]],[[1,2],[2,2]],[[3,4]]],
    arpPat:[0,null,2,null,null,null,3,null],padG:.052,arpG:.018,bassG:.07,melG:.052,tone:'str'},
  endA:{name:'结局 A · 交出去',desc:'交出去了。天亮了。',bpm:54,amb:'room',trim:1.13,
    chords:[[48,55,60,64],[43,50,55,59],[45,52,57,60],[41,48,53,57]],
    mel:[[[1,2],[2,2]],[[2,1],[3,1],[3,2]],[[1,2],[3,2]],[[2,4]]],
    arpPat:[0,null,2,null,3,null,2,null],padG:.052,arpG:.022,bassG:.065,melG:.054,tone:'str'},
  endB:{name:'结局 B · 空着',desc:'第四行还空着',bpm:46,amb:'room',trim:.69,
    chords:[[45,52,57,60],[41,48,53,57],[43,50,55,59],[45,52,57,60]],
    mel:[[[0,4]],[[1,4]],[[0,2],[1,2]],[[0,4]]],
    arpPat:[0,null,null,null,null,null,null,null],padG:.05,arpG:.012,bassG:.08,melG:.044,tone:'soft'},
  endC:{name:'结局 C · 都知道了',desc:'空的，很干净的屋子',bpm:42,amb:'room',trim:.66,
    chords:[[45,52,57,60],[40,47,52,55]],
    mel:[[[1,4]],[[0,4]],[[1,4]],[[0,4]]],
    arpPat:[null,null,null,null,null,null,null,null],padG:.055,arpG:0,bassG:.078,melG:.04,tone:'soft'}
};
/* 三档"厚薄"：只影响各层比例与混响量，不改和声 */
const STYLE={
  lofi:   {name:'Lofi',  pad:0,  arp:0,  mel:1,  perc:1,  rev:.18, warm:.40, vinyl:.05},
  ambient:{name:'氛围',  pad:.7, arp:.45,mel:1.1,perc:.35, rev:.3,  warm:.62, vinyl:0},
  quiet:  {name:'静',    pad:.45,arp:0,  mel:.5, perc:0,  rev:.35, warm:.52, vinyl:0}
};
AU.style='lofi';
for(const k in TRACKS){const T=TRACKS[k];T.bar=240/T.bpm;}

/* ====== Lofi：鼓组 + 反拍电钢 + 黑胶噪声，和"氛围"完全是两回事 ====== */
TONE.rhodes=(b,o)=>auVoice(b,Object.assign({type:'sine',cut:3000,q:.6,a:.01,
  partials:[{r:1,g:1,d:1},{r:2,g:.17,d:.62},{r:3,g:.06,d:.38},{r:4.02,g:.025,d:.24}]},o));

function lofiKick(b,t,g){
  auVoice(b,{t,f:132,f2:44,gl:.08,dur:.26,g:.26*(g||1),type:'sine'});
  auVoice(b,{t,f:0,type:'noise',cut:420,ftype:'lowpass',dur:.045,g:.10*(g||1)});
}
function lofiSnare(b,t,g){
  auVoice(b,{t,f:0,type:'noise',cut:1900,ftype:'bandpass',q:1.2,dur:.17,g:.095*(g||1)});
  auVoice(b,{t,f:198,dur:.08,g:.05*(g||1),type:'triangle'});
}
function lofiHat(b,t,g){
  auVoice(b,{t,f:0,type:'noise',cut:7600,ftype:'highpass',dur:.04,g:g||.03});
}
function lofiBar(st,t){
  const T=st.T, bar=st.barLen, b=st.g, ch=T.chords[st.bar%T.chords.length];
  const TR=1.05, G=1.9;
  const sw=bar*.055;                     /* swing：反拍略微拖后，才不像打点机 */

  /* 电钢：正拍一次、反拍一次，反拍时值短 */
  [0,2.5].forEach((beat,i)=>{
    const dur=bar*(i?.85:1.5);
    ch.slice(1).forEach((n,k)=>{
      TONE.rhodes(b,{t:t+(beat/4)*bar+(i?sw:0),f:auF(n+12),dur:Math.min(dur,bar*1.2),
        g:.030*G*TR,pan:(k-1)*.2});
    });
  });
  /* 贝斯：根音，跟鼓咬合 */
  [0,2].forEach((beat,i)=>{
    TONE.bass(b,{t:t+(beat/4)*bar,f:auF(ch[0]-12),dur:bar*(i?.38:.5),g:.085*G*TR});
  });
  /* 鼓 */
  [0,1.5,2.5].forEach(beat=>lofiKick(b,t+(beat/4)*bar,beat===0?1:.8));
  [1,3].forEach(beat=>lofiSnare(b,t+(beat/4)*bar));
  for(let i=0;i<8;i++){
    lofiHat(b,t+(i/8)*bar+(i%2?sw:0),(i%4===2)?.042:.026);
  }
  /* 旋律：稀疏，一小节 1-2 个音，电钢音色 */
  const mb=T.mel?T.mel[st.bar%T.mel.length]:null;
  if(mb){
    let bt=0;
    mb.slice(0,2).forEach(m=>{
      const n=ch[m[0]%ch.length]+12;
      TONE.rhodes(b,{t:t+(bt/4)*bar,f:auF(n),dur:bar*.9,g:.034*G*TR,pan:-.08});
      bt+=m[1];
    });
  }
  /* 黑胶噼啪：每小节随机一两声 */
  const n=Math.random()<.6?1:2;
  for(let i=0;i<n;i++){
    auVoice(b,{t:t+Math.random()*bar,f:0,type:'noise',cut:2400,ftype:'highpass',dur:.018,g:.03});
  }
}




function auBar(st,t){
  if(AU.style==='lofi'){lofiBar(st,t);return;}
  const T=st.T,bar=T.bar,ch=T.chords[st.bar%T.chords.length],b=st.g;
  const ph=st.bar%8;                       /* 8 小节一个完整循环，避免机械重复 */
  const full=(ph<4)||(ph>=6);
  const G=2.6;                             /* 统一电平：改动只动这一个数 */
  const S=STYLE[AU.style]||STYLE.keys;
  const TR=T.trim||1;

  /* 铺底：三个声部，低音交给 bass，避免糊成一团 */
  ch.slice(0,3).forEach((n,i)=>{
    TONE[(T.tone||'pad')](b,{t:t+i*.045,f:auF(n),dur:bar*.99,g:T.padG*G*S.pad*TR,
      cut:(n<48?900:1500),pan:(i-1)*.16});
  });
  /* 低音：每两小节一个长音，第 2 小节切一半 */
  TONE.bass(b,{t,f:auF(ch[0]-12),dur:bar*((st.bar%2)?0.48:0.96),g:T.bassG*G*.85*TR});

  /* 旋律：一小节 1-3 个音，音高从当前和弦音里取，永远协和 —— 这一层就是"听感" */
  const mb=T.mel?T.mel[st.bar%T.mel.length]:null;
  if(mb&&S.mel){
    let bt=0;
    mb.forEach(m=>{
      const n=ch[m[0]%ch.length]+12;
      TONE.keys(b,{t:t+(bt/4)*bar,f:auF(n),
        dur:Math.max(bar*.55,Math.min(bar*1.15,(m[1]/4)*bar*1.6)),
        g:(T.melG||.05)*G*S.mel*TR*auRnd(.93,1.04),pan:auRnd(-.1,.1)});
      bt+=m[1];
    });
  }
  /* 零散的琶音：只有"满"档才铺满 */
  const pat=T.arpPat||[];
  if(pat.length&&T.arpG&&S.arp&&full){
    const step=bar/pat.length;
    pat.forEach((k,i)=>{
      if(k==null)return;
      const n=ch[k%ch.length]+12;
      TONE[T.arpTone||'keys'](b,{t:t+i*step+auRnd(-.006,.006),f:auF(n),
        dur:Math.max(.4,step*2.2),g:T.arpG*G*S.arp*TR*auRnd(.8,1.15),pan:auRnd(-.3,.3)});
    });
  }
  /* 打击 */
  if(T.perc&&full&&S.perc)T.perc.forEach(p=>{
    const at=t+bar*p[0],gg=(p[2]||1)*1.5*S.perc*TR;
    if(p[1]==='kick')auVoice(b,{t:at,f:96,f2:42,gl:.17,dur:.34,g:.1*gg,type:'sine'});
    else if(p[1]==='metal')auVoice(b,{t:at,f:0,type:'noise',cut:2600,ftype:'bandpass',q:8,dur:.26,g:.04*gg});
    else if(p[1]==='ping')TONE.bell(b,{t:at,f:1568,dur:1.6,g:.026*gg,pan:auRnd(-.5,.5)});
    else if(p[1]==='tick')auVoice(b,{t:at,f:0,type:'noise',cut:4200,ftype:'highpass',dur:.05,g:.026*gg});
  });
}


function auMusic(id,fast){
  if(!id||!TRACKS[id])return;
  if(AU.curId===id)return;
  const c=auInit();if(!c)return;
  if(c.state==='suspended')auResume();
  auStopMus(1.1);
  const T=TRACKS[id];
  const g=c.createGain();
  g.gain.setValueAtTime(.0001,c.currentTime);
  g.gain.exponentialRampToValueAtTime(1,c.currentTime+(fast?.6:2.6));
  g.connect(AU.mus);
  const st={id,T,bar:0,barLen:(AU.style==='lofi'?240/76:T.bar),next:c.currentTime+.12,g,timer:null};
  AU.cur=st;AU.curId=id;
  const sched=()=>{ if(AU.cur!==st)return; auBar(st,st.next); st.next+=st.barLen; st.bar++; };
  sched();sched();
  st.timer=setInterval(()=>{
    if(AU.cur!==st){clearInterval(st.timer);return;}
    let guard=0;
    while(st.next<c.currentTime+1.6&&guard++<8)sched();
  },220);
  if(T.amb)amb(T.amb);
}
function auStopMus(fade){
  const st=AU.cur;AU.cur=null;AU.curId=null;
  if(!st)return;
  clearInterval(st.timer);
  const c=AU.ctx,t=c.currentTime,f=fade||1;
  try{
    st.g.gain.cancelScheduledValues(t);
    st.g.gain.setValueAtTime(Math.max(.0001,st.g.gain.value),t);
    st.g.gain.exponentialRampToValueAtTime(.0001,t+f);
  }catch(_){}
  setTimeout(()=>{try{st.g.disconnect();}catch(_){}},Math.round((f+.6)*1000));
}

/* 旁白出现时把音乐压下去一点（2.6 秒后回来） */
function auDuck(){
  if(!AU.cur||!AU.ctx)return;
  const now=Date.now();
  if(now-AU.lastDuck<900)return;
  AU.lastDuck=now;
  const c=AU.ctx;
  try{
    AU.cur.g.gain.cancelScheduledValues(c.currentTime);
    AU.cur.g.gain.setTargetAtTime(.5,c.currentTime,.14);
  }catch(_){}
  clearTimeout(AU.duckT);
  AU.duckT=setTimeout(()=>{
    if(AU.cur)try{AU.cur.g.gain.setTargetAtTime(1,AU.ctx.currentTime,.7);}catch(_){}
  },2600);
}

/* ---------------- 开关 / 按钮 ---------------- */
function auSetStyle(s){
  AU.style=(STYLE[s]?s:'lofi');
  const S=STYLE[AU.style];
  if(S.warm!=null)auSetWarm(S.warm);
  if(AU.vinyl&&AU.ctx){
    try{AU.vinyl.gain.setTargetAtTime(S.vinyl||0,AU.ctx.currentTime,.4);}catch(_){}
  }
  if(AU.mSend&&AU.ctx){
    try{AU.mSend.gain.setTargetAtTime(S.rev,AU.ctx.currentTime,.15);}catch(_){AU.mSend.gain.value=S.rev;}
  }
  try{localStorage.setItem('pz_style',AU.style);}catch(_){}
  if(AU.cur){const id=AU.curId;AU.curId=null;auMusic(id,true);}
}
function auSetWarm(v){
  AU.warm=Math.max(0,Math.min(1,v));
  if(AU.musLP&&AU.ctx){
    try{AU.musLP.frequency.setTargetAtTime(auWarmF(AU.warm),AU.ctx.currentTime,.08);}
    catch(_){AU.musLP.frequency.value=auWarmF(AU.warm);}
  }
  try{localStorage.setItem('pz_warm',String(AU.warm));}catch(_){}
}
function auMute(on){
  AU.muted=(on==null)?!AU.muted:!!on;
  if(AU.master){const t=AU.ctx.currentTime;
    try{AU.master.gain.cancelScheduledValues(t);AU.master.gain.setTargetAtTime(AU.muted?0:AU.vol,t,.06);}catch(_){}}
  auBtnState();
  try{localStorage.setItem('pz_mute',AU.muted?'1':'0');}catch(_){}
}
function auBtnState(){
  const b=document.getElementById('aubtn');if(!b)return;
  b.classList.toggle('off',AU.muted);
  b.innerHTML=AU.muted
    ?'<svg viewBox="0 0 24 24"><path d="M4 9h3l4-4v14l-4-4H4z" fill="currentColor"/><path d="M15 9l6 6M21 9l-6 6" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg>'
    :'<svg viewBox="0 0 24 24"><path d="M4 9h3l4-4v14l-4-4H4z" fill="currentColor"/><path d="M15 8.6a4.8 4.8 0 010 6.8M17.9 6a8.4 8.4 0 010 12" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>';
  b.title=AU.muted?'声音：关（点一下打开）':'声音：开（点一下关掉）';
}
function auBoot(){
  let b=document.getElementById('aubtn');
  if(!b){
    b=document.createElement('div');b.id='aubtn';
    b.onclick=e=>{e.stopPropagation();auMute();};
    const bar=document.getElementById('taskbar'),clk=document.getElementById('clock');
    if(bar&&clk)bar.insertBefore(b,clk);else if(bar)bar.appendChild(b);
  }
  try{
    if(localStorage.getItem('pz_mute')==='1')AU.muted=true;
    const mv=parseFloat(localStorage.getItem('pz_mvol'));if(!isNaN(mv))AU.mvol=Math.max(0,Math.min(1,mv));
    const sv=parseFloat(localStorage.getItem('pz_svol'));if(!isNaN(sv))AU._sv=Math.max(0,Math.min(1,sv));
    const wm=parseFloat(localStorage.getItem('pz_warm'));if(!isNaN(wm))AU.warm=Math.max(0,Math.min(1,wm));
    const av=parseFloat(localStorage.getItem('pz_avol'));if(!isNaN(av))AU._av=Math.max(0,Math.min(1,av));
    const st=localStorage.getItem('pz_style');if(st&&STYLE[st])AU.style=st;
  }catch(_){}
  auBtnState();
  const kick=()=>{ auResume(); ['pointerdown','keydown'].forEach(ev=>document.removeEventListener(ev,kick,true)); };
  ['pointerdown','keydown'].forEach(ev=>document.addEventListener(ev,kick,true));
}
