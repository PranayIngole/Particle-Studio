'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { setTimeout: delay } = require('node:timers/promises');
const { browser } = require('./browser-driver.cjs');

test('browser artwork export and local replay', {timeout:120000}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'particle-export-'));
  t.after(async () => {
    if (path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith('particle-export-')) {
      await fs.promises.rm(dir, {recursive:true,force:true,maxRetries:4,retryDelay:150});
    }
  });
  const {eval:js,wait,navigate,send,errors,downloads} = await browser(t);
  await send('Browser.setDownloadBehavior',{behavior:'allowAndName',downloadPath:dir,eventsEnabled:true});
  await navigate(pathToFileURL(path.resolve(process.env.UNIVERSE_APP || path.join(__dirname,'../index.html'))).href);
  await wait("!document.getElementById('play').disabled");
  await js(`window.panel=document.getElementById('export-controls');
    window.button=name=>[...panel.querySelectorAll('button')].find(b=>b.textContent===name);
    window.statusText=()=>panel.querySelector('[role=status]').textContent;
    window.go=id=>{const control=document.querySelector('#experience-mode');control.value=id;control.dispatchEvent(new Event('change'));};
    document.querySelector('#universe-exports').open=true;`);
  // Chrome names repeated downloads inconsistently in headless mode, so files are
  // saved under their download GUID and matched by the name the page suggested.
  const consumed = new Set();
  async function downloaded(name) {
    const deadline = Date.now()+12000;
    let entry;
    while (Date.now()<deadline) {
      entry = downloads.find(d => d.name===name && !consumed.has(d.guid));
      if (entry?.state==='completed' && fs.existsSync(path.join(dir,entry.guid))) break;
      await delay(75);
    }
    assert.ok(entry?.state==='completed','expected download '+name+' ('+(entry?.state||'not started')+'); UI: '+await js('statusText()'));
    consumed.add(entry.guid);
    return path.join(dir,entry.guid);
  }
  async function chooseFile(selector,filename) {
    const {root}=await send('DOM.getDocument');
    const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector});
    await send('DOM.setFileInputFiles',{nodeId,files:[filename]});
  }
  let replayFile, firstPng;
  await t.test('downloads a real PNG at the stage resolution', async () => {
    await js("button('Download PNG').click()");
    const bytes=firstPng=fs.readFileSync(await downloaded('particle-classic.png'));
    assert.equal(bytes.subarray(1,4).toString(), 'PNG');
    assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],await js("[document.getElementById('stage').width,document.getElementById('stage').height]"));
    assert.ok(bytes.length>1000);
  });
  await t.test('share cancellation and unsupported share download fallback',async () => {
    await js(`Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});
      Object.defineProperty(navigator,'share',{configurable:true,value:async({files})=>{
        window.shareSize=files[0].size;throw new DOMException('Cancelled','AbortError');
      }});button('Share last file').click();`);
    await wait("statusText()==='Sharing cancelled.'");
    assert.ok(await js('shareSize>1000'));
    await js("Object.defineProperty(navigator,'share',{configurable:true,value:undefined});button('Share last file').click()");
    await wait("statusText().includes('for sharing')");
    assert.ok(fs.readFileSync(await downloaded('particle-classic.png')).equals(firstPng));
  });
  await t.test('downloads personalized replay and reopens its message through the file picker',async () => {
    await js("go('memories')");
    await wait("!!document.querySelector('[data-cinema=message]')");
    await js("var m=document.querySelector('[data-cinema=message]');m.value='A locally saved memory';m.dispatchEvent(new Event('input'));button('Save replay file').click()");
    replayFile=await downloaded('particle-memories.particle.json');
    const data=JSON.parse(fs.readFileSync(replayFile,'utf8'));
    assert.equal(data.mode,'memories');assert.equal(data.settings.message,'A locally saved memory');
    await js("go('classic')");
    await chooseFile('#export-controls input[type=file]',replayFile);
    await wait("statusText()==='Replay opened.'");
    assert.equal(await js("document.querySelector('[data-cinema=message]').value"),data.settings.message);
  });
  await t.test('malformed replay leaves the current mode and message in place',async () => {
    const file=path.join(dir,'invalid.json');
    fs.writeFileSync(file,'{broken');
    await chooseFile('#export-controls input[type=file]',file);
    await wait("statusText().includes('valid replay JSON')");
    assert.equal(await js("document.querySelector('[data-cinema=message]').value"),'A locally saved memory');
  });
  await t.test('record and decode a downloaded video, including cloned soundtrack audio',async () => {
    // Generate a short, locally selected PCM WAV. The real browser analyser makes
    // the soundtrack stream that the recorder clones.
    const wav=Buffer.alloc(44+32000);
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
    wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
    wav.write('data',36);wav.writeUInt32LE(32000,40);
    for(let i=0;i<16000;i++) wav.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*220/8000)*4096),44+i*2);
    const audioPath=path.join(dir,'tone.wav');fs.writeFileSync(audioPath,wav);
    await chooseFile('#universe-controls input[type=file][accept*="audio"]',audioPath);
    await wait("document.querySelector('#universe-controls').textContent.includes('tone.wav')");
    await js(`window.realRecorder=window.MediaRecorder;
      window.MediaRecorder=class extends realRecorder{constructor(stream,opts){super(stream,opts);window.recordedTracks=stream.getTracks();}};
      button('Record video').click();`);
    await wait("!button('Stop and save video').hidden");
    assert.deepEqual((await js("recordedTracks.map(t=>t.kind)")).sort(),['audio','video']);
    await delay(1250);
    await js("button('Stop and save video').click()");
    await wait("statusText().startsWith('Saved particle-memories.')");
    const name=await js("statusText().slice(6,-1)");
    const downloadedPath=await downloaded(name), recorded=fs.readFileSync(downloadedPath);
    assert.ok(recorded.length>1000);
    assert.ok(await js("recordedTracks.every(t=>t.readyState==='ended')"));
    await js("window.verifyFile=document.createElement('input');verifyFile.type='file';verifyFile.id='verify-download';document.body.append(verifyFile)");
    await chooseFile('#verify-download',downloadedPath);
    const decoded=await js(`(async()=>{const v=document.createElement('video'), url=URL.createObjectURL(verifyFile.files[0]);
      try{v.muted=true;v.src=url;await v.play();await new Promise((res,rej)=>{const timeout=setTimeout(()=>rej(Error('video decoding timeout')),6000);v.requestVideoFrameCallback(()=>{clearTimeout(timeout);res()})});return [v.videoWidth,v.videoHeight];}
      finally{v.pause();v.removeAttribute('src');v.load();URL.revokeObjectURL(url);verifyFile.remove();}})()`);
    assert.ok(decoded[0]>100 && decoded[1]>100);
    t.diagnostic('Decoded '+name+', '+recorded.length+' bytes, '+decoded.join(' × ')+', recorder input included audio and video.');
  });
  await t.test('switching modes discards an unfinished recording and releases its capture tracks',async () => {
    const prior=fs.readdirSync(dir).length;
    await js("button('Record video').click()");
    await wait("!button('Stop and save video').hidden");
    await js("go('classic')");
    await wait("button('Stop and save video').hidden");
    assert.ok(await js("recordedTracks.every(t=>t.readyState==='ended') && button('Share last file').disabled"));
    await delay(200);
    assert.equal(fs.readdirSync(dir).length,prior);
    assert.deepEqual(errors,[]);
  });
});
