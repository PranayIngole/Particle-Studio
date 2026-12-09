(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const themes = {
    Aurora: ['#060f1e', '#173f67', '#45dec8', '#ccf7e8'],
    Ember: ['#140817', '#5b2448', '#ff9381', '#ffeac2'],
    Ultraviolet: ['#0c091c', '#352452', '#cc97fc', '#ffdefe']
  };
  function create(mode, host) {
    const { controls, canvas, signal } = host;
    const ctx = canvas.getContext('2d');
    const audio = window.PointformSound.create({ signal, getTime:host.getTime });
    const node = (tag, text) => { const el = document.createElement(tag); if (text) el.textContent = text; return el; };
    const theme = node('select'), themeLabel = node('label', 'Spectrum');
    for (const name of Object.keys(themes)) theme.append(node('option', name));
    themeLabel.append(theme);
    const gain = node('input'), gainLabel = node('label', 'Audio sensitivity');
    gain.type = 'range'; gain.min = '0.5'; gain.max = '2'; gain.step = '0.1'; gain.value = '1';
    gainLabel.append(gain);
    const tap = node('button', 'Pulse particles'), record = node('button', 'Record voice message'), voiceStatus = node('p');
    tap.type = record.type = 'button'; voiceStatus.setAttribute('role', 'status');
    controls.append(themeLabel, gainLabel, tap);
    window.PointformSound.controls(controls, audio, { microphone: true, micContainer: host.mediaControls });
    controls.append(record, voiceStatus);
    record.hidden = typeof MediaRecorder === 'undefined';
    audio.subscribe(state => {
      record.textContent = state.recordingVoice ? 'Finish voice message' : 'Record voice message';
      record.disabled = state.mic === 'requesting';
      voiceStatus.textContent = state.recordingVoice ? 'Recording your voice for up to 30 seconds. Finishing sets it as the soundtrack.' : '';
    });
    record.onclick = () => {
      if (audio.getState().recordingVoice) audio.finishVoice(true);
      else audio.startVoice();
    };
    let lastBurst = -Infinity, disposed = false, data = null, background, bgWidth = 0, bgHeight = 0, bgTheme;
    let colors = themes.Aurora;
    function burst() { lastBurst = host.getTime(); host.setPlaying(true); host.invalidate(); }
    tap.onclick = burst;
    canvas.addEventListener('pointerdown', burst, { signal });
    theme.onchange = () => { colors = themes[theme.value]; host.invalidate(); };
    gain.oninput = host.invalidate;
    function setSource(image) {
      data = image ? window.ParticleRenderer.sampleImage(image, 6200) : null;
      host.invalidate();
    }
    setSource(host.source);
    const stars = Array.from({ length: 168 }, (_, i) => {
      const rand = k => { const n = Math.sin((i + 3) * k) * 43758.545; return n - Math.floor(n); };
      return { x: rand(127.1), y: rand(311.7), r: .35 + rand(74.7), phase: rand(51.3) * TAU };
    });
    function render(time) {
      if (disposed) return;
      const w = canvas.width, h = canvas.height, min = Math.min(w,h);
      if (!min) return;
      const now = performance.now(), frame = audio.sample(now);
      if (frame.clap) lastBurst = time;
      const age = time - lastBurst, pulse = age >= 0 ? Math.exp(-age * 2.4) : 0;
      const strength = Number(gain.value);
      const volume = Math.min(1, frame.level * strength), bass = Math.min(1, frame.bass * strength);
      const reduce = host.reducedMotion ? .25 : 1;
      const tm = reduce * time, cx = w * .5, cy = h * .5, radius = min * (.235 + .035 * bass);
      const quality = host.quality();
      if (w !== bgWidth || h !== bgHeight || bgTheme !== colors) {
        bgWidth = w; bgHeight = h; bgTheme = colors;
        background = ctx.createRadialGradient(cx,cy,0,cx,cy,Math.max(w,h)*.64);
        background.addColorStop(0, colors[1]); background.addColorStop(.49, colors[0]); background.addColorStop(1,'#03050e');
      }
      ctx.save();
      ctx.fillStyle = background; ctx.fillRect(0,0,w,h);
      ctx.fillStyle = colors[3];
      for (let i = 0; i < stars.length * quality; i++) {
        const star = stars[i]; ctx.globalAlpha = .26 + .28 * (1 + Math.sin(star.phase + tm * .48));
        ctx.fillRect(star.x*w,star.y*h,star.r*min/600+1,star.r*min/600+1);
      }
      ctx.globalAlpha = 1;
      // Nested wavefronts share geometry; each frequency band modulates a distinct harmonic.
      const segments = Math.round(70 + quality * 95);
      for (let ring = 0; ring < 7; ring++) {
        ctx.beginPath();
        const rotate = -.27 + ring * .052;
        const cr = Math.cos(rotate), sr = Math.sin(rotate);
        for (let j = 0; j <= segments; j++) {
          const a = j * TAU / segments;
          const wave = Math.sin(a*3+tm+ring*.32) * (.025+frame.mid*.12) +
            Math.sin(a*7-tm*1.4+ring*.35) * (.015+frame.treble*.13);
          const r = radius * (1.04 + ring*.115 + wave + reduce*pulse*.25);
          const x = Math.cos(a)*r*1.22, y = Math.sin(a)*r*(.82+ring*.013);
          const px = cx+x*cr-y*sr, py = cy+x*sr+y*cr;
          if (!j) ctx.moveTo(px,py); else ctx.lineTo(px,py);
        }
        ctx.closePath(); ctx.strokeStyle = ring % 3 === 0 ? colors[3] : colors[2];
        ctx.lineWidth = Math.max(1, min/600*(ring===0?1.8:1)); ctx.globalAlpha = .12 + .08*(ring%3) + volume*.28;
        ctx.stroke();
      }
      if (data) {
        const width = Math.min(radius*1.72, radius*1.35*data.aspect), height = width/data.aspect;
        const step = quality < .65 ? 2 : 1, size = Math.max(1, width/data.cols*.83*Math.sqrt(step));
        ctx.fillStyle = colors[3];
        const shade = window.PointformBrightness.get();
        for (let i=0; i<data.count; i+=step) {
          const grain = data.grain[i];
          const drift = reduce*(pulse*(.08+grain*.27)+volume*.018);
          const x = cx+data.x[i]*width+data.sx[i]*min*drift;
          const y = cy+data.y[i]*height+data.sy[i]*min*drift;
          ctx.globalAlpha = shade*Math.min(1,.13+data.tone[i]*.79+volume*.18);
          ctx.fillRect(x,y,size,size);
        }
      }
      const dust = Math.floor(250 * quality);
      for (let i = 0; i < dust; i++) {
        const p = i/250, a = i*2.399963+tm*(.07+p*.14);
        const r = radius*(1.1+p*.9+pulse*reduce*(.7+p));
        const x = Math.cos(a)*r*1.1, y = Math.sin(a)*r*(.73+.12*p);
        ctx.fillStyle = i%5 ? colors[2] : colors[3]; ctx.globalAlpha = .28+.54*(1-p)+volume*.17;
        const s = Math.max(1,min*.002*(1.1+volume+p*.6));
        ctx.fillRect(cx+x+.17*y,cy+y-.2*x,s,s);
      }
      ctx.restore();
    }
    return { render, setSource, duration: () => 0, setPlaying: audio.setPlaying, seek: audio.seek,
      audioStream: audio.stream, async serialize() { return { theme: theme.value, sensitivity: Number(gain.value), clip: await audio.exportClip() }; },
      async restore(settings = {}) {
        if (settings.theme !== undefined && !Object.hasOwn(themes,settings.theme)) throw new Error('Invalid music spectrum.');
        if (settings.sensitivity !== undefined && (!Number.isFinite(settings.sensitivity) || settings.sensitivity < .5 || settings.sensitivity > 2)) throw new Error('Invalid audio sensitivity.');
        await audio.restoreClip(settings.clip);
        theme.value = settings.theme || 'Aurora'; gain.value = String(settings.sensitivity ?? 1); theme.onchange();
      },
      dispose() { disposed = true; audio.dispose(); data = null; }
    };
  }
  window.PointformMusic = { create };
})();
