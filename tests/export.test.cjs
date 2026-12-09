'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateReplay, readReplay, recordingFormats } = require('../export.js');
const blank = () => ({version:1, mode:'classic', source:null, settings:{}});

test('offers only recording formats supported by this browser', () => {
  assert.deepEqual(recordingFormats(null), []);
  assert.deepEqual(recordingFormats({isTypeSupported:t=>t==='video/webm;codecs=vp8,opus'}), [
    {label:'WebM', mime:'video/webm;codecs=vp8,opus'}
  ]);
});
test('local replay accepts data and bounds version, types, paths, nesting, item count and file size', async () => {
  const valid = {...blank(),settings:{message:'literal { bracket ] and "quoted" text'}};
  assert.deepEqual(await readReplay(new Blob([JSON.stringify(valid)])),valid);
  assert.throws(()=>validateReplay({...valid,source:'https://example.org/photo.png'}),/PNG/);
  assert.throws(()=>validateReplay({...valid,quality:'unknown'}),/quality/);
  assert.throws(()=>validateReplay({...valid,mode:'toString'}),/version/);
  assert.throws(()=>validateReplay({...valid,time:Infinity}),/time/);
  await assert.rejects(readReplay({size:64*1024*1024+1}),/64 MiB/);
  await assert.rejects(readReplay(new Blob(['{'])),/JSON/);
  await assert.rejects(readReplay(new Blob(['['.repeat(24)+']'.repeat(24)])),/nested/);
  await assert.rejects(readReplay(new Blob(['{"version":1,"mode":"classic","source":null,"settings":{"__proto__":{}}}'])),/Unsupported/);
  assert.throws(()=>validateReplay({...valid,settings:{strokes:Array(12001).fill(0)}}),/many items/);
});
