'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {browser} = require('./browser-driver.cjs');

// Browser-only observation of production scene, Web Audio and capture lifetimes.
// Test input is a local PCM tone, generated photos and a synthetic breath stream.
function instrument() {
  const kit = window.sceneTest = { tracks: [], contexts: [], urls: new Set(), texts: [], renders: [] };
  const NativeContext = window.AudioContext;
  window.AudioContext = class extends NativeContext {
    constructor(...args) { super(...args); kit.contexts.push(this); }
  };
  const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async options => {
    if (kit.deny) throw new DOMException('Test denied this request','NotAllowedError');
    const stream = kit.breath ? kit.breath.stream : await acquire(options);
    kit.tracks.push(...stream.getTracks());
    return stream;
  };
  const createUrl = URL.createObjectURL.bind(URL), revokeUrl = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = blob => { const url = createUrl(blob); kit.urls.add(url); return url; };
  URL.revokeObjectURL = url => { kit.urls.delete(url); revokeUrl(url); };
  const fillText = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function(text,...args) {
    if (this.canvas.id === 'universe-stage' && kit.texts.length < 200) kit.texts.push(text);
    return fillText.call(this,text,...args);
  };
  for (const factory of [PointformCinema,PointformMusic]) {
    const createScene = factory.create;
    factory.create = (mode,host) => {
      const scene = createScene(mode,host);
      const render = scene.render.bind(scene);
      kit.scene = scene;
      kit.renders = []; kit.texts = [];
      scene.render = (time,dt) => {
        const start = performance.now(); render(time,dt);
        if (kit.renders.length < 300) kit.renders.push({time,ms:performance.now()-start});
      };
      return scene;
    };
  }
  const sound = PointformSound.create;
  PointformSound.create = options => {
    const service = sound(options), sample = service.sample;
    kit.audio = service; kit.maxLevel = 0;
    service.sample = now => {
      const frame = sample(now);
      kit.maxLevel = Math.max(kit.maxLevel,frame.level);
      return frame;
    };
    return service;
  };
  kit.go = id => {
    const select = document.getElementById('experience-mode');
    select.value = id; select.dispatchEvent(new Event('change'));
  };
  kit.click = text => {
    const el = Array.from(document.querySelectorAll('#universe button')).find(b=>b.textContent===text && !b.hidden);
    if (!el) throw new Error('Missing visible control: ' + text);
    el.click();
  };
  kit.seek = x => {
    const el = document.getElementById('universe-seek');
    kit.renders = []; kit.texts = [];
    el.value = Math.round(1000*x); el.dispatchEvent(new Event('input'));
  };
  kit.set = (key,value) => {
    const el = document.querySelector('[data-cinema="'+key+'"]');
    el.value=value; el.dispatchEvent(new Event(el.type==='text' || el.type==='color'?'input':'change'));
  };
  kit.file = (selector,blob,name) => {
    const input = document.querySelector(selector), dt = new DataTransfer();
    dt.items.add(new File([blob],name,{type:blob.type}));
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  };
  kit.photo = async (selector,landscape) => {
    const c = document.createElement('canvas'); c.width=landscape?360:128; c.height=landscape?128:256;
    const ctx=c.getContext('2d');
    ctx.fillStyle='#c76642'; ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle='#2a3c55'; ctx.fillRect(0,30,80,140);
    ctx.fillStyle='#fbe7ac'; ctx.beginPath(); ctx.arc(90,55,32,0,Math.PI*2); ctx.fill();
    kit.file(selector,await new Promise(r=>c.toBlob(r)),landscape?'wide.png':'portrait.png');
  };
  kit.tone = () => {
    const sampleRate=16000, count=sampleRate*2, buffer=new ArrayBuffer(44+2*count);
    const view=new DataView(buffer);
    const str=(offset,value)=>Array.from(value).forEach((c,i)=>view.setUint8(offset+i,c.charCodeAt(0)));
    str(0,'RIFF'); view.setUint32(4,36+2*count,true); str(8,'WAVEfmt ');
    view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
    view.setUint32(24,sampleRate,true); view.setUint32(28,sampleRate*2,true);
    view.setUint16(32,2,true); view.setUint16(34,16,true); str(36,'data'); view.setUint32(40,2*count,true);
    for(let i=0;i<count;i++) view.setInt16(44+2*i,Math.round(17000*Math.sin(i*2*Math.PI*180/sampleRate)),true);
    kit.file('#universe-controls input[type=file][accept^="audio"]',new Blob([buffer],{type:'audio/wav'}),'tone.wav');
  };
  kit.noise = async () => {
    const ctx = kit.noiseContext = new NativeContext();
    await ctx.resume();
    const buffer=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate), samples=buffer.getChannelData(0);
    let seed=1;
    for(let i=0;i<samples.length;i++){seed=(Math.imul(1664525,seed)+1013904223)>>>0;samples[i]=(seed/4294967296-.5)*.9;}
    const source=ctx.createBufferSource(); source.loop=true; source.buffer=buffer;
    kit.breath=ctx.createMediaStreamDestination();source.connect(kit.breath);source.start();
  };
  kit.digest = () => {
    const c=document.createElement('canvas'); c.width=96;c.height=64;
    const ctx=c.getContext('2d'); ctx.drawImage(document.getElementById('universe-stage'),0,0,c.width,c.height);
    let hash=2166136261;
    for (const v of ctx.getImageData(0,0,c.width,c.height).data) hash=Math.imul(hash^v,16777619);
    return hash;
  };
}

