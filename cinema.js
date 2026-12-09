/* Local, deterministic timelines. The shell owns the animation clock and canvas size. */
(() => {
  'use strict';
  const TAU = 2 * Math.PI;
  const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
  const mix = (a, b, t) => a + (b - a) * t;
  function ease(from, to, value) {
    const t = clamp((value - from) / (to - from));
    return t * t * (3 - 2 * t);
  }
  const themes = {
    memories: {
      'Violet hour': ['#bb9bff', '#efb5c8', '#24163c'],
      Aurora: ['#75e3c7', '#abbdff', '#0d353b'],
      'Amber dusk': ['#ffc086', '#ffaba6', '#442329']
    },
    birthday: {
      'Rose gold': ['#ffb7a7', '#ffe1a3', '#452237'],
      Starlight: ['#b8b0ff', '#94deff', '#222746'],
      Peppermint: ['#99edca', '#ffb0c6', '#123835']
    },
    souls: {
      Romantic: ['#ff95ab', '#bca4ff', '#38203c'],
      Friendship: ['#ffca75', '#7de7d1', '#252e3b'],
      Family: ['#d5e797', '#ffb2a2', '#323422'],
      Anniversary: ['#f8d18c', '#e4afd5', '#382a32']
    }
  };
  const defaults = {
    memories: { message: 'Some moments become stars.', duration: 24 },
    birthday: { message: 'May this year be full of light.', duration: 24 },
    souls: { message: 'In every universe, together.', duration: 22 }
  };
  function starField() {
    let seed = 73281;
    const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
    return Array.from({ length: 128 }, () => ({ x: random(), y: random(), phase: random() * TAU, size: random() }));
  }
  // Build points once. Each sample carries targets for a photograph, a heart,
  // a spiral arm and a cake. All snapshots share the Classic foreground mask.
  function sculpture(source, seed) {
    const data = window.ParticleRenderer.sampleImage(source, 84000);
    const bins = Array.from({ length: 18 }, () => []);
    let state = seed;
    const random = () => ((state = Math.imul(1664525, state) + 1013904223 >>> 0) / 4294967296);
    for (let i = 0; i < data.count; i++) {
      const angle = random() * TAU;
      const r = Math.sqrt(random());
      const ring = random() < .21 ? .98 + random() * .02 : r;
      const sa = Math.sin(angle), ca = Math.cos(angle);
      const gx = random(), gy = random(), tier = gy < .42 ? 0 : gy < .75 ? 1 : 2;
      const widths = [.80, .63, .47], heights = [.19, .16, .14];
      const tops = [.13, -.03, -.17], u = gx - .5;
      const icing = random() < .22;
      const cakeY = tops[tier] + (icing ? .022 + .012 * Math.cos(12 * Math.PI * gx) :
        random() * heights[tier]) + .017 * Math.cos(u * Math.PI);
      const arm = (i % 3) * TAU / 3 + r * 5.8 + (random() - .5) * .46;
      bins[Math.min(17, Math.floor(data.tone[i] * 18))].push({
        x: data.x[i], y: data.y[i], sx: data.sx[i], sy: data.sy[i], sz: data.sz[i],
        scatter: data.grain[i], seed: data.lift[i], a: angle, r,
        hx: sa * sa * sa * ring, hy: -(13 * ca - 5 * Math.cos(2 * angle) - 2 * Math.cos(3 * angle) - Math.cos(4 * angle)) / 17 * ring,
        gx: Math.cos(arm) * r, gy: Math.sin(arm) * r * .37,
        cx: u * widths[tier], cy: cakeY, icing
      });
    }
    data.sample.width = data.sample.height = 1;
    return { bins, aspect: data.aspect, cols: data.cols, count: data.count };
  }

  function fit(aspect, w, h) {
    const width = Math.min(w, h * aspect);
    return { w: width, h: width / aspect };
  }
  function readNumber(value, fallback, min, max) {
    const n = Number(value);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  }
  function create(mode, host) {
    if (!Object.hasOwn(themes, mode)) throw new Error('Unknown cinematic experience.');
    const { canvas, controls, signal } = host;
    const ctx = canvas.getContext('2d');
    const initialTheme = Object.keys(themes[mode])[0];
    const settings = { ...defaults[mode], theme: initialTheme, color: themes[mode][initialTheme][0],
      partnerColor: themes[mode][initialTheme][1], density: .8, speed: 1, name: '' };
    let primary = null, partner = null, secondPhoto = '', secondName = '';
    let revision = 0, disposed = false, playing = false, waiting = false, wished = false;
    let micFrame = 0, background = null, backgroundKey = '', audio = null;
    let wishButton, secondLabel;
    const inputs = {}, stars = starField();
    let palettes;
    function updateColors() {
      // Shadows ramp up to the chosen color, highlights toward white; the shared brightness darkens both.
      palettes = [settings.color, settings.partnerColor].map(c => Array.from({ length: 18 }, (_, i) =>
        'rgb(' + [1, 3, 5].map(j => {
          const channel = parseInt(c.slice(j, j + 2), 16);
          const value = i < 10 ? channel * (.23 + .077 * i) : mix(255, channel, 1 - (i - 10) * .104);
          return Math.round(value * window.PointformBrightness.get());
        }).join(',') + ')'));
      backgroundKey = '';
    }
    updateColors();
    document.addEventListener('pointform:brightness', () => { updateColors(); refresh(); }, { signal });
    function duration() { return settings.duration / settings.speed; }
    function updateInput(key) {
      if (inputs[key]) inputs[key].value = settings[key];
    }
    function refresh() { if (!disposed) host.invalidate(); }
    function field(label, key, type, options) {
      const wrapper = document.createElement('label');
      wrapper.className = 'cinema-field';
      const title = document.createElement('span');
      title.textContent = label;
      let input;
      if (type === 'select') {
        input = document.createElement('select');
        for (const [value, text] of options) input.append(new Option(text, value));
      } else {
        input = document.createElement('input'); input.type = type;
        for (const [k,v] of Object.entries(options || {})) input.setAttribute(k, v);
      }
      input.dataset.cinema = key;
      wrapper.append(title, input);
      controls.append(wrapper);
      inputs[key] = input;
      updateInput(key);
      input.addEventListener(type === 'text' || type === 'color' ? 'input' : 'change', () => {
        const priorDuration = duration();
        const numeric = key === 'speed' || key === 'duration' || key === 'density';
        settings[key] = numeric ? readNumber(input.value, settings[key],
          key === 'duration' ? 8 : key === 'speed' ? .5 : .3, key === 'duration' ? 90 : key === 'speed' ? 2 : 1) : input.value;
        if (key === 'theme') {
          [settings.color, settings.partnerColor] = themes[mode][settings.theme];
          updateInput('color'); updateInput('partnerColor');
        }
        if (['color', 'partnerColor', 'theme'].includes(key)) updateColors();
        if (priorDuration !== duration()) host.seek(host.getTime() / priorDuration * duration());
        updateInput(key);
        refresh();
      }, { signal });
      return input;
    }
    if (mode === 'birthday') field('Birthday name', 'name', 'text', { maxlength: 60, placeholder: 'Their name' });
    field('Message', 'message', 'text', { maxlength: 180 });
    field('Theme', 'theme', 'select', Object.keys(themes[mode]).map(k => [k, k]));
    field(mode === 'souls' ? 'First color' : 'Particle color', 'color', 'color');
    if (mode === 'souls') field('Second color', 'partnerColor', 'color');
    if (mode === 'memories') {
      field('Animation length (seconds)', 'duration', 'number', { min: 8, max: 90, step: 1 });
      field('Playback speed', 'speed', 'select', [[.5, '½×'], [1, '1×'], [1.5, '1.5×'], [2, '2×']]);
      field('Particle density', 'density', 'select', [[.4, 'Light'], [.8, 'Balanced'], [1, 'Dense']]);
    }
    if (mode === 'souls') {
      const wrapper = document.createElement('label');
      wrapper.className = 'cinema-field';
      secondLabel = document.createElement('span'); secondLabel.textContent = 'Second photograph';
      const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/jpeg,image/png,image/webp';
      file.dataset.cinema = 'secondPhoto';
      wrapper.append(secondLabel, file); controls.append(wrapper);
      file.addEventListener('change', async () => {
        const item = file.files[0]; file.value = '';
        if (!item) return;
        const id = ++revision;
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(item.type) || item.size > 16 * 1024 * 1024) {
          host.status('Choose a JPG, PNG or WebP smaller than 16 MiB.'); return;
        }
        try {
          const image = await window.PointformPhoto.file(item);
          if (id !== revision || disposed) return;
          const encoded = window.PointformPhoto.encode(image);
          const normalized = await window.PointformPhoto.fromConfig(encoded);
          if (id !== revision || disposed) return;
          partner = sculpture(normalized, 192936);
          secondPhoto = encoded; secondName = item.name.slice(0, 120);
          secondLabel.textContent = 'Second photograph · ' + secondName;
          host.status('Second photograph ready.'); refresh();
        } catch (error) { if (id === revision && !disposed) host.status(error.message); }
      }, { signal });
    }
    if (mode !== 'souls') {
      audio = window.PointformSound.create({ signal, getTime:host.getTime, onState() { if (waiting) watchWish(); } });
      window.PointformSound.controls(controls, audio, { microphone: mode === 'birthday', micLabel: 'Enable wish microphone', micContainer: host.mediaControls });
    }
    if (mode === 'birthday') {
      wishButton = document.createElement('button'); wishButton.type = 'button';
      wishButton.className = 'cinema-wish'; wishButton.textContent = 'Blow out candles'; wishButton.hidden = true;
      canvas.parentElement.append(wishButton);
      wishButton.addEventListener('click', celebrate, { signal });
    }
    function watchWish() {
      if (!waiting || disposed || micFrame || audio?.getState().mic !== 'active' || document.hidden) return;
      micFrame = requestAnimationFrame(now => {
        micFrame = 0;
        if (!waiting || disposed) return;
        if (audio.sample(now).blow) celebrate();
        else watchWish();
      });
    }
    function stopWish() {
      waiting = false;
      if (micFrame) cancelAnimationFrame(micFrame);
      micFrame = 0;
      if (wishButton) wishButton.hidden = true;
    }
    function celebrate() {
      if (!waiting || disposed) return;
      wished = true; stopWish(); audio.disableMic();
      host.status('Wish made. Happy birthday' + (settings.name ? ', ' + settings.name : '') + '!');
      host.seek(.585 * duration()); host.setPlaying(true); refresh();
    }
    function setSource(image) {
      primary = image ? sculpture(image, 613417) : null;
      refresh();
    }
    if (host.source) primary = sculpture(host.source, 613417);
    function prepareBackground(w, h) {
      const key = w + '/' + h + '/' + settings.theme;
      if (key === backgroundKey) return;
      const shade = themes[mode][settings.theme][2];
      background = ctx.createRadialGradient(w * .46, h * .46, 0, w * .49, h * .48, Math.max(w, h) * .68);
      background.addColorStop(0, shade); background.addColorStop(.61, '#101222'); background.addColorStop(1, '#04050c');
      backgroundKey = key;
    }
    function sky(w, h, p, t) {
      prepareBackground(w, h); ctx.globalAlpha = 1; ctx.fillStyle = background; ctx.fillRect(0, 0, w, h);
      if (mode === 'memories') {
        ctx.fillStyle = '#010207'; ctx.globalAlpha = .68 * ease(0, .09, p) * (1 - .75 * ease(.13,.42,p));
        ctx.fillRect(0, 0, w, h);
      }
      const starAlpha = mode === 'memories' ? ease(.035,.17,p) : .82;
      const unit = Math.max(.65, Math.min(w,h) / 510);
      ctx.fillStyle = '#e1dbff';
      for (const star of stars) {
        const sparkle = host.reducedMotion ? .7 : .75 + .25 * Math.sin(t * .6 + star.phase);
        const r = (.5 + star.size * 1.15) * unit;
        ctx.globalAlpha = starAlpha * (.14 + .63 * star.size) * sparkle;
        ctx.fillRect(star.x * w, star.y * h, r, r);
        if (star.size > .96) {
          ctx.globalAlpha *= .45; ctx.fillRect(star.x * w - r, star.y * h + r / 3, 3 * r, r / 3);
          ctx.fillRect(star.x * w + r / 3, star.y * h - r, r / 3, 3 * r);
        }
      }
      ctx.globalAlpha = 1;
    }
    function sparks(w,h,t,alpha,confetti) {
      if (alpha <= 0) return;
      const colors = [settings.color, settings.partnerColor, '#fff3bc'];
      const sz = Math.min(w,h);
      for (let j = 0; j < 4; j++) {
        const period = (t * .36 + j * .271) % 1;
        const expansion = host.reducedMotion ? .67 : 1 - Math.pow(1 - period, 3);
        const radius = sz * (.10 + .024 * (j % 3)) * expansion;
        const x = w * [.15,.86,.25,.78][j], y = h * [.25,.33,.66,.17][j];
        ctx.strokeStyle = colors[j % 3]; ctx.globalAlpha = alpha * .72 * (1 - period);
        ctx.lineWidth = Math.max(1, sz / 530);
        ctx.beginPath();
        for (let i = 0; i < 28; i++) {
          const a = i * TAU / 28 + j, dx = Math.cos(a) * radius, dy = Math.sin(a) * radius;
          ctx.moveTo(x + .87 * dx, y + .87 * dy); ctx.lineTo(x + dx, y + dy);
        }
        ctx.stroke();
      }
      if (confetti && !host.reducedMotion) for (let i = 0; i < 52; i++) {
        const s = stars[i], y = (s.y + .12 * t) % 1;
        ctx.globalAlpha = alpha * .66; ctx.fillStyle = colors[i % 3];
        ctx.fillRect(w * s.x + .017 * w * Math.sin(t + s.phase), y * h, sz * .004, sz * (.008 + .005 * Math.sin(t * 3 + s.phase)));
      }
      ctx.globalAlpha = 1;
    }
    function lettering(text,x,y,width,size,alpha,small=false) {
      if (!text || !alpha) return;
      ctx.globalAlpha = alpha; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = (small ? '500 ' : 'normal ') + size + 'px ' + (small ? 'system-ui, sans-serif' : 'Georgia, serif');
      ctx.fillStyle = small ? '#ddd5e6' : '#fff7ee';
      const lines = []; let line = '';
      for (const word of text.split(/\s+/u)) {
        const next = line ? line + ' ' + word : word;
        if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
      }
      if (line) lines.push(line);
      // Keep long custom messages inside the safe area at phone aspect ratios.
      const step = Math.min(size * 1.18, canvas.height * .17 / Math.max(1, lines.length - 1));
      lines.forEach((value, i) => ctx.fillText(value, x, y + (i - (lines.length - 1) / 2) * step, width));
      ctx.globalAlpha = 1;
    }
    function photoPoints(data, side, w, h, p, t) {
      if (!data) return;
      const dual = mode === 'souls', cake = mode === 'birthday', memory = mode === 'memories';
      const sz = Math.min(w,h);
      const form = fit(data.aspect, w * (dual ? .39 : .67), h * (dual ? .45 : .57));
      const homeX = dual ? w * (side ? .73 : .27) : w * .5;
      const homeY = h * (dual ? .48 : .46);
      const spin = host.reducedMotion ? .2 : t * .40;
      const co = Math.cos(spin), si = Math.sin(spin);
      const assemble = dual ? ease(0,.16,p) : memory ? ease(.35,.57,p) : ease(.12,.32,p);
      const visible = dual ? 1 : memory ? ease(.07,.22,p) : ease(.10,.21,p);
      if (!visible) return;
      const cloud = host.reducedMotion ? 0 : memory ? 1 - ease(.12,.34,p) : 0;
      const morph = cake ? ease(.33,.51,p) : 0, dissolve = memory ? ease(.83,1,p) : 0;
      const approach = dual ? ease(.22,.41,p) * (1 - ease(.72,.87,p)) : 0;
      const rot = dual ? Math.PI * 2 * ease(.34,.59,p) * (host.reducedMotion ? .03 : 1) : 0;
      const c = Math.cos(rot), s = Math.sin(rot), spread = mix(.23,.118,approach);
      const pairX = w * .5 + (side ? 1 : -1) * spread * w * c;
      const pairY = homeY + (side ? 1 : -1) * h * .095 * s;
      const heart = dual ? ease(.51,.66,p) * (1 - ease(.72,.86,p)) : 0;
      const radius = sz * (dual ? .26 : .31), helix = .18 * Math.sin(spin * .4);
      const scale = Math.max(.35, host.quality()) * settings.density;
      const baseSize = clamp(form.w / Math.max(data.cols,1) * .78, Math.max(1,sz*.0013), Math.max(2.5,sz*.005));
      const limit = 1 / Math.sqrt(scale), dot = baseSize * limit;
      const palette = palettes[side];
      for (let k=0; k<data.bins.length;k++) {
        const bucket = data.bins[k];
        ctx.fillStyle = palette[k]; ctx.globalAlpha = visible * (.68 + .32*k/17);
        ctx.beginPath();
        for (const q of bucket) {
          if (q.seed > scale) continue;
          const fx = (dual ? pairX : homeX) + q.x * form.w, fy = (dual ? pairY : homeY) + q.y * form.h;
          const ox = (dual ? pairX : homeX) + (q.sx*co - q.sz*si) * radius;
          const oy = (dual ? pairY : homeY) + (q.sy*.69 + (q.sx*si + q.sz*co)*.22) * radius;
          let x = mix(ox,fx,assemble), y = mix(oy,fy,assemble);
          if (cloud) { x += q.sx * w*.75*cloud; y += q.sy * h*.72*cloud; }
          if (morph) { x=mix(x,w*.5+q.cx*sz*.79,morph); y=mix(y,h*.55+q.cy*sz*.79,morph); }
          if (heart) { x=mix(x,w*.5+q.hx*sz*.30,heart); y=mix(y,h*.45+q.hy*sz*.26,heart); }
          if (dissolve) {
            x=mix(x,w*.5+(q.gx*co-q.gy*si)*w*.53,dissolve);
            y=mix(y,h*.48+(q.gy*co+q.gx*helix)*h*.71,dissolve);
          }
          const size = dot * (.85 + q.scatter*.28);
          ctx.rect(x,y,size,size);
        }
        ctx.fill();
      }
      ctx.globalAlpha=1;
    }
    function halo(w,h,p,t) {
      const alpha = ease(.52,.64,p)*(1-ease(.79,.94,p));
      if (!alpha) return;
      const frame = primary ? fit(primary.aspect,w*.67,h*.57) : {w:w*.5,h:h*.5};
      const rx = Math.min(w*.46,frame.w*.60+Math.min(w,h)*.035), ry = Math.min(h*.38,frame.h*.60+.02*h);
      ctx.strokeStyle=settings.color; ctx.lineWidth=Math.max(1,Math.min(w,h)*.002);
      for(let j=0;j<2;j++) {
        ctx.globalAlpha=alpha*(j?.20:.37);ctx.beginPath();
        ctx.ellipse(w*.5,h*.46,rx*(1+j*.06),ry*(1+j*.04),j*.09,0,TAU);ctx.stroke();
      }
      ctx.fillStyle='#fff2dc'; ctx.globalAlpha=alpha*.9;
      for(let j=0;j<8;j++){
        const a= j*TAU/8+(host.reducedMotion?.15:t*.11);
        ctx.beginPath();ctx.arc(w*.5+rx*Math.cos(a),h*.46+ry*Math.sin(a),Math.max(1,w*.0018),0,TAU);ctx.fill();
      }
      ctx.globalAlpha=1;
    }
    function candles(w,h,p,t) {
      const alpha=ease(.42,.52,p);
      if (!alpha) return;
      const size = Math.min(w,h)*.79, cakeY = h*.55-.16*size;
      ctx.globalAlpha = alpha;
      for(let i=0;i<3;i++){
        const x=w*.5+(i-1)*size*.116, base=cakeY-.09*size;
        ctx.fillStyle=i===1?settings.color:settings.partnerColor;
        ctx.fillRect(x-size*.008,base,size*.016,size*.114);
        if(!wished || p < .58) {
          const glow = ctx.createRadialGradient(x,base-size*.021,0,x,base-size*.021,size*.057);
          glow.addColorStop(0,'#ffe09c99');glow.addColorStop(1,'#ffe09c00');
          ctx.fillStyle=glow;ctx.fillRect(x-size*.059,base-size*.08,size*.118,size*.118);
          const f=host.reducedMotion?1:1+.09*Math.sin(6*t+i);
          ctx.fillStyle='#ffeab6';ctx.beginPath();ctx.moveTo(x,base-size*.053*f);
          ctx.bezierCurveTo(x+size*.034,base-size*.016,x+size*.002,base+size*.014,x,base);
          ctx.bezierCurveTo(x-size*.024,base,x-size*.015,base-size*.02,x,base-size*.053*f);ctx.fill();
        }
      }
      ctx.globalAlpha=1;
    }
    function render(time) {
      if (disposed || !canvas.width || !canvas.height) return;
      const w=canvas.width,h=canvas.height,sz=Math.min(w,h);
      let p=clamp(time/duration());
      if(mode==='birthday' && !wished && p>=.58) {
        p=.58;
        if(!waiting) {
          waiting=true; wishButton.hidden=false;
          host.status('Make a wish. Blow into the enabled microphone, or select Blow out candles.');
          watchWish();
        }
        if (playing) host.setPlaying(false);
        if (Math.abs(time/duration()-.58)>.0001) host.seek(.58*duration());
      }
      const t=p*settings.duration;
      sky(w,h,p,t);
      photoPoints(primary,0,w,h,p,t);
      if(mode==='memories') {
        halo(w,h,p,t);
        sparks(w,h,t,ease(.70,.78,p)*(1-ease(.85,.96,p)),false);
        const a=ease(.61,.73,p)*(1-ease(.88,.98,p));
        lettering(settings.message,w*.5,h*(.83+(host.reducedMotion?0:(1-a)*.018)),w*.87,sz*.056,a);
      } else if(mode==='birthday') {
        if(p<.15) {
          const step=p/.05, fraction=step%1;
          lettering(String(3-Math.floor(step)),w*.5,h*.45,w*.8,sz*.21,1-.65*ease(.65,1,fraction));
        }
        candles(w,h,p,t);
        if(p>=.49 && p<.61) lettering('Make a wish',w*.5,h*.80,w*.84,sz*.067,ease(.49,.55,p));
        sparks(w,h,t,ease(.58,.68,p)*(1-.65*ease(.89,1,p)),true);
        lettering('Happy birthday'+(settings.name?', '+settings.name:'!'),w*.5,h*.18,w*.85,sz*.069,ease(.61,.74,p));
        lettering(settings.message,w*.5,h*.85,w*.86,sz*.048,ease(.69,.81,p));
      } else {
        photoPoints(partner,1,w,h,p,t);
        if(!partner) lettering('Choose a second photograph',w*.74,h*.47,w*.38,sz*.03,.8,true);
        lettering(settings.message,w*.5,h*.83,w*.87,sz*.059,ease(.80,.93,p));
      }
    }
    function seek(seconds) {
      const p=seconds/duration();
      if (mode==='birthday' && p<.58-.001) {
        if(waiting || wished) { stopWish(); wished=false; }
      }
      audio?.seek(seconds);
    }
    async function serialize() {
      const out={...settings};
      if(mode==='souls' && secondPhoto) Object.assign(out,{secondPhoto,secondName});
      if(audio) { const clip=await audio.exportClip(); if(clip) out.soundtrack=clip; }
      if(mode==='birthday') out.wishMade=wished;
      return out;
    }
    async function restore(value) {
      if(!value || typeof value!=='object') return;
      if(Object.hasOwn(themes[mode], value.theme)) settings.theme=value.theme;
      for(const key of ['color','partnerColor']) if(/^#[0-9a-f]{6}$/i.test(value[key])) settings[key]=value[key];
      if(typeof value.message==='string') settings.message=value.message.slice(0,180);
      if(typeof value.name==='string') settings.name=value.name.slice(0,60);
      settings.duration=readNumber(value.duration,settings.duration,8,90);
      settings.speed=readNumber(value.speed,settings.speed,.5,2);
      settings.density=readNumber(value.density,settings.density,.3,1);
      for(const key of Object.keys(inputs)) updateInput(key);
      updateColors(); stopWish(); wished=mode==='birthday' && value.wishMade===true;
      if(mode==='souls') {
        const id=++revision;
        if(value.secondPhoto) {
          const image=await window.PointformPhoto.fromConfig(value.secondPhoto);
          if(disposed || id!==revision) return;
          partner=sculpture(image,192936); secondPhoto=value.secondPhoto;
          secondName=String(value.secondName || 'Saved photograph').slice(0,120);
        } else { partner=null; secondPhoto=''; secondName=''; }
        secondLabel.textContent='Second photograph'+(secondName?' · '+secondName:'');
      }
      if(audio) await audio.restoreClip(value.soundtrack || null);
      refresh();
    }
    function dispose() {
      if(disposed) return;
      disposed=true; stopWish(); audio?.dispose();
      wishButton?.remove();
      primary=partner=background=null; secondPhoto='';
    }
    signal.addEventListener('abort',dispose,{once:true});
    return {render,duration,seek,setSource,serialize,restore,dispose,
      setPlaying(value) { playing=!!value; audio?.setPlaying(playing); },
      audioStream:()=>audio?.stream() || null};
  }
  window.PointformCinema = { create };
})();
