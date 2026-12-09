// Run with Node 22+ and Chromium. CHROME_PATH overrides the browser executable.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { pathToFileURL } = require('node:url');
const { setTimeout: delay } = require('node:timers/promises');
const { createHash } = require('node:crypto');
const vm = require('node:vm');
const { gunzipSync } = require('node:zlib');
const root = path.resolve(__dirname, '..');
const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/right_hands.jpg'));

test('packaged hand task matches the pinned Google model', () => {
  const source = fs.readFileSync(path.join(root, 'hand-model-v1.js'), 'utf8');
  const encoded = source.match(/PointformHandModel = "([^"]+)"/)[1];
  assert.equal(createHash('sha256').update(gunzipSync(Buffer.from(encoded, 'base64'))).digest('hex'),
    'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1');
});

test('a stalled camera startup times out and a late model load cannot open a worker', async () => {
  const elements = new Map();
  const document = new EventTarget();
  document.getElementById = id => {
    if (!elements.has(id)) elements.set(id, new EventTarget());
    return elements.get(id);
  };
  const video = { play: async () => {}, pause() { this.paused = true; } };
  document.createElement = () => video;
  const track = Object.assign(new EventTarget(), { readyState: 'live', stop() { this.readyState = 'ended'; } });
  const stream = { getVideoTracks: () => [track], getTracks: () => [track] };
  let finishLoad;
  let watchdog;
  let workers = 0;
  const vision = { assets: () => new Promise(resolve => { finishLoad = resolve; }), handModel: () => 'model', worker: () => { workers++; } };
  const window = Object.assign(new EventTarget(), { isSecureContext: true, Worker: true, OffscreenCanvas: true,
    WebAssembly, DecompressionStream, PointformVision: vision });
  vm.runInNewContext(fs.readFileSync(path.join(root, 'hand-tracking.js'), 'utf8'), {
    document, window, navigator: { mediaDevices: { getUserMedia: async () => stream } },
    setTimeout: fn => { watchdog = fn; }, clearTimeout: () => {}
  });
  document.getElementById('magic-control').dispatchEvent(new Event('click'));
  await until(() => finishLoad);
  assert.equal(document.getElementById('camera-active').hidden, false);
  watchdog();
  assert.equal(track.readyState, 'ended');
  assert.equal(video.srcObject, null);
  assert.equal(video.paused, true);
  assert.match(document.getElementById('hand-status').textContent, /timed out/);
  finishLoad({});
  await delay(0);
  assert.equal(workers, 0);
});

async function until(fn, ms = 30000) {
  const end = Date.now() + ms;
  do {
    const answer = await fn();
    if (answer) return answer;
    await delay(65);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for ' + fn);
}

// Installed in the test tab only. Supply repeatable camera frames and count
// transfers at the worker boundary without substituting model predictions.
function cameraFixture(photo) {
  const qa = window.qa = { tracks: [], requests: [], samples: [], counts: [], workers: 0, peak: 0, scene: 'two' };
  const image = new Image();
  image.src = 'data:image/jpeg;base64,' + photo;
  const decoded = image.decode();
  qa.stream = async () => {
    await decoded;
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 382;
    const ctx = canvas.getContext('2d');
    function draw() {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 720, 382);
      if (qa.scene === 'two') ctx.drawImage(image, 0, 0);
      if (qa.scene === 'one') ctx.drawImage(image, 360, 0, 360, 382, 180, 0, 360, 382);
    }
    draw();
    const stream = canvas.captureStream(20);
    const track = stream.getVideoTracks()[0];
    qa.tracks.push(track);
    const timer = setInterval(() => track.readyState === 'ended' ? clearInterval(timer) : draw(), 50);
    return stream;
  };
  const realCamera = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async constraints => {
    qa.requests.push(constraints);
    if (qa.problem) throw new DOMException('test', qa.problem);
    if (qa.pending) await new Promise(resolve => { qa.grant = resolve; });
    if (qa.native) {
      const stream = await realCamera(constraints);
      qa.tracks.push(...stream.getTracks());
      return stream;
    }
    return qa.stream();
  };
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      this.inFlight = 0;
      qa.workers++;
      this.addEventListener('message', ({ data }) => {
        if (data.error) qa.workerError = data.error;
        if (!data.landmarks) return;
        this.inFlight--;
        qa.counts.push(data.landmarks.map(points => points.length));
        qa.samples.push(performance.now() - this.sent);
      });
    }
    postMessage(data, ...rest) {
      if (data.frame) {
        qa.peak = Math.max(qa.peak, ++this.inFlight);
        this.sent = performance.now();
      }
      if (qa.breakWorker) throw new Error('Simulated worker failure');
      return super.postMessage(data, ...rest);
    }
    terminate() { qa.workers--; super.terminate(); }
  };
}

