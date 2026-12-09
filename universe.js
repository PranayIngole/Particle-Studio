(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const selector = $('experience-mode');
  const player = $('universe-player');
  const canvas = $('universe-stage');
  const controls = $('universe-controls');
  const timeline = $('universe-seek');
  const qualitySelect = $('universe-quality');
  const classic = window.PointformClassic;
  const intro = document.querySelector('.page-heading p');
  const descriptions = {
    classic:intro.textContent, gesture:'Move the portrait with your hands, pointer or keyboard.',
    memories:'Set a photograph and a personal message among the stars.',
    birthday:'Choose a portrait, light the candles and make a wish.',
    music:'Play a local track or use your voice to move the particles.',
    souls:'Bring two portraits together in one constellation.',
    drawing:'Use your index finger, pointer or keyboard to draw in light.'
  };
  const classicPanels = [document.querySelector('.studio'), document.querySelector('.sequence'), $('save-frame')];
  const cameraControls = document.querySelector('.hand-controls');
  const cameraPreview = $('hand-preview');
  const originalControls = cameraControls.parentNode;
  const originalPreview = cameraPreview.parentNode;
  const names = new Map(Array.from(selector.options, opt => [opt.value,opt.text]));
  const modes = {
    gesture: () => window.PointformGestures, drawing: () => window.PointformGestures,
    memories: () => window.PointformCinema, birthday: () => window.PointformCinema,
    souls: () => window.PointformCinema, music: () => window.PointformMusic
  };
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let sample;
  function sampleImage() {
    if (!sample) sample = !classic.custom && classic.image
      ? Promise.resolve(classic.image) : window.PointformPhoto.decode(window.PARTICLE_SAMPLE);
    return sample;
  }
  let mode = 'classic', session, customPhoto, lastClassic, sourceRevision = 0, importRevision = 0;
  let exportsUI;
  function status(text) { $('universe-status').textContent = text || ''; }
  function moveCamera(id) {
    if (id === 'gesture' || id === 'drawing') {
      $('universe-camera').append(cameraControls);
      $('universe-view').append(cameraPreview);
    } else {
      originalControls.append(cameraControls);
      originalPreview.append(cameraPreview);
    }
  }
  function immersive(value) {
    player.classList.toggle('immersive', value);
    $('universe-fullscreen').textContent = value ? 'Exit full screen' : 'Full screen';
    for (const other of [document.querySelector('.masthead'), document.querySelector('.page-heading'),
      document.querySelector('.experience-nav'), document.querySelector('.universe-inspector'), $('universe-exports')]) other.inert = value;
    if (!value) window.PointformHands?.stop();
    if (session) { session.resize = true; invalidate(session); }
  }
  $('universe-fullscreen').addEventListener('click', async () => {
    if (player.classList.contains('immersive')) {
      if (document.fullscreenElement === player) await document.exitFullscreen().catch(() => {});
      immersive(false);
    } else {
      immersive(true);
      try { await player.requestFullscreen?.(); } catch { /* CSS presentation stays available. */ }
    }
    $('universe-fullscreen').focus();
  });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && player.classList.contains('immersive')) immersive(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && player.classList.contains('immersive') && !document.fullscreenElement) immersive(false);
  });
  function quality(s) {
    if (qualitySelect.value === 'low') return .4;
    if (qualitySelect.value === 'high') return 1;
    return s.level;
  }
  function resize(s) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const scale = Math.min(devicePixelRatio || 1, 2, Math.sqrt(1800000 * quality(s) / (rect.width * rect.height)));
    const w = Math.max(1, Math.round(rect.width * scale)), h = Math.max(1, Math.round(rect.height * scale));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    s.resize = false;
  }
  function adapt(s, frameMs, cpuMs) {
    if (qualitySelect.value !== 'auto' || !s.playing || !frameMs) return;
    s.cost += Math.max(cpuMs, Math.min(80, frameMs));
    if (++s.samples < 45) return;
    const mean = s.cost / s.samples;
    s.cost = s.samples = 0;
    const next = mean > 24 ? Math.max(.35, s.level - .15) : mean < 18 ? Math.min(1, s.level + .05) : s.level;
    if (next !== s.level) { s.level = next; s.resize = true; }
  }
  function invalidate(s) {
    if (session !== s || s.frame || document.hidden) return;
    s.frame = requestAnimationFrame(now => tick(s,now));
  }
  function duration(s) {
    const value = s.scene?.duration?.();
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
  function clock(sec) { return Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2,'0'); }
  function play(s, enabled) {
    if (session !== s) return;
    s.playing = enabled && !document.hidden;
    s.last = null;
    $('universe-play').textContent = s.playing ? 'Pause' : 'Play';
    s.scene?.setPlaying?.(s.playing);
    invalidate(s);
  }
  function seek(s, sec) {
    if (session !== s || !Number.isFinite(sec)) return;
    s.time = Math.max(0, Math.min(sec, duration(s) || 86400));
    s.scene?.seek?.(s.time);
    s.last = null;
    invalidate(s);
  }
  function tick(s, now) {
    s.frame = 0;
    if (session !== s || document.hidden || !s.scene) return;
    const start = performance.now();
    const elapsed = s.last == null || !s.playing ? 0 : Math.max(0, now - s.last);
    const dt = Math.min(elapsed / 1000,.2);
    s.last = now;
    if (s.resize) resize(s);
    const end = duration(s);
    if (s.playing) s.time = Math.min(s.time + Math.min(elapsed / 1000,.5), end || Infinity);
    try { s.scene.render(s.time,dt); }
    catch (error) {
      s.playing = false;
      s.scene.setPlaying?.(false);
      $('universe-play').textContent = 'Play';
      status(error.message || 'This experience could not draw the frame.');
      return;
    }
    timeline.hidden = !end;
    if (end) {
      timeline.value = Math.round(1000 * s.time / end);
      timeline.setAttribute('aria-valuetext', clock(s.time) + ' of ' + clock(end));
    }
    const label = clock(s.time);
    if ($('universe-clock').value !== label) $('universe-clock').value = label;
    if (s.playing && end && s.time >= end) play(s,false);
    adapt(s, elapsed, performance.now() - start);
    if (s.playing) invalidate(s);
  }
  function stopScene() {
    const previous = session;
    session = null;
    window.PointformHands?.stop();
    exportsUI?.modeChanged();
    if (previous) {
      cancelAnimationFrame(previous.frame);
      previous.controller.abort();
      previous.scene?.dispose();
    }
    if (player.classList.contains('immersive')) {
      if (document.fullscreenElement === player) document.exitFullscreen().catch(() => {});
      immersive(false);
    }
    controls.replaceChildren();
    $('universe-audio').replaceChildren();
  }
  async function select(id) {
    if (!names.has(id)) throw new Error('Unknown experience.');
    sourceRevision++;
    stopScene();
    if (mode === 'classic' && lastClassic !== classic.image) {
      lastClassic = classic.image;
      customPhoto = classic.custom ? { image: classic.image, name: classic.name } : null;
    }
    mode = selector.value = id;
    document.body.dataset.experience = id;
    intro.textContent = descriptions[id];
    const isClassic = id === 'classic';
    $('universe').hidden = isClassic;
    classicPanels.forEach(el => { el.hidden = !isClassic; });
    classic.setActive(isClassic);
    moveCamera(id);
    status('');
    if (isClassic) return;
    $('universe-title').textContent = names.get(id);
    canvas.setAttribute('aria-label', names.get(id) + ' animation');
    $('universe-photo-label').hidden = id === 'drawing';
    $('universe-photo-name').textContent = customPhoto?.name || 'Studio sample';
    $('universe-play').textContent = 'Play';
    const s = session = { controller: new AbortController(), frame:0, time:0, last:null,
      level:matchMedia('(max-width:700px)').matches ? .7 : 1, resize:true, cost:0, samples:0, playing:false };
    const image = customPhoto?.image || await sampleImage();
    if (session !== s) return;
    resize(s);
    canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
    const host = {
      canvas, controls, mediaControls:$('universe-audio'), source:image, signal:s.controller.signal,
      get reducedMotion() { return motion.matches; },
      quality: () => quality(s), status: text => { if (session === s) status(text); },
      invalidate: () => invalidate(s), setPlaying: enabled => play(s,enabled), seek: t => seek(s,t), getTime: () => s.time
    };
    s.host = host;
    s.scene = modes[id]().create(id,host);
    play(s,!motion.matches);
  }
  selector.addEventListener('change', () => {
    importRevision++;
    select(selector.value).catch(error => status(error.message));
  });
  $('universe-play').addEventListener('click', () => {
    if (!session?.scene) return;
    if (!session.playing && duration(session) && session.time >= duration(session)) seek(session,0);
    play(session,!session.playing);
  });
  $('universe-replay').addEventListener('click', () => {
    if (session?.scene) { seek(session,0); play(session,true); }
  });
  timeline.addEventListener('input', () => {
    if (session?.scene) { play(session,false); seek(session, Number(timeline.value) / 1000 * duration(session)); }
  });
  $('universe-photo').addEventListener('change', async e => {
    const file = e.target.files[0], s = session, revision = ++sourceRevision;
    e.target.value = '';
    if (!file || !s?.scene) return;
    try {
      const image = await window.PointformPhoto.file(file);
      if (revision !== sourceRevision || session !== s) return;
      s.scene.setSource?.(image);
      s.host.source = image;
      customPhoto = { image, name:file.name };
      $('universe-photo-name').textContent = file.name;
      seek(s,0);
      status('');
    } catch (error) { if (session === s && revision === sourceRevision) status(error.message); }
  });
  function refreshSize() {
    if (session) { session.resize = true; invalidate(session); }
  }
  qualitySelect.addEventListener('change', refreshSize);
  const brightnessInput = $('universe-brightness');
  function showBrightness() {
    const percent = Math.round(window.PointformBrightness.get() * 100);
    brightnessInput.value = percent;
    $('universe-brightness-value').textContent = percent + '%';
    brightnessInput.setAttribute('aria-valuetext', percent + ' percent');
  }
  showBrightness();
  brightnessInput.addEventListener('input', () => window.PointformBrightness.set(brightnessInput.valueAsNumber / 100));
  document.addEventListener('pointform:brightness', () => { showBrightness(); if (session) invalidate(session); });
  if (window.ResizeObserver) new ResizeObserver(refreshSize).observe($('universe-view'));
  else window.addEventListener('resize', refreshSize);
  function suspend() {
    if (session) {
      cancelAnimationFrame(session.frame);
      session.frame = 0;
      play(session,false);
    }
    exportsUI?.modeChanged();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend();
    else if (session) invalidate(session);
  });
  window.addEventListener('pagehide', () => {
    suspend();
  });
  motion.addEventListener?.('change', () => { if (session && motion.matches) play(session,false); });

  const api = {
    mode: () => mode, canvas: () => mode === 'classic' ? $('stage') : canvas,
    checkReady() {
      if (mode === 'classic' ? !classic.image : !session?.scene) throw new Error('Wait for the artwork to finish loading before exporting.');
    },
    audioStream: () => session?.scene?.audioStream?.() || null,
    play: () => {
      if (!session) { classic.play(); return; }
      if (duration(session) && session.time >= duration(session)) seek(session,0);
      play(session,true);
    },
    async getConfig() {
      const s = session, currentMode = mode;
      const image = currentMode === 'drawing' ? null : s ? customPhoto?.image : classic.custom ? await classic.original : null;
      const imageName = String((s ? customPhoto?.name : classic.name) || '').slice(0,160);
      const settings = s ? await s.scene.serialize() : classic.settings();
      if (s !== session || currentMode !== mode) throw new Error('Experience changed during export. Try again.');
      return { version:1, mode, settings, quality:qualitySelect.value, brightness:window.PointformBrightness.get(),
        source:image ? window.PointformPhoto.encode(image) : null,
        sourceName: image ? imageName : '', time:Math.min(s?.time || 0,86400) };
    },
    async loadConfig(config) {
      const revision = ++importRevision;
      if (!config || config.version !== 1 || !names.has(config.mode) || !config.settings ||
          typeof config.settings !== 'object' || Array.isArray(config.settings)) throw new Error('Unsupported Particle Studio replay.');
      const image = config.source === null ? null : await window.PointformPhoto.fromConfig(config.source);
      if (revision !== importRevision) return;
      const name = typeof config.sourceName === 'string' ? config.sourceName.slice(0,160) : 'Replay photo';
      const target = config.mode;
      if (target !== 'classic' && mode === 'classic') lastClassic = classic.image;
      if (target !== 'drawing') customPhoto = image ? { image,name } : null;
      qualitySelect.value = ['auto','low','high'].includes(config.quality) ? config.quality : 'auto';
      if (window.PointformBrightness.valid(config.brightness)) window.PointformBrightness.set(config.brightness);
      await select(target);
      if (revision !== importRevision) return;
      if (target === 'classic') { await classic.restore(image,config.settings,name); return; }
      const s = session;
      play(s,false);
      await s.scene.restore(config.settings);
      if (session !== s || revision !== importRevision) return;
      seek(s, Number.isFinite(config.time) ? config.time : 0);
      play(s,false);
      status('Replay loaded. Press Play to continue.');
    }
  };
  exportsUI = window.PointformExport.mount($('export-controls'),api);
})();
