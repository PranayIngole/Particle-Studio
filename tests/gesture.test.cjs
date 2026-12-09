'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Recognizer } = require('../gesture-core.js');
function hand(x, fingers = [1,1,1,1]) {
  const h = Array.from({length:21}, () => ({x,y:.64,z:0}));
  h[0].y=.82; h[4]={x:x-.12,y:.62,z:0};
  for (let i=0;i<4;i++) {
    const b=5+i*4, bx=x+(i-1.5)*.045;
    h[b]={x:bx,y:.62}; h[b+1]={x:bx,y:.53};
    h[b+2]={x:bx,y:fingers[i] ? .47:.58};
    h[b+3]={x:bx,y:fingers[i] ? .40:.68};
  }
  return h;
}
function settle(r,h,t=0) {
  r.update({landmarks:h,time:t});
  return r.update({landmarks:h,time:t+100});
}
for (const [fingers,action] of [[[1,1,1,1],'scatter'],[[0,0,0,0],'assemble'],[[1,0,0,0],'trail'],[[1,1,0,0],'follow']]) {
  test('recognizes '+action+' after a stable pose', () => {
    const h=hand(.4,fingers), r=new Recognizer();
    assert.equal(r.update({landmarks:[h],time:25}).mode,'idle');
    assert.equal(r.update({landmarks:[h],time:55}).mode,'idle');
    assert.equal(r.update({landmarks:[h],time:110}).mode,action);
  });
}
test('pinch, release, mirrored pointer and lost hands', () => {
  const r=new Recognizer(), h=hand(.25); h[4]={...h[8]};
  const pinch=settle(r,[h]);
  assert.equal(pinch.mode,'pinch'); assert.equal(pinch.x,1-h[8].x);
  assert.equal(settle(r,[hand(.28)],200).mode,'release');
  assert.equal(r.update({landmarks:[hand(.28)],time:650}).mode,'scatter');
  assert.equal(settle(r,[],700).mode,'idle');
});
test('two-hand direction is relative and insensitive to hand ordering', () => {
  const r = new Recognizer();
  assert.equal(settle(r,[hand(.35),hand(.65)]).mode,'follow');
  assert.equal(settle(r,[hand(.81),hand(.19)],200).mode,'explode');
  assert.equal(settle(r,[hand(.32),hand(.68)],400).mode,'compress');
});
test('two hand heart requires upper index and lower thumb contact', () => {
  const a=hand(.33), b=hand(.67);
  a[8]={x:.49,y:.38}; b[8]={x:.51,y:.38};
  a[4]={x:.49,y:.58}; b[4]={x:.51,y:.58};
  assert.equal(settle(new Recognizer(),[a,b]).mode,'heart');
});
test('confidence gating rejects incomplete and stale poses', () => {
  const r=new Recognizer(); settle(r,[hand(.5)]);
  assert.equal(r.update({landmarks:[hand(.5)],confidence:[.51],time:130}).mode,'idle');
  assert.equal(r.update({landmarks:[[]],time:180}).mode,'idle');
  settle(r,[hand(.5)],250);
  assert.equal(r.update({landmarks:[hand(.5)],time:5000}).mode,'idle');
});

test('particle engine applies and releases every force on the existing point buffer', () => {
  const vm=require('node:vm'), fs=require('node:fs');
  const window={devicePixelRatio:1,matchMedia:()=>({matches:false})};
  vm.runInNewContext(fs.readFileSync(require.resolve('../particles.js'),'utf8'),{window,performance});
  const ctx={createImageData:(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)}),putImageData(){}};
  const canvas={width:160,height:100,getBoundingClientRect:()=>({left:0,top:0,width:160,height:100}),getContext:()=>ctx};
  const r=new window.ParticleRenderer(canvas);
  r.data={count:1,aspect:1,cols:30,rows:30,x:[-.2],y:[.25],sx:[.7],sy:[-.3],lift:[.7],grain:[.5],finalRed:[245],finalGreen:[210],finalBlue:[100],finalAlpha:[250]};
  r.offsetX=new Float32Array(1);r.offsetY=new Float32Array(1);r.setClarity(0);
  const positions=new Set();
  for (const mode of ['follow','scatter','explode','compress','heart','pinch','release']) {
    r.render(1,'studio',null,{mode,x:.19,y:.7,quality:1,instant:true});
    positions.add([r.offsetX[0],r.offsetY[0]].join('/'));
  }
  assert.equal(positions.size,7);
  assert.equal(r.offsetX[0],0);assert.equal(r.offsetY[0],0);
});
