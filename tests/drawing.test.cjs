'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Ink, recognizeShape} = require('../gesture-core.js');

test('shape recognition accepts closed hearts, circles and stars in either drawing direction', () => {
  for (const [name,make] of [
    ['Heart', a=>[16*Math.sin(a)**3, -13*Math.cos(a)+5*Math.cos(2*a)+2*Math.cos(3*a)+Math.cos(4*a)]],
    ['Circle', a=>[Math.sin(a),-Math.cos(a)]],
    ['Star', (a,i)=>[(i%2?.42:1)*Math.sin(a),-(i%2?.42:1)*Math.cos(a)]]
  ]) {
    const n = name === 'Star' ? 10 : 64;
    const points = Array.from({length:n+1},(_,i)=>make(i*2*Math.PI/n,i));
    assert.equal(recognizeShape(points), name);
    assert.equal(recognizeShape(points.reverse()), name);
    assert.equal(recognizeShape(points.slice(0,Math.floor(n/2))), '');
  }
});
test('ink replay preserves separate strokes, colors and widths and supports editing after rewind', () => {
  const ink = new Ink();
  ink.add(.1,.3,'#ff4499',3,0);ink.add(.2,.4,'#ff4499',3,.1);ink.end();
  ink.add(.6,.5,'#11bbff',11,2);ink.add(.65,.5,'#11bbff',11,3);
  const replay = new Ink();
  replay.restore(JSON.parse(JSON.stringify(ink.strokes)));
  assert.deepEqual(replay.strokes,ink.strokes);
  replay.truncate(2.2);assert.equal(replay.count,3);
  replay.undo(); assert.equal(replay.count,2);
  replay.add(.2,.1,'#aa00ee',7,.3); assert.equal(replay.strokes.length,2);
  replay.clear(); assert.equal(replay.count,0);
});
test('import bounds malformed or excessive strokes, coordinates, widths and timestamps', () => {
  const ink=new Ink();
  ink.restore([{color:'url(x)',width:2,points:[[1,1,0]]},
    {color:'#abcdef',width:33,points:[[300,-4,20],[5001,2,1],[0,0,Infinity]]}]);
  assert.equal(ink.count,2);assert.equal(ink.strokes[0].width,16);
  assert.deepEqual(ink.strokes[0].points,[[300,0,20],[4095,2,20]]);
  ink.restore(Array.from({length:700},()=>({color:'#ffffff',width:5,points:[[100,50,0]]})));
  assert.equal(ink.strokes.length,160);
});
