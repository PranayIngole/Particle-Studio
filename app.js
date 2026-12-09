(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const preview = $('preview-panel');
  const input = $('image-input');
  const drop = $('drop-zone');
  const play = $('play');
  const timeline = $('timeline');
  const shots = [...document.querySelectorAll('.shot')];
  const phaseStarts = [0, 0.32, 0.60];
  const duration = 10000;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const palettes = { violet: 'Violet', ice: 'Ice', amber: 'Amber', white: 'White', original: 'Original' };
  let renderer;
  let progress = 1;
  let speed = 1;
  let playing = false;
  let ready = false;
  let frame = 0;
  let previousTime = 0;
  let generation = 0;
  let selection;
  let displayedSelection;
  let shownImage;
  let active = true;
  let processing;
  const personOnly = $('person-only');
  let phase = -1;
  let sourceName = 'Plaster study';
  let presenting = false;
  let returnFocus;
  let pointer = null;

  function status(message) {
    $('source-status').textContent = message;
  }

  function setCutoutFeedback(message) {
    const feedback = $('cutout-feedback');
    feedback.hidden = !message;
    feedback.textContent = message;
    for (const control of [play, timeline, $('replay'), $('save-frame'), ...shots]) control.disabled = !!message;
    if (message) {
      ready = false;
      setPlaying(false);
      stage.getContext('2d').clearRect(0, 0, stage.width, stage.height);
      for (const shot of shots) {
        const thumb = shot.querySelector('canvas');
        thumb.getContext('2d').clearRect(0, 0, thumb.width, thumb.height);
      }
    }
  }

  function draw() {
    if (!ready || !active) return;
    if (renderer.render(progress, presenting ? 'fit' : 'studio', pointer)) scheduleFrame();
    timeline.value = Math.round(progress * 1000);
    timeline.style.setProperty('--progress', (progress * 100) + '%');
    const seconds = Math.floor(progress * 10);
    $('elapsed').textContent = '0:' + String(seconds).padStart(2, '0');
    timeline.setAttribute('aria-valuetext', seconds + ' of 10 seconds');
    const nextPhase = progress < phaseStarts[1] ? 0 : progress < phaseStarts[2] ? 1 : 2;
    if (phase !== nextPhase) {
      shots.forEach((shot, index) => shot.setAttribute('aria-current', String(index === nextPhase)));
      phase = nextPhase;
    }
  }

  function setPlaying(value) {
    playing = active && ready && value;
    const label = playing ? 'Pause animation' : 'Play animation';
    play.title = label;
    play.setAttribute('aria-label', label);
    play.querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
    if (playing) {
      previousTime = performance.now();
      scheduleFrame();
    }
  }

  function scheduleFrame() {
    if (!frame && active && ready && !document.hidden) frame = requestAnimationFrame(tick);
  }

  function tick(time) {
    frame = 0;
    if (playing) {
      progress = Math.min(1, progress + Math.max(0, time - previousTime) * speed / duration);
      previousTime = time;
    }
    draw();
    if (playing && progress >= 1) setPlaying(false);
    if (playing) scheduleFrame();
  }

  function trackPointer(event) {
    if (!event.isPrimary || (event.pointerType === 'touch' && !event.buttons)) return;
    pointer = { x: event.clientX, y: event.clientY };
    scheduleFrame();
  }
  function releasePointer() {
    if (!pointer) return;
    pointer = null;
    scheduleFrame();
  }
  stage.addEventListener('pointermove', trackPointer);
  stage.addEventListener('pointerdown', trackPointer);
  stage.addEventListener('pointerleave', event => { if (event.isPrimary) releasePointer(); });
  stage.addEventListener('pointercancel', event => { if (event.isPrimary) releasePointer(); });
  stage.addEventListener('pointerup', event => {
    if (event.isPrimary && event.pointerType !== 'mouse') releasePointer();
  });
  window.addEventListener('blur', releasePointer);

  function playFrom(position) {
    if (!ready) return;
    progress = position;
    draw();
    setPlaying(true);
  }

  // Thumbnails come from the same particles and palette as the main preview.
  function updateShots() {
    if (!ready || !active) return;
    renderer.clearOffsets();
    const positions = [0.15, 0.45, 1];
    shots.forEach((shot, index) => {
      renderer.render(positions[index]);
      const thumb = shot.querySelector('canvas');
      const context = thumb.getContext('2d');
      const scale = thumb.height / stage.height;
      const width = stage.width * scale;
      context.clearRect(0, 0, thumb.width, thumb.height);
      context.drawImage(stage, (thumb.width - width) / 2, 0, width, thumb.height);
    });
    draw();
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('This image could not be opened. Try a JPG, PNG or WebP.'));
      image.src = url;
    });
  }

  function makeThumbnail(image) {
    const thumb = document.createElement('canvas');
    thumb.width = thumb.height = 84;
    const crop = Math.min(image.naturalWidth, image.naturalHeight);
    thumb.getContext('2d').drawImage(image, (image.naturalWidth - crop) / 2,
      (image.naturalHeight - crop) / 2, crop, crop, 0, 0, 84, 84);
    return thumb.toDataURL('image/png');
  }

  async function decodeBlob(blob) {
    const url = URL.createObjectURL(blob);
    try { return await loadImage(url); } finally { URL.revokeObjectURL(url); }
  }

  function selectImage(file) {
    if (file && ((file.type && !file.type.startsWith('image/')) ||
        file.type === 'image/svg+xml' || /\.svgz?$/i.test(file.name))) {
      status('Choose a photo or raster image, such as a JPG, PNG or WebP.');
      return;
    }
    selection = { file, original: file ? window.PointformPhoto.file(file) : loadImage(window.PARTICLE_SAMPLE), cutout: null };
    return renderSelection(true);
  }

  async function renderSelection(openPresentation) {
    const request = ++generation;
    processing?.abort();
    const controller = processing = new AbortController();
    const choice = selection;
    const isSample = !choice.file;
    const isolate = !isSample && personOnly.checked;
    let original;
    try {
      $('source-check').hidden = true;
      $('source-status').classList.toggle('detecting', isolate && !choice.cutout);
      status(isolate && !choice.cutout ? 'Detecting person on this device…' : 'Reading image…');
      original = await choice.original;
      if (request !== generation) return;
      if (isolate && !choice.cutout) {
        setCutoutFeedback('Removing the photo background…');
        const png = await window.PointformPerson.cutoutPNG(original, controller.signal);
        if (request !== generation) return;
        choice.cutout = await decodeBlob(png);
        if (request !== generation) return;
      }
      const image = isolate ? choice.cutout : original;
      const thumbnail = makeThumbnail(image);
      const count = renderer.setImage(image);
      displayedSelection = choice;
      shownImage = image;
      sourceName = isSample ? 'Plaster study' : choice.file.name;
      $('source-thumb').src = thumbnail;
      $('source-name').textContent = sourceName;
      $('source-name').title = sourceName;
      $('source-detail').textContent = isSample ? 'Sample image' : (isolate ? 'Person only · ' : '') + image.naturalWidth + ' × ' + image.naturalHeight + ' px';
      $('sample-badge').hidden = !isSample;
      $('particle-count').textContent = count.toLocaleString() + ' particles';
      stage.setAttribute('aria-label', 'Particle animation of ' + sourceName);
      setCutoutFeedback('');
      ready = true;
      progress = isSample || reduceMotion.matches ? 1 : 0;
      updateShots();
      if (!isSample && openPresentation && active) enterPresentation(input);
      setPlaying(!isSample && !reduceMotion.matches);
      status('');
    } catch (error) {
      if (request === generation) {
        if (!original) selection = displayedSelection;
        const message = error.message || 'The browser could not process that image. Try a smaller JPG or PNG.';
        if (isolate && original) setCutoutFeedback(message);
        status(message);
      }
    } finally {
      if (request === generation) {
        $('source-check').hidden = !ready;
        $('source-status').classList.remove('detecting');
        processing = null;
      }
    }
  }

  personOnly.addEventListener('change', () => {
    syncBackgroundButton();
    if (selection?.file) renderSelection(false);
    else status(personOnly.checked ? 'Choose a photo to isolate the person.' : '');
  });
  $('change-background').addEventListener('click', () => {
    personOnly.checked = !personOnly.checked;
    personOnly.dispatchEvent(new Event('change'));
  });
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = '';
    if (file) selectImage(file);
  });
  let dragDepth = 0;
  drop.addEventListener('dragenter', (event) => {
    event.preventDefault();
    dragDepth++;
    drop.classList.add('dragging');
  });
  drop.addEventListener('dragover', (event) => event.preventDefault());
  drop.addEventListener('dragleave', () => {
    if (--dragDepth <= 0) {
      dragDepth = 0;
      drop.classList.remove('dragging');
    }
  });
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    dragDepth = 0;
    drop.classList.remove('dragging');
    const file = event.dataTransfer.files[0];
    if (file) selectImage(file);
  });
  // Keep an accidental file drop outside the picker from replacing the page.
  for (const type of ['dragover', 'drop']) {
    window.addEventListener(type, (event) => {
      if (Array.from(event.dataTransfer?.types || []).includes('Files')) event.preventDefault();
    });
  }

  play.addEventListener('click', () => {
    if (playing) setPlaying(false);
    else playFrom(progress >= 1 ? 0 : progress);
  });
  $('replay').addEventListener('click', () => playFrom(0));
  timeline.addEventListener('input', () => {
    setPlaying(false);
    progress = Number(timeline.value) / 1000;
    draw();
  });
  shots.forEach((shot, index) => shot.addEventListener('click', () => playFrom(phaseStarts[index])));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      releasePointer();
      if (playing) setPlaying(false);
    } else scheduleFrame();
  });
  function selectOption(group, current) {
    group.querySelectorAll('button').forEach((button) =>
      button.setAttribute('aria-pressed', String(button === current)));
  }
  $('palette').addEventListener('click', (event) => {
    const button = event.target.closest('[data-palette]');
    if (!button || !renderer) return;
    renderer.setPalette(button.dataset.palette);
    $('palette-name').textContent = palettes[button.dataset.palette];
    selectOption($('palette'), button);
    updateShots();
  });
  const clarity = $('clarity');
  clarity.addEventListener('input', () => {
    $('clarity-value').textContent = clarity.value + '%';
    clarity.setAttribute('aria-valuetext', clarity.value + ' percent');
    renderer?.setClarity(clarity.valueAsNumber / 100);
    scheduleFrame();
  });
  clarity.addEventListener('change', updateShots);
  // Brightness is shared with every experience; the renderer picks it up on its next frame.
  const brightness = $('brightness');
  function showBrightness() {
    const percent = Math.round(window.PointformBrightness.get() * 100);
    brightness.value = percent;
    $('brightness-value').textContent = percent + '%';
    brightness.setAttribute('aria-valuetext', percent + ' percent');
  }
  showBrightness();
  brightness.addEventListener('input', () => window.PointformBrightness.set(brightness.valueAsNumber / 100));
  brightness.addEventListener('change', updateShots);
  document.addEventListener('pointform:brightness', () => { showBrightness(); scheduleFrame(); });
  $('speed').addEventListener('click', (event) => {
    const button = event.target.closest('[data-speed]');
    if (!button) return;
    speed = Number(button.dataset.speed);
    selectOption($('speed'), button);
  });

  $('save-frame').addEventListener('click', () => {
    if (!ready) return;
    const output = document.createElement('canvas');
    output.width = stage.width;
    output.height = stage.height;
    const context = output.getContext('2d');
    context.fillStyle = '#0a0910';
    context.fillRect(0, 0, output.width, output.height);
    context.drawImage(stage, 0, 0);
    const link = document.createElement('a');
    const stem = sourceName.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 70) || 'image';
    link.download = stem + '-particle-' + (progress * 10).toFixed(1) + 's.png';
    link.href = output.toDataURL('image/png');
    document.body.append(link);
    link.click();
    link.remove();
  });

  const expandButton = $('fullscreen');
  // Three staggered bursts reuse their sparks throughout the presentation.
  for (let burst = 0; burst < 3; burst++) {
    const shell = document.createElement('div');
    shell.className = 'burst';
    for (let ray = 0; ray < 16; ray++) {
      const spark = document.createElement('i');
      spark.style.setProperty('--angle', (ray * 22.5 + burst * 13) + 'deg');
      spark.style.setProperty('--reach', (7 + ((ray * 7 + burst) % 5) * 1.4) + 'vmin');
      shell.append(spark);
    }
    $('fireworks').append(shell);
  }
  function syncBackgroundButton() {
    $('change-background').hidden = !presenting || !selection?.file;
    $('change-background').textContent = personOnly.checked ? 'Show original' : 'Remove background';
  }
  function setPresentation(value) {
    releasePointer();
    if (presenting && !value) preview.dispatchEvent(new Event('presentationexit'));
    presenting = value;
    syncBackgroundButton();
    preview.classList.toggle('expanded', value);
    document.body.classList.toggle('preview-open', value);
    document.querySelectorAll('.masthead, .page-heading, .source, .settings, .sequence, .experience-nav, #universe-exports').forEach(el => { el.inert = value; });
    expandButton.querySelector('span').textContent = value ? 'Exit' : 'Full screen';
    expandButton.querySelector('use').setAttribute('href', value ? '#i-close' : '#i-expand');
    expandButton.setAttribute('aria-label', value ? 'Exit full screen' : 'Full screen');
    $('native-fullscreen').hidden = !value || !!document.fullscreenElement || !document.fullscreenEnabled;
    requestAnimationFrame(draw);
  }
  async function useBrowserFullscreen() {
    if (!preview.requestFullscreen || !document.fullscreenEnabled || document.fullscreenElement) return;
    try { await preview.requestFullscreen(); } catch { /* The viewport presentation is already active. */ }
  }
  function enterPresentation(trigger) {
    returnFocus = trigger;
    setPresentation(true);
    expandButton.focus({ preventScroll: true });
    if (!navigator.userActivation || navigator.userActivation.isActive) useBrowserFullscreen();
  }
  function leavePresentation() {
    setPresentation(false);
    returnFocus?.focus({ preventScroll: true });
  }
  expandButton.addEventListener('click', () => {
    if (document.fullscreenElement === preview) document.exitFullscreen();
    else if (presenting) leavePresentation();
    else enterPresentation(expandButton);
  });
  $('native-fullscreen').addEventListener('click', useBrowserFullscreen);
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === preview) setPresentation(true);
    else if (presenting) leavePresentation();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && presenting && !document.fullscreenElement) leavePresentation();
  });
  const guide = $('guide');
  $('guide-open').addEventListener('click', () => guide.showModal());
  $('guide-close').addEventListener('click', () => guide.close());
  guide.addEventListener('click', (event) => {
    if (event.target !== guide) return;
    const box = guide.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) guide.close();
  });
  if ('ResizeObserver' in window) new ResizeObserver(draw).observe(stage);
  else window.addEventListener('resize', draw);

  window.PointformClassic = {
    get image() { return ready ? shownImage : null; },
    get custom() { return !!displayedSelection?.file && ready; },
    get name() { return sourceName; },
    get original() { return displayedSelection?.original; },
    setActive(value) {
      active = value;
      if (value) updateShots();
      else { setPlaying(false); releasePointer(); cancelAnimationFrame(frame); frame = 0; }
    },
    play() { playFrom(progress >= 1 ? 0 : progress); },
    settings() {
      return { palette: renderer.palette, clarity: Number(clarity.value), speed,
        personOnly: personOnly.checked, position: progress };
    },
    async restore(image, settings, name) {
      personOnly.checked = settings.personOnly !== false;
      selection = { file: image ? { name: name || 'Replay photo' } : null,
        original: image ? Promise.resolve(image) : loadImage(window.PARTICLE_SAMPLE), cutout: null };
      await renderSelection(false);
      if (!ready) throw new Error('The replay photo could not be prepared.');
      if (!active) return;
      setPlaying(false);
      const palette = Object.hasOwn(palettes, settings.palette) ? settings.palette : 'violet';
      $('palette').querySelector('[data-palette="' + palette + '"]').click();
      $('speed').querySelector('[data-speed="' + ([0.5,1,2].includes(settings.speed) ? settings.speed : 1) + '"]').click();
      clarity.value = Number.isFinite(settings.clarity) ? Math.max(0, Math.min(100, settings.clarity)) : 100;
      clarity.dispatchEvent(new Event('input'));
      progress = Number.isFinite(settings.position) ? Math.max(0, Math.min(1, settings.position)) : 1;
      updateShots();
    }
  };

  try {
    renderer = new window.ParticleRenderer(stage);
    selectImage(null);
  } catch (error) {
    status(error.message || 'This browser could not start the canvas.');
  }
})();