test('cinematic and audio experiences through the offline browser UI', {timeout:180000}, async t => {
  const page = await browser(t);
  const js = page.eval, wait = page.wait;
  await page.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await page.send('Browser.grantPermissions',{permissions:['audioCapture']});
  await page.send('Emulation.setDeviceMetricsOverride',{width:1160,height:800,deviceScaleFactor:1,mobile:false});
  await page.navigate(pathToFileURL(path.resolve(process.env.UNIVERSE_APP || path.join(__dirname,'../index.html'))).href);
  await wait("!document.getElementById('play').disabled");
  await js('('+instrument+')()');
  const go = async id => {
    await js('sceneTest.go('+JSON.stringify(id)+')');
    if (id !== 'classic') await wait("sceneTest.renders.length>0 && !document.getElementById('universe').hidden");
  };
  const sampleAt = async value => {
    await js('sceneTest.seek('+value+')'); await wait('sceneTest.renders.length>0');
    return js('sceneTest.digest()');
  };
  await t.test('memories renders the sequence, personal message, bounded duration and timeline playback', async () => {
    await go('memories');
    await js("sceneTest.set('message','Stars for River');sceneTest.set('theme','Amber dusk');sceneTest.set('density','.4');sceneTest.set('duration','8');sceneTest.set('speed','2')");
    assert.equal(await js('sceneTest.scene.duration()'),4);
    const pictures = [];
    for(const p of [.01,.19,.4,.60,.78,.97]) pictures.push(await sampleAt(p));
    assert.equal(new Set(pictures).size,pictures.length);
    await sampleAt(.8);
    assert.ok(await js("sceneTest.texts.includes('Stars for River')"));
    await js("sceneTest.click('Replay')");
    await wait("document.getElementById('universe-play').textContent==='Play' && +document.getElementById('universe-seek').value===1000",10000);
    const r=await js('sceneTest.renders.slice(-80).map(s=>s.ms).sort((a,b)=>a-b)');
    t.diagnostic('Memories canvas render submission, '+r.length+' samples: median '+r[Math.floor(r.length*.5)].toFixed(1)+' ms, p95 '+r[Math.floor(r.length*.95)].toFixed(1)+' ms.');
  });
  await t.test('birthday countdown, denied mic, manual wish, replay and generated breath',async () => {
    await go('birthday');
    await js("sceneTest.set('name','River');sceneTest.set('message','A lovely year')");
    for(const [p,digit] of [[0,'3'],[.06,'2'],[.11,'1']]) {
      await sampleAt(p); assert.ok(await js('sceneTest.texts.includes('+JSON.stringify(digit)+')'));
    }
    await sampleAt(.65);
    await wait("!document.querySelector('.cinema-wish').hidden && document.getElementById('universe-play').textContent==='Play'");
    await js("sceneTest.deny=true;sceneTest.click('Enable wish microphone')");
    await wait("sceneTest.audio.getState().error.includes('denied')");
    await js("sceneTest.click('Blow out candles')");
    await wait("document.getElementById('universe-status').textContent.includes('Wish made')");
    await sampleAt(.91);
    assert.ok(await js("sceneTest.texts.includes('Happy birthday, River') && sceneTest.texts.includes('A lovely year')"));
    await js("sceneTest.click('Replay');sceneTest.deny=false");
    await sampleAt(.58);
    await js("sceneTest.noise()");
    await js("sceneTest.click('Enable wish microphone')");
    await wait("document.getElementById('universe-status').textContent.includes('Wish made') && sceneTest.tracks.at(-1)?.readyState==='ended'");
    await js("sceneTest.breath=null;sceneTest.noiseContext.close()");
  });
  await t.test('two distinct local photographs form sculptures, orbit, merge and restore',async () => {
    await go('souls');
    await js("sceneTest.photo('#universe-photo',false)");
    await wait("document.getElementById('universe-photo-name').textContent==='portrait.png'");
    await js("sceneTest.photo('[data-cinema=secondPhoto]',true)");
    await wait("document.getElementById('universe-status').textContent==='Second photograph ready.'");
    await js("sceneTest.set('theme','Friendship');sceneTest.set('message','Friends among stars')");
    const hashes=[];
    for (const p of [.16,.36,.48,.68,.96]) hashes.push(await sampleAt(p));
    assert.equal(new Set(hashes).size,5);
    assert.ok(await js("sceneTest.texts.includes('Friends among stars')"));
    assert.ok(await js("(async()=>{window.savedSouls=await sceneTest.scene.serialize();return savedSouls.secondName==='wide.png' && savedSouls.secondPhoto.startsWith('data:image/png;base64,')})()"));
    await go('classic'); await go('souls');
    await js('sceneTest.scene.restore(savedSouls)');
    assert.equal(await sampleAt(.96), hashes.at(-1));
  });
  await t.test('local soundtrack drives analysis, plays, pauses, restores and releases its audio stream',async () => {
    await go('music'); await js('sceneTest.tone()');
    await wait("sceneTest.audio.getState().title==='tone.wav' && sceneTest.maxLevel>.12",18000);
    assert.ok(await js("(async()=>{window.savedMusic=await sceneTest.scene.serialize();return savedMusic.clip.data.startsWith('data:audio/wav;base64,')})()"));
    await js("sceneTest.click('Pause');window.movieTrack=sceneTest.scene.audioStream().getAudioTracks()[0]");
    assert.equal(await js('movieTrack.readyState'),'live');
    await go('classic');
    assert.equal(await js('movieTrack.readyState'),'ended');
    await go('music'); await js("sceneTest.scene.restore(savedMusic)");
    await wait("sceneTest.maxLevel>.12");
    await js("sceneTest.click('Remove soundtrack')");
    assert.equal(await js('sceneTest.scene.audioStream()'),null);
    await js("sceneTest.click('Pulse particles')");
  });
  await t.test('native fake microphone, recorded voice, hidden tab, page cache and mode-exit cleanup',async () => {
    await js("sceneTest.click('Record voice message')");
    await wait("sceneTest.audio.getState().recordingVoice");
    await new Promise(r=>setTimeout(r,850));
    await js("sceneTest.click('Finish voice message')");
    await wait("sceneTest.audio.getState().title.startsWith('Voice message.')");
    assert.ok(await js("(async()=>{const clip=await sceneTest.audio.exportClip();return clip.data.length>128 && sceneTest.tracks.at(-1).readyState==='ended'})()"));
    await js("sceneTest.click('Enable microphone')");
    await wait("sceneTest.audio.getState().mic==='active'");
    await js("document.getElementById('universe-fullscreen').click()");
    await wait("document.getElementById('universe-player').classList.contains('immersive')");
    assert.ok(await js(`(() => {
      const panel = document.getElementById('universe-audio'), button = panel.querySelector('button');
      const r = button.getBoundingClientRect();
      return panel.textContent.includes('Microphone active') && button.textContent === 'Disable microphone'
        && !button.closest('[inert]') && r.width > 0 && r.top >= 0 && r.bottom <= innerHeight;
    })()`));
    await js("sceneTest.click('Disable microphone')");
    assert.equal(await js('sceneTest.tracks.at(-1).readyState'), 'ended');
    await js("document.getElementById('universe-fullscreen').click()");
    await wait("!document.getElementById('universe-player').classList.contains('immersive')");
    await js("sceneTest.click('Enable microphone')");
    await wait("sceneTest.audio.getState().mic==='active'");
    await js("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden");
    assert.equal(await js("sceneTest.tracks.at(-1).readyState"),'ended');
    await js("sceneTest.click('Enable microphone')");
    await wait("sceneTest.audio.getState().mic==='active'");
    await js("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))");
    assert.equal(await js('sceneTest.tracks.at(-1).readyState'),'ended');
    assert.ok(await js("sceneTest.audio.getState().title.startsWith('Voice message.')"));
    await js("sceneTest.click('Enable microphone')");
    await wait("sceneTest.audio.getState().mic==='active'");
    await go('classic');
    await wait("sceneTest.contexts.every(c=>c.state==='closed') && sceneTest.tracks.every(t=>t.readyState==='ended') && sceneTest.urls.size===0");
    assert.deepEqual(page.requests.filter(r=>/^https?:|^wss?:/.test(r)),[]);
  });
});
