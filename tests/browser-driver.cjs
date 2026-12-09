'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');

async function browser(t) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'universe-test-'));
  const exe = process.env.CHROME_PATH || (process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'chromium');
  const child = spawn(exe, ['--headless=new','--no-first-run','--disable-extensions','--disable-background-networking',
    '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required',
    '--remote-debugging-port=0','--user-data-dir=' + profile,'about:blank'], { windowsHide:true, stdio:'ignore' });
  let startupError, socket, send;
  child.on('error', err => { startupError = err; });
  const closed = once(child,'exit').catch(() => {});
  t.after(async () => {
    if (socket?.readyState === 1) {
      send('Browser.close').catch(() => {});
      await Promise.race([closed,delay(2500)]);
      socket.close();
    }
    if (child.exitCode === null) child.kill();
    await Promise.race([closed,delay(1500)]);
    if (path.dirname(profile) === os.tmpdir() && path.basename(profile).startsWith('universe-test-')) {
      try { await fs.promises.rm(profile, { recursive:true,force:true,maxRetries:5,retryDelay:200 }); }
      catch (e) { if (!['EBUSY','EPERM'].includes(e.code)) throw e; t.diagnostic('Chrome retained its temporary profile: ' + profile); }
    }
  });
  const deadline = Date.now() + 15000;
  const portFile = path.join(profile,'DevToolsActivePort');
  let port;
  while (!port && Date.now() < deadline) {
    if (startupError) throw startupError;
    if (child.exitCode !== null) throw new Error('Chrome exited on startup with ' + child.exitCode);
    try { port = fs.readFileSync(portFile,'utf8').split('\n')[0]; }
    catch (e) { if (!['EBUSY','ENOENT'].includes(e.code)) throw e; }
    if (!port) await delay(70);
  }
  if (!port) throw new Error('Chrome did not start its debugging endpoint.');
  const tabs = await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  await once(socket,'open');
  const pending = new Map(), errors = [], requests = [], failures = [], downloads = [];
  let id = 0;
  socket.onclose = () => { for (const task of pending.values()) task.reject(new Error('Chrome closed')); pending.clear(); };
  socket.onmessage = ({data}) => {
    const event = JSON.parse(data);
    if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.exception?.description || event.params.exceptionDetails.text);
    if (event.method === 'Network.requestWillBeSent') requests.push(event.params.request.url);
    if (event.method === 'Network.responseReceived' && event.params.response.status >= 400) failures.push(event.params.response.url);
    if (event.method === 'Browser.downloadWillBegin') downloads.push({guid:event.params.guid,name:event.params.suggestedFilename,state:'started'});
    if (event.method === 'Browser.downloadProgress') { const d = downloads.find(x => x.guid === event.params.guid); if (d) d.state = event.params.state; }
    const task = pending.get(event.id);
    if (task) {
      pending.delete(event.id);
      if (event.error) task.reject(new Error(event.error.message)); else task.resolve(event.result);
    }
  };
  send = (method,params = {}) => new Promise((resolve,reject) => {
    pending.set(++id,{resolve,reject}); socket.send(JSON.stringify({id,method,params}));
  });
  async function evaluate(expression) {
    const r = await send('Runtime.evaluate', {expression,returnByValue:true,awaitPromise:true,userGesture:true,timeout:20000});
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  async function wait(expression, timeout = 15000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const result = await evaluate(expression);
      if (result) return result;
      await delay(70);
    }
    throw new Error('Timed out waiting for ' + expression + (errors.length ? '\n' + errors.at(-1) : ''));
  }
  await Promise.all(['Page.enable','Runtime.enable','Network.enable'].map(cmd => send(cmd)));
  async function navigate(url) {
    await send('Page.navigate',{url});
    await wait('document.readyState==="complete" && location.href === ' + JSON.stringify(url));
  }
  return {send,eval:evaluate,wait,navigate,errors,requests,failures,downloads};
}
module.exports = {browser};
