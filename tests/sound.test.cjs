'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const moduleFile = fs.readFileSync(path.resolve(__dirname, '../sound.js'), 'utf8');

function fixture(getUserMedia) {
  const window = new EventTarget(), document = new EventTarget();
  const contexts = [];
  class AudioContext {
    constructor() { this.sampleRate = 48000; contexts.push(this); }
    resume() { return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    createAnalyser() { return { disconnect() {} }; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  }
  Object.assign(window, { AudioContext, isSecureContext: true });
  vm.runInNewContext(moduleFile, { window, document, navigator: { mediaDevices: { getUserMedia } }, DOMException, atob, File, setTimeout, clearTimeout });
  return { window, document, contexts, sound: window.PointformSound };
}
function streamFixture() {
  const track = Object.assign(new EventTarget(), { readyState: 'live', stop() { this.readyState = 'ended'; } });
  return { track, stream: { getTracks: () => [track], getAudioTracks: () => [track] } };
}
test('phase 6: microphone is opt-in, audio-only, and releases on hidden tab or mode abort', async () => {
  let calls = 0, fixtureStream;
  const f = fixture(async constraints => {
    assert.equal(constraints.video, false); calls++; fixtureStream = streamFixture(); return fixtureStream.stream;
  });
  const ctrl = new AbortController(), service = f.sound.create({ signal: ctrl.signal });
  assert.equal(calls, 0); assert.equal(await service.enableMic(), true);
  assert.equal(service.getState().mic, 'active');
  assert.equal(service.stream(), null);
  f.document.hidden = true; f.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(fixtureStream.track.readyState, 'ended'); assert.equal(service.getState().mic, 'off');
  f.document.hidden = false; await service.enableMic();
  ctrl.abort(); assert.equal(fixtureStream.track.readyState, 'ended'); assert.equal(f.contexts[0].state, 'closed');
});
test('phase 6: cancellation releases a late grant and preserves a later live microphone', async () => {
  const resolvers = [];
  const f = fixture(() => new Promise(resolve => resolvers.push(resolve)));
  const service = f.sound.create(), old = streamFixture(), fresh = streamFixture();
  const first = service.enableMic(); service.disableMic();
  const second = service.enableMic(); resolvers[1](fresh.stream); await second;
  resolvers[0](old.stream); assert.equal(await first, false);
  assert.equal(old.track.readyState, 'ended'); assert.equal(fresh.track.readyState, 'live');
  service.dispose(); assert.equal(fresh.track.readyState, 'ended');
});
test('phase 6: denied, unsupported, lost microphone and disconnected devices have actionable outcomes', async () => {
  const testStream = streamFixture();
  let denied = true;
  const f = fixture(async () => { if (denied) throw new DOMException('blocked','NotAllowedError'); return testStream.stream; });
  const service = f.sound.create();
  assert.equal(await service.enableMic(), false); assert.match(service.getState().error, /denied/);
  denied = false; assert.equal(await service.enableMic(), true);
  testStream.track.dispatchEvent(new Event('ended')); assert.match(service.getState().error, /disconnected/);
  assert.equal(await service.enableMic(), false);
  f.window.isSecureContext = false; assert.equal(await service.enableMic(), false); assert.match(service.getState().error, /HTTPS/);
  service.dispose();
});
test('phase 6: blow detection requires sustained sound and rearms after silence', () => {
  const read = fixture().sound.meter(), wave = new Uint8Array(1024), bins = new Uint8Array(512);
  let count = 0, time = 0;
  function emit(loops, amplitude) {
    wave.fill(128 + amplitude); bins.fill(amplitude ? 90 : 0);
    for (let i = 0; i < loops; i++) if (read(wave, bins, 48000, time += 20).blow) count++;
  }
  emit(5, 50); assert.equal(count, 0);
  emit(40, 50); assert.equal(count, 1);
  emit(50, 0); emit(30, 50); assert.equal(count, 2);
});
test('phase 7: frequency bands, level smoothing and clap onsets respond independently', () => {
  const read = fixture().sound.meter(), wave = new Uint8Array(1024).fill(128), bins = new Uint8Array(512);
  const quiet = read(wave,bins,48000,0); assert.equal(quiet.level,0);
  bins.fill(245,1,5); wave.fill(180);
  const loud = read(wave,bins,48000,35);
  assert.ok(loud.bass > .5 && loud.mid === 0 && loud.treble === 0); assert.equal(loud.clap,true); assert.ok(loud.level>0);
  wave.fill(128); read(wave,bins,48000,80);
  wave.fill(180); assert.equal(read(wave,bins,48000,120).clap,false);
  wave.fill(128); bins.fill(0); read(wave,bins,48000,580);
  wave.fill(182); bins.fill(255,48,150);
  const high = read(wave,bins,48000,620);
  assert.ok(high.treble>.7 && high.bass===0); assert.equal(high.clap,true);
});
test('phase 7: local audio validation rejects oversized, executable and external inputs', () => {
  const sound = fixture().sound;
  assert.throws(() => sound.validateFile({ name: 'x.mp3', type:'audio/mpeg',size:12*1024*1024 }),/10 MiB/);
  assert.throws(() => sound.validateFile({ name: 'x.wav', type:'text/html',size:900 }),/audio/);
  assert.throws(() => sound.unpack({ name: 'x', data: 'https://example.test/x.mp3' }),/format/);
  assert.throws(() => sound.unpack({ name: 'x', data: 'data:text/html;base64,QUJD' }),/format/);
  assert.equal(sound.unpack({ name: 'voice.wav', data: 'data:audio/wav;base64,QUJD' }).size,3);
});
