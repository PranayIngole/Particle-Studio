(() => {
  'use strict';
  const { Recognizer, Ink, recognizeShape, clamp, colorOK, labels } = window.PointformGestureCore;
  const actions = ['follow','scatter','assemble','pinch','release','explode','compress','heart','trail'];
  const names = ['Follow','Scatter','Reassemble','Attract','Release','Explode','Compress','Heart','Draw trail'];
  function element(tag, text, parent) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (parent) parent.append(el);
    return el;
  }
  function button(parent, label, fn) {
    const b = element('button', label, parent);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function group(parent, caption) {
    const block = element('fieldset','',parent);
    element('legend',caption,block);
    const inner = element('div','',block);
    inner.className = 'gesture-actions';
    return inner;
  }
  function stageInput(host, move, end) {
    const c = host.canvas, signal = host.signal;
    const oldIndex = c.getAttribute('tabindex');
    const oldDescription = c.getAttribute('aria-description');
    c.tabIndex = 0;
    c.setAttribute('aria-description','Use arrow keys to move the cursor. Space starts or lifts the pen.');
    let primary = null, keyboardDown = false, x=.5, y=.5;
    function point(e) {
      const r=c.getBoundingClientRect();
      x=clamp((e.clientX-r.left)/Math.max(1,r.width));
      y=clamp((e.clientY-r.top)/Math.max(1,r.height));
      move(x,y,primary!==null,'pointer');
    }
    c.addEventListener('pointerdown',e=>{
      if (!e.isPrimary || e.button !== 0) return;
      keyboardDown=false;
      primary=e.pointerId;
      if (c.setPointerCapture && e.isTrusted) c.setPointerCapture(e.pointerId);
      point(e);
    },{signal});
    c.addEventListener('pointermove',e=>{ if(e.isPrimary && (primary===e.pointerId || e.pointerType==='mouse')) point(e); },{signal});
    // Record the release position too: browsers may coalesce the last move of a
    // quick drag into the pointerup, which would otherwise shorten the stroke.
    // Chrome can drop capture while the button is still held, so losing capture
    // does not lift the pen. A document listener catches releases off the canvas.
    function up(e) {
      if (primary !== e.pointerId) return;
      if (e.type === 'pointerup' && e.target === c) point(e);
      primary=null; end('pointer');
    }
    c.addEventListener('pointerup',up,{signal});
    c.addEventListener('pointercancel',up,{signal});
    document.addEventListener('pointerup',up,{signal});
    document.addEventListener('pointercancel',up,{signal});
    c.addEventListener('keydown',e=>{
      if (e.key===' ' || e.key==='Enter') {
        e.preventDefault();
        if (e.repeat) return;
        keyboardDown=!keyboardDown;
        if (keyboardDown) move(x,y,true,'keyboard'); else end('keyboard');
        return;
      }
      const delta = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if (!delta) return;
      e.preventDefault();
      const step=e.shiftKey ? .055:.015;
      x=clamp(x+delta[0]*step); y=clamp(y+delta[1]*step); move(x,y,keyboardDown,'keyboard');
    },{signal});
    c.addEventListener('blur',()=>{ keyboardDown=false; primary=null; end(); },{signal});
    signal.addEventListener('abort',()=>{
      if(primary!==null && c.hasPointerCapture?.(primary)) c.releasePointerCapture(primary);
      if(oldIndex===null) c.removeAttribute('tabindex'); else c.setAttribute('tabindex',oldIndex);
      if(oldDescription===null) c.removeAttribute('aria-description'); else c.setAttribute('aria-description',oldDescription);
    },{once:true});
  }
  function handInput(host,fn) {
    const detector=new Recognizer();
    document.addEventListener('pointform:landmarks',e=>fn(detector.update(e.detail)),{signal:host.signal});
  }
  function backdrop(ctx,w,h,heart) {
    ctx.save();
    ctx.globalCompositeOperation='destination-over';
    const g=ctx.createRadialGradient(w*.5,h*.46,0,w*.5,h*.5,Math.max(w,h)*.67);
    g.addColorStop(0,heart?'#38203a':'#211d39'); g.addColorStop(.56,'#101022'); g.addColorStop(1,'#060711');
    ctx.fillStyle=g; ctx.fillRect(0,0,w,h); ctx.restore();
  }
  function glowLine(ctx,points,color,width,w,h,scale=1) {
    if (!points.length) return;
    ctx.save();
    ctx.lineWidth=width;ctx.lineCap=ctx.lineJoin='round';
    ctx.strokeStyle=ctx.fillStyle=color;ctx.shadowColor=color;ctx.shadowBlur=width*1.7;
    ctx.beginPath();
    const [firstX,firstY]=points[0];
    if(points.length===1) {
      ctx.arc(firstX*w/scale,firstY*h/scale,width/2,0,Math.PI*2);ctx.fill();
    } else {
      ctx.moveTo(firstX*w/scale,firstY*h/scale);
      for(let i=1;i<points.length;i++) ctx.lineTo(points[i][0]*w/scale,points[i][1]*h/scale);
      ctx.stroke();
    }
    ctx.restore();
  }
  function playground(host, panel) {
    const c=host.canvas, ctx=c.getContext('2d');
    const renderer=new window.ParticleRenderer(c);
    renderer.setImage(host.source);
    let state={mode:'assemble',x:.5,y:.5}, selected='follow', dirty=true, playing=false;
    let events=[], prevTime=-1, playback=false, cursor=0, guide=-1;
    let wasTrails=false, lastWidth=0,lastHeight=0,lastQuality=0;
    const output=element('p','Reassembled',panel);
    output.setAttribute('role','status');
    const bank=group(panel,'Particle action');
    const keys=new Map();
    function select(action) {
      selected=action;
      for(const [key,b] of keys) b.setAttribute('aria-pressed',String(key===selected));
    }
    function update(next,record=true) {
      if(record) {
        const t=Math.round(host.getTime()*1000);
        if(playback) { events=events.filter(a=>a.t<=t); playback=false; }
        const prev=events[events.length-1];
        if (!prev || prev.mode!==next.mode || (t-prev.t>=55 && Math.hypot(prev.x-next.x,prev.y-next.y)>.004)) {
          if (events.length===4096) events.splice(0,256);
          events.push({t,mode:next.mode,x:Math.round(next.x*4095)/4095,y:Math.round(next.y*4095)/4095});
        }
      }
      const changed=state.mode!==next.mode;
      dirty=dirty || changed || Math.abs(state.x-next.x)+Math.abs(state.y-next.y)>.001;
      state=next;
      if(changed) output.textContent=labels[state.mode];
      if(record && guide>=0 && guide<lessons.length && state.mode===lessons[guide].action) {
        guide++; showLesson();
      }
      host.invalidate();
    }
    actions.forEach((a,i)=>keys.set(a,button(bank,names[i],()=>{
      select(a); update({mode:a,x:state.x,y:state.y});
    })));
    select(selected);
    const instructions=element('p','Choose an action, then move on the canvas. Drag to draw a trail. The arrow keys also move the cursor.',panel);
    instructions.className='gesture-help';
    const lessons=[
      {action:'scatter',text:'Open your palm to scatter the portrait, or choose Scatter.'},
      {action:'pinch',text:'Touch your thumb and index fingertip to attract the particles, or choose Attract.'},
      {action:'heart',text:'Touch both index fingertips above both touching thumbs to form a heart, or choose Heart.'}
    ];
    const trainer=element('section','',panel);trainer.className='gesture-guide';
    const guideButton=button(trainer,'Practice gestures',()=>{guide=guide>=0 && guide<lessons.length ? -1:0;showLesson();});
    const prompt=element('p','',trainer);prompt.setAttribute('role','status');
    function showLesson() {
      prompt.hidden=guide<0;
      if(guide>=0) prompt.textContent=guide<lessons.length ? (guide+1)+' of '+lessons.length+' · '+lessons[guide].text:'Practice complete. Try the other particle actions.';
      guideButton.textContent=guide<0?'Practice gestures':guide===lessons.length?'Practice again':'End practice';
    }
    showLesson();
    stageInput(host,(x,y,down)=>{ if(selected!=='trail'||down)update({mode:selected,x,y}); },()=>{
      if(selected==='trail'||selected==='pinch') update({mode:'release',x:state.x,y:state.y});
    });
    handInput(host,input=>update(input));
    function seek(t) {
      playback=true;cursor=0;prevTime=-1;
      state={mode:'assemble',x:.5,y:.5};
      while(cursor<events.length && events[cursor].t<=t*1000) state=events[cursor++];
      output.textContent=labels[state.mode]; dirty=true;renderer.clearOffsets();
    }
    function paintTrail(t) {
      const now=t*1000;
      let i=playback ? cursor-1 : events.length-1;
      for(;i>0 && now-events[i].t<1150;i--) {
        const a=events[i-1],b=events[i];
        if(a.mode!=='trail'||b.mode!=='trail'||b.t-a.t>450)continue;
        ctx.globalAlpha=clamp(1-(now-b.t)/1150);
        glowLine(ctx,[[a.x,a.y],[b.x,b.y]],'#9ceaff',Math.max(1.4,c.width*.003),c.width,c.height);
      }
      ctx.globalAlpha=1;
    }
    return {
      render(t) {
        if(playback) {
          if(t<prevTime) seek(t);
          while(cursor<events.length && events[cursor].t<=t*1000) update(events[cursor++],false);
        }
        const last=events[(playback?cursor:events.length)-1];
        const trails=last && (state.mode==='trail'||state.mode==='release') && t*1000-last.t<1150;
        const q=host.quality();
        if(!dirty&&!renderer.settling&&!trails&&!wasTrails&&lastWidth===c.width&&lastHeight===c.height&&q===lastQuality){prevTime=t;return;}
        renderer.render(1,'studio',null,{...state,quality:q,instant:host.reducedMotion||!playing});
        backdrop(ctx,c.width,c.height,state.mode==='heart');
        if(trails) paintTrail(t);
        lastWidth=c.width;lastHeight=c.height;lastQuality=q;wasTrails=trails;dirty=false;prevTime=t;
      },
      duration:()=>0, seek,
      setPlaying(on){playing=on;dirty=true;},
      setSource(image){renderer.setImage(image);dirty=true;},
      serialize(){return {action:selected,events:events.map(e=>({...e}))};},
      restore(raw){
        select(actions.includes(raw.action)?raw.action:'follow');
        events=Array.isArray(raw.events)?raw.events.slice(0,4096).filter(e=>e&&Object.hasOwn(labels,e.mode)&&
          Number.isFinite(e.t)&&e.t>=0&&Number.isFinite(e.x)&&Number.isFinite(e.y)).map(e=>({mode:e.mode,x:clamp(e.x),y:clamp(e.y),t:clamp(e.t,0,86400000)})).sort((a,b)=>a.t-b.t):[];
        seek(host.getTime());
      },
      dispose(){renderer.dispose();events=[];}
    };
  }
  function drawing(host, panel) {
    const {canvas, signal} = host;
    const ctx = canvas.getContext('2d');
    const ink = new Ink();
    const layer = document.createElement('canvas');
    const pen = layer.getContext('2d');
    let strokeIndex = 0, pointIndex = 0, visibleCount = 0;
    let lastTime = -1, lastRevision = -1, lastSculptureTime = -1;
    let renderer = null, sculptureAt = null, owner = '', lastHandTime = null;
    let disposed = false;

    const tools = element('div','',panel);
    tools.className = 'gesture-ink-tools';
    const color = element('input','',element('label','Ink color',tools));
    color.type = 'color'; color.value = '#99ddff';
    const width = element('input','',element('label','Stroke thickness',tools));
    width.type = 'range'; width.min = '1'; width.max = '16'; width.value = '4';
    const shapes = element('input','',element('label','Identify shapes',tools));
    shapes.type = 'checkbox'; shapes.checked = true;
    const actions = group(panel,'Drawing');
    const undo = button(actions,'Undo stroke',() => edit(true));
    const clear = button(actions,'Clear drawing',() => edit(false));
    const sculpture = button(actions,'Animate sculpture',convert);
    const save = button(actions,'Save drawing PNG',download);
    const output = element('p','',panel);
    output.setAttribute('role','status');
    const instructions = element('p','Drag to draw, or point your index finger with your other fingers folded. On the focused canvas, use the arrow keys to move and Space to lower or lift the pen.',panel);
    instructions.className = 'gesture-help';
    const cursor = element('span','',canvas.parentElement);
    cursor.className = 'gesture-pen-cursor'; cursor.hidden = true;
    cursor.setAttribute('aria-hidden','true');

    function sync() {
      undo.disabled = clear.disabled = !ink.count;
      save.disabled = !visibleCount;
      sculpture.disabled = !visibleCount && sculptureAt === null;
      sculpture.textContent = sculptureAt === null ? 'Animate sculpture' : 'Return to drawing';
    }
    function finish(source) {
      if (source && source !== owner) return;
      if (ink.current && shapes.checked) {
        const shape = recognizeShape(ink.current.points);
        output.textContent = shape ? shape + ' detected.' : '';
      }
      ink.end(); owner = '';
    }
    function resetLayer() {
      pen.clearRect(0,0,layer.width,layer.height);
      strokeIndex = pointIndex = visibleCount = 0;
      lastTime = lastRevision = lastSculptureTime = -1;
    }
    function releaseSculpture() {
      renderer?.dispose();
      renderer = null; sculptureAt = null;
      lastSculptureTime = -1;
    }
    function branch() {
      const end = ink.strokes.at(-1)?.points.at(-1)?.[2] || 0;
      if (end > Math.round(host.getTime()*1000)) {
        ink.truncate(host.getTime());
        resetLayer();
      }
    }
    function edit(undoOnly) {
      finish(); releaseSculpture(); branch();
      if (undoOnly) ink.undo(); else ink.clear();
      resetLayer(); sync(); host.invalidate();
      output.textContent = undoOnly ? 'Last stroke removed.' : 'Drawing cleared.';
    }
    function mark(x,y,source) {
      if (sculptureAt !== null || disposed) return;
      if (source === 'hand' && (owner === 'keyboard' || owner === 'pointer')) return;
      if (source !== owner) { finish(); branch(); owner = source; }
      if (ink.add(x,y,color.value,Number(width.value),host.getTime())) {
        host.invalidate(); undo.disabled = clear.disabled = false;
      }
    }
    function cursorAt(x,y) {
      cursor.hidden = false;
      cursor.style.left = (x*100)+'%';
      cursor.style.top = (y*100)+'%';
    }
    stageInput(host,(x,y,down,source) => {
      if (source === 'keyboard') cursorAt(x,y);
      else cursor.hidden = true;
      if (down) mark(x,y,source);
    }, finish);
    const detector = new Recognizer();
    document.addEventListener('pointform:landmarks', ({detail}) => {
      const {time} = detail;
      if (lastHandTime !== null && (time < lastHandTime || time-lastHandTime > 2000)) finish('hand');
      lastHandTime = time;
      const pose = detector.update(detail);
      if (pose.mode === 'trail' && detector.candidate === 'trail') mark(pose.x,pose.y,'hand');
      else finish('hand');
    }, {signal});
    canvas.addEventListener('blur',() => { cursor.hidden = true; },{signal});
    // Redraw a settled sculpture when the shared particle brightness changes.
    document.addEventListener('pointform:brightness',() => { lastSculptureTime = NaN; host.invalidate(); },{signal});
    document.addEventListener('visibilitychange',() => {
      if (document.hidden) { finish(); detector.reset(); cursor.hidden = true; }
    }, {signal});
    for (const input of [color,width]) input.addEventListener('input',() => finish(),{signal});
    shapes.addEventListener('change',() => { output.textContent = ''; },{signal});

    // Keep finished segments in a transparent bitmap. Going backwards or resizing
    // rebuilds it from normalized stroke data. Forward playback appends only new ink.
    function append(stroke, begin, end) {
      const w = layer.width, h = layer.height;
      const size = Math.max(1,stroke.width * Math.min(w,h)/420);
      const points = stroke.points;
      const first = Math.max(0,begin-1);
      pen.save();
      pen.lineCap = pen.lineJoin = 'round';
      pen.lineWidth = size; pen.fillStyle = pen.strokeStyle = stroke.color;
      pen.shadowBlur = Math.min(24,size*1.65); pen.shadowColor = stroke.color;
      pen.beginPath();
      if (end-first === 1) {
        pen.arc(points[first][0]*w/4095,points[first][1]*h/4095,size*.5,0,2*Math.PI);
        pen.fill();
      } else {
        pen.moveTo(points[first][0]*w/4095,points[first][1]*h/4095);
        for (let i=first+1;i<end;i++) pen.lineTo(points[i][0]*w/4095,points[i][1]*h/4095);
        pen.stroke();
      }
      pen.shadowBlur = 0; pen.fillStyle = '#fbf5ff';
      for (let i=begin;i<end;i++) {
        if (i%4) continue;
        const offset = size*(.7 + .4*Math.sin(i));
        const x=points[i][0]*w/4095 + Math.cos(i*2.4)*offset;
        const y=points[i][1]*h/4095 + Math.sin(i*2.4)*offset;
        pen.fillRect(x,y,Math.max(1,size*.24),Math.max(1,size*.24));
      }
      pen.restore();
    }
    function updateLayer(time) {
      if (layer.width !== canvas.width || layer.height !== canvas.height) {
        layer.width = canvas.width; layer.height = canvas.height; resetLayer();
      } else if (time < lastTime) resetLayer();
      const cutoff = Math.round(time*1000);
      const oldCount = visibleCount;
      while (strokeIndex < ink.strokes.length) {
        const stroke = ink.strokes[strokeIndex], points = stroke.points;
        const from = pointIndex;
        while (pointIndex < points.length && points[pointIndex][2] <= cutoff) pointIndex++;
        if (pointIndex > from) { append(stroke,from,pointIndex); visibleCount += pointIndex-from; }
        if (pointIndex < points.length || strokeIndex+1 === ink.strokes.length) break;
        strokeIndex++; pointIndex=0;
      }
      const changed = lastRevision !== ink.revision || visibleCount !== oldCount || lastTime < 0;
      lastRevision = ink.revision; lastTime = time;
      return changed;
    }
    function convert() {
      if (sculptureAt !== null) {
        releaseSculpture(); resetLayer(); sync(); host.invalidate();
        return;
      }
      finish(); branch(); updateLayer(host.getTime());
      if (!visibleCount) return;
      sculptureAt = host.getTime(); cursor.hidden = true;
      host.setPlaying(!host.reducedMotion); sync(); host.invalidate();
    }
    function draw(time) {
      if (disposed) return;
      const showSculpture = sculptureAt !== null && time >= sculptureAt;
      const changed = updateLayer(time);
      if (showSculpture) {
        try {
          if (!renderer) {
            renderer = new window.ParticleRenderer(canvas);
            renderer.setPalette('original'); renderer.setImage(layer);
          }
          const progress = host.reducedMotion ? 1 : clamp((time-sculptureAt)/7);
          if (changed || lastSculptureTime !== progress) {
            renderer.render(progress,'studio',null,{mode:'assemble',quality:host.quality(),instant:true,x:.5,y:.5});
            backdrop(ctx,canvas.width,canvas.height,false);
          }
          lastSculptureTime = progress;
        } catch (error) {
          releaseSculpture();resetLayer();
          host.status(error.message || 'The drawing could not become a sculpture.');
          host.invalidate();
        }
      } else if (changed || lastSculptureTime !== -1) {
        ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(layer,0,0);
        backdrop(ctx,canvas.width,canvas.height,false);
        lastSculptureTime = -1;
      }
      sync();
    }
    function download() {
      updateLayer(host.getTime());
      if (!visibleCount) return;
      const link = document.createElement('a');
      link.download = 'air-drawing.png'; link.href = layer.toDataURL('image/png');
      document.body.append(link); link.click(); link.remove();
    }
    sync();
    return {
      render:draw, duration:()=>0,
      seek(time) { finish(); if (time < lastTime) resetLayer(); host.invalidate(); },
      setPlaying(on) { if (!on) finish(); },
      serialize() {
        return {color:color.value,width:Number(width.value),recognition:shapes.checked,sculptureAt,
          strokes:ink.strokes.map(s=>({color:s.color,width:s.width,points:s.points.map(p=>p.slice())}))};
      },
      restore(settings) {
        finish(); releaseSculpture(); ink.restore(settings?.strokes);
        color.value = colorOK(settings?.color) ? settings.color : '#99ddff';
        width.value = Number.isFinite(settings?.width) ? clamp(settings.width,1,16) : 4;
        shapes.checked = settings?.recognition !== false;
        if (ink.count && Number.isFinite(settings?.sculptureAt)) {
          sculptureAt = Math.max(ink.strokes.at(-1).points.at(-1)[2]/1000,clamp(settings.sculptureAt,0,86400));
        }
        resetLayer(); sync(); host.invalidate();
      },
      dispose() {
        disposed=true; cursor.remove(); releaseSculpture(); ink.clear();
        layer.width=layer.height=1;
      }
    };
  }
  function create(mode,host) {
    const panel=element('div','',host.controls); panel.className='gesture-ui';
    return mode==='drawing' ? drawing(host,panel) : playground(host,panel);
  }
  window.PointformGestures={create};
})();
