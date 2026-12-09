'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const { pathToFileURL } = require('node:url');
const { browser } = require('./browser-driver.cjs');
const root = path.resolve(__dirname,'..');
const modes = ['gesture','memories','birthday','music','souls','drawing'];

// Observe public scene/export interfaces without replacing model or rendering logic.
function observe() {
  window.runs = {};
  for (const key of ['PointformCinema','PointformMusic','PointformGestures','PointformExport']) {
    Object.defineProperty(window,key,{configurable:true,set(module) {
      if (key === 'PointformExport') {
        const mount = module.mount;
        module.mount = (el,api) => { window.testAPI = api; return mount(el,api); };
      } else {
        const create = module.create;
        module.create = (mode,host) => {
          const scene = create(mode,host), render = scene.render.bind(scene);
          const run = window.runs[mode] = { frames:[], intervals:[], quality:0, disposed:false };
          let last;
          scene.render = (time,dt) => {
            const now = performance.now();
            render(time,dt);
            if (run.frames.length < 120) {
              run.frames.push(performance.now()-now);
              if (last) run.intervals.push(now-last);
            }
            run.quality=host.quality(); last=now;
          };
          const dispose = scene.dispose.bind(scene);
          scene.dispose = () => { run.disposed=true; dispose(); };
          return scene;
        };
      }
      Object.defineProperty(window,key,{value:module,configurable:true});
    }});
  }
  window.go = id => { const s=document.getElementById('experience-mode');s.value=id;s.dispatchEvent(new Event('change')); };
}
async function projectSite(t) {
  const prefix='/Particle-Studio/';
  const referenced = fs.readFileSync(path.join(root,'index.html'),'utf8');
  const names = new Set(['index.html','selfie-assets-v1.js','hand-model-v1.js',
    ...Array.from(referenced.matchAll(/(?:src|href)="([\w.-]+\.(?:js|css))"/g),m=>m[1])]);
  const server=http.createServer((req,res)=>{
    const name=req.url.slice(prefix.length)||'index.html';
    if(!req.url.startsWith(prefix)||!names.has(name)||!fs.existsSync(path.join(root,name))) { res.writeHead(404).end();return; }
    res.setHeader('Content-Type', name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html');
    fs.createReadStream(path.join(root,name)).pipe(res);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  return 'http://127.0.0.1:'+server.address().port+prefix;
}
test('complete studio across modes and layouts', {timeout:240000}, async t=>{
  const b=await browser(t), js=b.eval, wait=b.wait;
  const portable=process.env.UNIVERSE_APP;
  const url=portable?pathToFileURL(path.resolve(portable)).href:await projectSite(t);
  const size=(width,height,deviceScaleFactor,mobile)=>b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile});
  if(portable) await b.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await size(1280,800,1,false);
  await b.send('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'});
  await b.navigate(url);
  await wait("!!window.testAPI && !document.getElementById('play').disabled");
  const change=async id=>{
    await js('go('+JSON.stringify(id)+')');
    if(id!=='classic') await wait('runs.'+id+'?.frames.length>0 && !runs.'+id+'.disposed');
  };
  await t.test('Classic picker, presentation, palette and source PNG round-trip', async ()=>{
    await js("document.querySelector('[data-palette=white]').click();document.getElementById('person-only').click()");
    const {root:doc}=await b.send('DOM.getDocument');
    const {nodeId}=await b.send('DOM.querySelector',{nodeId:doc.nodeId,selector:'#image-input'});
    await b.send('DOM.setFileInputFiles',{nodeId,files:[path.join(__dirname,'fixtures/right_hands.jpg')]});
    await wait("document.getElementById('source-name').textContent==='right_hands.jpg'");
    await js("document.getElementById('fullscreen').click()");
    await wait("!document.getElementById('preview-panel').classList.contains('expanded')");
    assert.ok(await js("(async()=>{window.savedClassic=await testAPI.getConfig();return savedClassic.settings.palette==='white' && savedClassic.source.startsWith('data:image/png;base64,')})()"));
    await js('testAPI.loadConfig(savedClassic)');
    assert.equal(await js("document.getElementById('palette-name').textContent"),'White');
  });
  for(const id of modes) await t.test(id+' enters, renders and restores a local configuration',async()=>{
    await change(id);
    if(['memories','birthday','souls'].includes(id)) {
      await js("(()=>{const s=document.getElementById('universe-seek');s.value=400;s.dispatchEvent(new Event('input'))})()");
      await wait("document.getElementById('universe-clock').value!=='0:00'");
    }
    const colors=await js(`(()=>{const c=document.createElement('canvas');c.width=96;c.height=64;const ctx=c.getContext('2d');ctx.drawImage(testAPI.canvas(),0,0,96,64);return new Set(new Uint32Array(ctx.getImageData(0,0,96,64).data.buffer)).size})()`);
    if(id!=='drawing') assert.ok(colors>5,id+' rendered only '+colors+' colors');
    const cfg=await js("(async()=>{window.saved=JSON.parse(JSON.stringify(await testAPI.getConfig()));return {mode:saved.mode,settings:typeof saved.settings,hasPhoto:saved.source!==null}})()");
    assert.deepEqual(cfg,{mode:id,settings:'object',hasPhoto:id!=='drawing'});
    await js('testAPI.loadConfig(saved)');
    assert.equal(await js("document.getElementById('universe-play').textContent"),'Play');
  });
  await t.test('untrusted replay and raster inputs',async()=>{
    await change('memories');
    assert.ok(await js("(async()=>{for(const changes of [{mode:'__proto__'},{version:90},{source:'https://invalid.example/photo'}]){try{await testAPI.loadConfig({...savedClassic,...changes});return false}catch{}}return testAPI.mode()==='memories'})()"));
    await js(`(()=>{const d=new DataTransfer();d.items.add(new File(['<svg></svg>'],'image.png',{type:'image/png'}));const f=document.getElementById('universe-photo');f.files=d.files;f.dispatchEvent(new Event('change'))})()`);
    await wait("document.getElementById('universe-status').textContent.includes('raster')");
  });
  await t.test('375px layout, accessible controls, reduced motion, camera ownership and fullscreen',async()=>{
    await size(375,812,2,true);
    await b.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    for(const id of modes) {
      await change(id);
      assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),id+' overflows');
      assert.equal(await js("document.getElementById('universe-play').textContent"),'Play',id);
      assert.equal(await js("document.getElementById('universe-camera').contains(document.getElementById('magic-control'))"),['gesture','drawing'].includes(id));
      const unnamed=await js("Array.from(document.querySelectorAll('#universe button,#universe input,#universe select,#universe textarea')).filter(e=>e.getClientRects().length && !(e.getAttribute('aria-label')||e.getAttribute('aria-labelledby')||e.labels?.length||e.textContent.trim()||e.title)).map(e=>e.outerHTML.slice(0,90))");
      assert.deepEqual(unnamed,[],id);
    }
    await js("document.getElementById('universe-fullscreen').click()");
    await wait("document.getElementById('universe-player').classList.contains('immersive')");
    await js("document.getElementById('universe-fullscreen').click()");
    await wait("!document.getElementById('universe-player').classList.contains('immersive')");
    await change('classic');
    assert.ok(await js("document.getElementById('preview-panel').contains(document.getElementById('magic-control'))"));
  });
  await t.test('quality control, frame timing and resource ownership after repeated switches',async()=>{
    await b.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    for(const width of [1280,375]) {
      await size(width,width===1280?800:812,width===1280?1:2,width===375);
      for(const id of modes) {
        await change(id);
        if(id==='gesture') await js("Array.from(document.querySelectorAll('#universe-controls button')).find(b=>b.textContent==='Scatter').click()");
        await wait('runs.'+id+'.frames.length>=30',20000);
        const metrics=await js("(()=>{const r=runs."+id+";const p=(v,f)=>v.slice(4,29).sort((a,b)=>a-b)[Math.floor(25*f)].toFixed(1);return [p(r.frames,.5),p(r.frames,.95),p(r.intervals,.5),p(r.intervals,.95)]})()");
        t.diagnostic(width+'px '+id+' render median/p95; interval median/p95 (ms): '+metrics.join(' / '));
      }
    }
    await js("document.getElementById('universe-quality').value='low';document.getElementById('universe-quality').dispatchEvent(new Event('change'))");
    await wait('runs.drawing.quality===.4');
    await change('classic');
    const heap=async()=>{await b.send('HeapProfiler.collectGarbage');return (await b.send('Runtime.getHeapUsage')).usedSize/1048576;};
    const before=await heap();
    for(const id of modes) await change(id);
    await change('classic');
    t.diagnostic('Main-page JS heap after GC, one mode cycle (MiB): '+before.toFixed(1)+' -> '+(await heap()).toFixed(1));
    assert.ok(await js('Object.values(runs).every(r=>r.disposed)'));
    assert.deepEqual(b.errors,[]);assert.deepEqual(b.failures,[]);
    assert.deepEqual(b.requests.filter(r=>/^https?:/.test(r)&&!r.startsWith(url)),[]);
  });
});
