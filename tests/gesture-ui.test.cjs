'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
class Element extends EventTarget {
  constructor(tag) {super();this.tag=tag;this.children=[];this.attrs=new Map();this.width=600;this.height=400;}
  append(...nodes) {this.children.push(...nodes);}
  setAttribute(k,v){this.attrs.set(k,v);}
  getAttribute(k){return this.attrs.get(k)??null;}
  removeAttribute(k){this.attrs.delete(k);}
  click(){this.dispatchEvent(new Event('click'));}
  getBoundingClientRect(){return {left:0,top:0,width:this.width,height:this.height};}
  getContext(){return new Proxy({}, {get:(_,k)=>k==='createRadialGradient'?()=>({addColorStop(){}}):()=>{}});}
  find(text){return this.textContent===text?this:this.children.map(c=>c.find(text)).find(Boolean);}
}
function harness(mode) {
  const document=new EventTarget(); document.createElement=tag=>new Element(tag);
  let frame;
  class Renderer {setImage(){} clearOffsets(){} dispose(){} render(_t,_f,_p,field){frame=field;}}
  const window={PointformGestureCore:require('../gesture-core.js'),ParticleRenderer:Renderer};
  vm.runInNewContext(fs.readFileSync(require.resolve('../gesture-modes.js'),'utf8'),{window,document,console});
  const controller=new AbortController();let time=0;
  const host={controls:new Element('div'),canvas:new Element('canvas'),signal:controller.signal,
    source:{},invalidate(){},getTime:()=>time,quality:()=>1,reducedMotion:false,status(){},setPlaying(){}, seek(t){time=t;}};
  const scene=window.PointformGestures.create(mode,host);
  return {host,scene,controller,frame:()=>frame,setTime:t=>{time=t;}};
}
test('interactive onboarding advances only on the required action, keyboard and buttons work without a webcam',()=>{
  const {host,scene,controller,frame}=harness('gesture'),ui=host.controls;
  ui.find('Practice gestures').click();
  ui.find('Reassemble').click();
  assert.ok(ui.find('1 of 3 · Open your palm to scatter the portrait, or choose Scatter.'));
  ui.find('Scatter').click();ui.find('Attract').click();ui.find('Heart').click();
  assert.ok(ui.find('Practice complete. Try the other particle actions.'));
  ui.find('Follow').click();
  const event=new Event('keydown');event.key='ArrowRight';host.canvas.dispatchEvent(event);
  scene.render(0);assert.equal(frame().mode,'follow');assert.ok(frame().x>.5);
  controller.abort();scene.dispose();
});
test('playground saves timeline inputs and replays them at recorded times',()=>{
  const {host,scene,frame,setTime}=harness('gesture');
  host.controls.find('Scatter').click();setTime(2);host.controls.find('Heart').click();
  const snapshot=scene.serialize();assert.equal(snapshot.events.length,2);
  scene.restore(snapshot);scene.seek(0);scene.render(0);assert.equal(frame().mode,'scatter');
  scene.render(2.1);assert.equal(frame().mode,'heart');
});
