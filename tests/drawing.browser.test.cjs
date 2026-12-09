'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const {browser} = require('./browser-driver.cjs');

test('Air Drawing in Chromium through the studio mode selector', {timeout:90000}, async t => {
  const {eval:js,wait,send,navigate} = await browser(t);
  await navigate(pathToFileURL(path.resolve(process.env.UNIVERSE_APP || path.join(__dirname,'../index.html'))).href);
  await wait("!document.querySelector('#play').disabled");
  await js(`window.createDrawing=PointformGestures.create;
    PointformGestures.create=(id,host)=>(window.drawingScene=createDrawing(id,host));
    window.go=id=>{const s=document.querySelector('#experience-mode');s.value=id;s.dispatchEvent(new Event('change'));};
    window.btn=text=>Array.from(document.querySelectorAll('#universe-controls button')).find(b=>b.textContent===text);
    window.c=document.querySelector('#universe-stage');
    go('drawing')`);
  await wait("!!btn('Animate sculpture')");
  await js("c.scrollIntoView({block:'center'})");
  const coords=await js("(()=>{const {left,top,width,height}=c.getBoundingClientRect();return [left+width*.2,top+height*.4,width*.33,height*.15]})()");
  const [x,y,dx,dy]=coords;
  await t.test('mouse, touch and keyboard create separate strokes and retain brush settings',async()=>{
    await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x+dx,y:y+dy,buttons:1});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x+dx,y:y+dy,button:'left'});
    await js("var col=document.querySelector('#universe-controls input[type=color]'),thick=document.querySelector('#universe-controls input[type=range]');col.value='#ff5599';col.dispatchEvent(new Event('input'));thick.value='11';thick.dispatchEvent(new Event('input'))");
    await send('Emulation.setTouchEmulationEnabled',{enabled:true});
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+dx,y}]});
    await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+dy}]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await js("c.focus(); for(const key of [' ','ArrowRight','ArrowUp',' ']) c.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}))");
    const strokes=await js('drawingScene.serialize().strokes');
    assert.equal(strokes.length,3);
    assert.equal(strokes[0].points.length,2);
    assert.equal(strokes[1].color,'#ff5599');
    assert.equal(strokes[1].width,11);
    assert.equal(strokes[2].points.length,3);
  });
  await t.test('camera index drawing lifts the pen on lost tracking',async()=>{
    await js(`window.land=(x,time)=>{
      const h=Array.from({length:21},()=>({x,y:.64}));h[0].y=.82;h[4]={x:x-.12,y:.62};
      for(let i=0;i<4;i++){const b=5+i*4,bx=x+(i-1.5)*.045;h[b]={x:bx,y:.62};h[b+1]={x:bx,y:.53};h[b+3]={x:bx,y:i===0?.40:.68}}
      document.dispatchEvent(new CustomEvent('pointform:landmarks',{detail:{landmarks:x?[h]:[],time,aspect:1}}))
    };land(.3,100);land(.3,200);land(.45,300);land(null,400);land(.7,500);land(.7,620);land(null,700)`);
    const strokes=await js('drawingScene.serialize().strokes');
    assert.equal(strokes.length,5);
    assert.equal(strokes[3].points.length,2);
    assert.equal(strokes[4].points.length,1);
  });
  await t.test('PNG download contains transparent and colored pixels and excludes the cursor',async()=>{
    await js(`window.anchorClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){window.pngURL=this.href;window.savedName=this.download};btn('Save drawing PNG').click();HTMLAnchorElement.prototype.click=anchorClick`);
    assert.equal(await js('savedName'),'air-drawing.png');
    const pixels=await js(`(async()=>{const image=new Image();image.src=pngURL;await image.decode();const cv=document.createElement('canvas');cv.width=image.width;cv.height=image.height;const ctx=cv.getContext('2d');ctx.drawImage(image,0,0);const b=ctx.getImageData(0,0,cv.width,cv.height).data;let solid=0,empty=0;for(let i=3;i<b.length;i+=4){if(b[i]>100)solid++;if(b[i]===0)empty++}return {solid,empty}})()`);
    assert.ok(pixels.solid>100 && pixels.empty>pixels.solid);
  });
  await t.test('real particle conversion, undo, clear, replay restoration, and mode cleanup',async()=>{
    await js("btn('Animate sculpture').click()");
    await wait("btn('Return to drawing') && drawingScene.serialize().sculptureAt!==null");
    const count=await js(`(()=>{window.s=drawingScene.serialize();drawingScene.render(s.sculptureAt+3);const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<data.length;i+=4)if(data[i]>90||data[i+1]>90||data[i+2]>95)n++;return n})()`);
    assert.ok(count>50,'sculpture contains luminous particles');
    await js("btn('Return to drawing').click();btn('Undo stroke').click()");
    assert.equal(await js('drawingScene.serialize().strokes.length'),4);
    await js("btn('Clear drawing').click()");
    assert.equal(await js('drawingScene.serialize().strokes.length'),0);
    await js("drawingScene.restore(s);drawingScene.seek(0);drawingScene.render(0)");
    assert.equal(await js('drawingScene.serialize().strokes.length'),5);
    await js("go('classic');land(.2,900);land(.2,1000)");
    assert.equal(await js('drawingScene.serialize().strokes.length'),0);
    assert.equal(await js("document.querySelectorAll('.gesture-pen-cursor').length"),0);
  });
});