test('camera lifecycle and local inference in Chromium', { timeout: 180000 }, async t => {
  const executable = process.env.CHROME_PATH || (process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'chromium');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'particle-hand-test-'));
  const graphics = process.env.HAND_GRAPHICS === 'native' ? [] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const browser = spawn(executable, ['--headless=new', ...graphics, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--disable-background-networking', '--disable-extensions', '--no-first-run',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  const closed = once(browser, 'exit').catch(() => {});
  let socket;
  let send;
  t.after(async () => {
    if (socket?.readyState === 1) {
      send('Browser.close').catch(() => {});
      await Promise.race([closed, delay(1500)]);
      socket.close();
    }
    if (browser.exitCode === null) browser.kill();
    await Promise.race([closed, delay(1500)]);
    if (path.dirname(profile) === os.tmpdir() && path.basename(profile).startsWith('particle-hand-test-')) {
      try {
        await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
      } catch (error) {
        if (!['EBUSY', 'EPERM'].includes(error.code)) throw error;
        t.diagnostic('Browser still holds its temporary test profile at ' + profile);
      }
    }
  });
  const portFile = path.join(profile, 'DevToolsActivePort');
  const port = await until(() => {
    if (browser.exitCode !== null) throw new Error('Chromium exited before debugging was ready.');
    try { return fs.readFileSync(portFile, 'utf8').split('\n')[0]; }
    catch (error) { if (!['EBUSY', 'ENOENT'].includes(error.code)) throw error; }
  }, 15000);
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  socket = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');
  const remote = [];
  const pending = new Map();
  let id = 0;
  socket.onclose = () => {
    for (const task of pending.values()) task.reject(new Error('Headless browser disconnected'));
    pending.clear();
  };
  socket.onmessage = ({ data }) => {
    const event = JSON.parse(data);
    if (event.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
    if (event.method === 'Network.requestWillBeSent' && /^(https?|wss?):/.test(event.params.request.url)) remote.push(event.params.request.url);
    const task = pending.get(event.id);
    if (!task) return;
    pending.delete(event.id);
    event.error ? task.reject(new Error(event.error.message)) : task.resolve(event.result);
  };
  send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    socket.send(JSON.stringify({ method, params, id }));
  });
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true, timeout: 10000 });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + cameraFixture + ')(' + JSON.stringify(fixture.toString('base64')) + ')' });
  await send('Page.navigate', { url: pathToFileURL(process.env.HAND_APP || path.join(root, 'index.html')).href });
  await until(() => evaluate("document.readyState==='complete' && !!document.getElementById('magic-control')"));
  const toggle = () => evaluate("document.getElementById('magic-control').click()");
  const check = expr => until(async () => {
    const error = await evaluate('qa.workerError');
    assert.ok(!error, error);
    return evaluate(expr);
  });
  const off = () => evaluate("qa.workers===0 && qa.tracks.every(t=>t.readyState==='ended') && document.getElementById('camera-active').hidden && document.getElementById('hand-preview').hidden");
  const status = "document.getElementById('hand-status').textContent";
  t.afterEach(async () => {
    await evaluate("if (document.getElementById('magic-control').textContent!=='Enable Magic Control') document.getElementById('magic-control').click()");
  });

  await t.test('Classic opens with camera off and playback available', async () => {
    await check("!document.getElementById('play').disabled");
    assert.equal(await evaluate('qa.requests.length'), 0);
    assert.ok(await off());
  });
  await t.test('Chromium camera permission path with fake device releases its track', async () => {
    await send('Browser.grantPermissions', { permissions: ['videoCapture'] });
    await evaluate('qa.native=true');
    await toggle();
    await check("!document.getElementById('camera-active').hidden");
    await toggle();
    assert.ok(await off());
    await evaluate('qa.native=false');
  });
  await t.test('denial, busy and missing cameras allow retry', async () => {
    for (const [name, text] of [['NotAllowedError','denied'], ['NotReadableError','unavailable'], ['NotFoundError','No camera']]) {
      await evaluate('qa.problem=' + JSON.stringify(name));
      await toggle();
      await check(status + '.includes(' + JSON.stringify(text) + ')');
      assert.ok(await off());
    }
    await evaluate('qa.problem=null');
  });
  await t.test('a cancelled permission grant cannot reactivate capture', async () => {
    await evaluate('qa.pending=true');
    await toggle();
    await check("typeof qa.grant==='function'");
    await toggle();
    await evaluate('qa.pending=false; qa.grant()');
    await check("qa.tracks.length===2 && qa.tracks.at(-1).readyState==='ended'");
    assert.ok(await off());
  });
  await t.test('offline model tracks zero, one and two hands with optional aligned preview', async () => {
    await toggle();
    await check("qa.counts.some(c=>c.length===2 && c.every(n=>n===21))");
    assert.equal(await evaluate("document.getElementById('hand-preview').hidden"), true);
    await evaluate("document.getElementById('show-hand-preview').click()");
    await check("!document.getElementById('hand-preview').hidden && document.getElementById('hand-preview').width===480");
    await evaluate("qa.scene='one'");
    await check(status + "==='1 hand tracked.'");
    await evaluate("qa.scene='blank'");
    await check(status + "==='No hands detected.'");
    await evaluate("qa.scene='two'");
    await check(status + "==='2 hands tracked.'");
    await check('qa.samples.length>=24');
    const times = (await evaluate('qa.samples')).sort((a,b) => a-b);
    t.diagnostic('Worker frame round trip (capture posted to result, ' + (graphics.length ? 'software graphics' : 'system graphics') + '): ' + times.length +
      ' samples, median ' + times[Math.floor(times.length / 2)].toFixed(1) + ' ms, p95 ' + times[Math.floor(times.length * .95)].toFixed(1) + ' ms');
    assert.equal(await evaluate('qa.peak'), 1);
    await evaluate("document.getElementById('show-hand-preview').click()");
    assert.ok(await evaluate("document.getElementById('hand-preview').hidden && document.getElementById('hand-preview').width===1"));
    await toggle();
    assert.ok(await off());
  });
  await t.test('mobile layout and cleanup on disconnect, presentation exit, hidden tab and page exit', async () => {
    await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    for (const action of [
      "qa.tracks.at(-1).dispatchEvent(new Event('ended'))",
      "document.getElementById('fullscreen').click(); document.getElementById('fullscreen').click()",
      "Object.defineProperty(document,'hidden',{configurable:true,value:true}); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden",
      "window.dispatchEvent(new Event('pagehide'))"]) {
      await toggle();
      await check("!document.getElementById('camera-active').hidden");
      assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
      await evaluate(action);
      await until(off);
    }
  });
  await t.test('unsupported API and worker startup failure leave camera off', async () => {
    await evaluate('window.savedWorker=window.Worker; window.Worker=undefined');
    const before = await evaluate('qa.requests.length');
    await toggle();
    assert.equal(await evaluate('qa.requests.length'), before);
    await evaluate('window.Worker=window.savedWorker; qa.breakWorker=true');
    await toggle();
    await check(status + ".includes('Simulated worker failure')");
    assert.ok(await off());
    await evaluate('qa.breakWorker=false');
  });
  await t.test('repeated full starts and stops release each track and worker', async () => {
    async function heap() {
      await send('HeapProfiler.collectGarbage');
      return (await send('Runtime.getHeapUsage')).usedSize / 1048576;
    }
    const before = await heap();
    for (let cycle = 0; cycle < 3; cycle++) {
      await toggle();
      await check(status + "==='2 hands tracked.'");
      await toggle();
      assert.ok(await off());
    }
    const after = await heap();
    t.diagnostic('Main-page JS heap after GC across three full cycles: ' + before.toFixed(1) + ' to ' + after.toFixed(1) + ' MiB');
  });
  await t.test('an old grant cannot replace or stop a newer live session', async () => {
    await evaluate('qa.grant=null; qa.pending=true');
    await toggle();
    await check("typeof qa.grant==='function'");
    await toggle();
    await evaluate('qa.pending=false');
    await toggle();
    await check("!document.getElementById('camera-active').hidden");
    await evaluate('qa.grant()');
    await check("qa.tracks.at(-1).readyState==='ended' && qa.tracks.at(-2).readyState==='live'");
    await toggle();
    assert.ok(await off());
  });
  await t.test('video-only capture and no external requests across sessions', async () => {
    assert.ok(await evaluate('qa.requests.every(req=>req.audio===false)'));
    assert.deepEqual(remote, []);
  });
});
