/* Export only the artwork canvas and the selected soundtrack. Device previews are separate. */
(() => {
  'use strict';
  const MIB = 1024 * 1024;
  const MAX_FILE = 64 * MIB;
  const modes = new Set(['classic', 'gesture', 'memories', 'birthday', 'souls', 'music', 'drawing']);
  const formatChoices = [
    { label: 'WebM', types: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'] },
    { label: 'MP4', types: ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'] }
  ];
  function recordingFormats(recorder) {
    if (!recorder) return [];
    if (!recorder.isTypeSupported) return [{ label: 'Browser default', mime: '' }];
    return formatChoices.map(({ label, types }) => ({ label, mime: types.find(type => recorder.isTypeSupported(type)) }))
      .filter(format => format.mime);
  }
  function problem(message) { throw new Error(message); }
  function validateReplay(config) {
    if (!config || config.version !== 1 || !modes.has(config.mode) || !config.settings ||
        typeof config.settings !== 'object' || Array.isArray(config.settings)) problem('Choose a version 1 Particle Studio replay.');
    if (config.sourceName != null && (typeof config.sourceName !== 'string' || config.sourceName.length > 160)) problem('Invalid replay photo name.');
    if (config.time != null && (!Number.isFinite(config.time) || config.time < 0 || config.time > 86400)) problem('Invalid replay time.');
    if (config.quality != null && !['auto', 'low', 'high'].includes(config.quality)) problem('Invalid replay quality.');
    if (config.brightness != null && !(Number.isFinite(config.brightness) && config.brightness >= 0.4 && config.brightness <= 1)) problem('Invalid replay brightness.');
    const photo = value => typeof value === 'string' && value.length <= 12 * MIB && value.startsWith('data:image/png;base64,');
    if (config.source !== null && !photo(config.source)) problem('The replay needs an embedded PNG photo.');
    if (config.settings.secondPhoto && (config.mode !== 'souls' || !photo(config.settings.secondPhoto))) problem('Invalid second replay photo.');

    // Walk iteratively and budget before expanding a collection. Legitimate
    // drawing files may contain 12,000 triples; gesture files hold 4,096 events.
    const queue = [[config, 0]];
    let entries = 1;
    while (queue.length) {
      const [value, depth] = queue.pop();
      if (depth > 12) problem('Replay settings are nested too deeply.');
      if (typeof value === 'number' && !Number.isFinite(value)) problem('Invalid replay number.');
      if (!value || typeof value !== 'object') continue;
      const keys = Object.keys(value);
      if (keys.length > 12000 || (entries += keys.length) > 110000) problem('Replay contains too many items.');
      for (const key of keys) {
        if (['__proto__', 'constructor', 'prototype'].includes(key) || key.length > 80) problem('Unsupported replay setting.');
        queue.push([value[key], depth + 1]);
      }
    }
    return config;
  }
  async function readReplay(file) {
    if (!file || !file.size || file.size > MAX_FILE) problem('Choose a replay file up to 64 MiB.');
    const source = await file.text();
    // Reject excessive nesting/collection sizes before JSON.parse allocates
    // objects. Ignore punctuation in strings, including escaped quotation marks.
    let quoted = false, escaped = false, depth = 0, separators = 0;
    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === '{' || c === '[') { if (++depth > 13) problem('Replay settings are nested too deeply.'); }
      else if (c === '}' || c === ']') depth--;
      else if (c === ',' && ++separators > 110000) problem('Replay contains too many items.');
    }
    let config;
    try { config = JSON.parse(source); } catch { problem('This file does not contain valid replay JSON.'); }
    return validateReplay(config);
  }
  function snapshot(canvas, classic) {
    let target = canvas;
    if (classic) {
      target = document.createElement('canvas');
      target.width = canvas.width; target.height = canvas.height;
      const ctx = target.getContext('2d');
      ctx.fillStyle = '#0a0910'; ctx.fillRect(0, 0, target.width, target.height);
      ctx.drawImage(canvas, 0, 0);
    }
    return new Promise((resolve, reject) => target.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG export failed.')), 'image/png'));
  }
  function mount(container, api) {
    let generation = 0, reading = 0, current = null, lastFile = null, disposed = false;
    const urls = new Map();
    const make = (tag, text) => {
      const el = document.createElement(tag);
      if (text) el.textContent = text;
      return el;
    };
    const button = (name, action) => {
      const el = make('button', name); el.type = 'button'; el.onclick = action; return el;
    };
    const status = make('p'); status.setAttribute('role', 'status');
    const note = make('small', 'Replay files include the photos, messages and soundtrack you selected.');
    const formatLabel = make('label', 'Video format ');
    const formats = recordingFormats(window.MediaRecorder);
    const format = make('select'); formatLabel.append(format);
    for (const item of formats) format.add(new Option(item.label, item.mime));
    const canRecord = formats.length > 0 && typeof api.canvas()?.captureStream === 'function';
    const png = button('Download PNG', () => save('png'));
    const replay = button('Save replay file', () => save('replay'));
    const record = button('Record video', startRecording);
    const finish = button('Stop and save video', () => stopRecording(true));
    const share = button('Share last file', shareLast);
    const openLabel = make('label', 'Open replay ');
    const open = make('input'); open.type = 'file'; open.accept = '.json,application/json'; openLabel.append(open);
    open.onchange = importFile;
    record.disabled = !canRecord;
    formatLabel.hidden = !canRecord;
    if (!canRecord) record.title = 'Canvas recording is unavailable in this browser.';
    finish.hidden = true; share.disabled = true;
    container.append(png, formatLabel, record, finish, replay, openLabel, share, note, status);
    const report = text => { status.textContent = text; };
    if (!canRecord) report('Video recording is unavailable here. PNG and local replay exports are available.');

    function revoke(url) {
      clearTimeout(urls.get(url)); urls.delete(url); URL.revokeObjectURL(url);
    }
    function download(file) {
      const url = URL.createObjectURL(file);
      const link = make('a'); link.href = url; link.download = file.name;
      urls.set(url, setTimeout(() => revoke(url), 30000));
      document.body.append(link);
      try { link.click(); } finally { link.remove(); }
    }
    function publish(blob, name) {
      const file = new File([blob], name, { type: blob.type });
      download(file); lastFile = file; share.disabled = false;
      report('Saved ' + file.name + '.');
    }
    async function save(kind) {
      const start = generation, mode = api.mode();
      try {
        api.checkReady?.();
        let blob;
        if (kind === 'png') blob = await snapshot(api.canvas(), mode === 'classic');
        else {
          const config = validateReplay(await api.getConfig());
          blob = new Blob([JSON.stringify(config)], { type: 'application/json' });
          if (blob.size > MAX_FILE) problem('This replay exceeds 64 MiB. Choose smaller media.');
        }
        if (start === generation && !disposed) publish(blob, 'particle-' + mode + (kind === 'png' ? '.png' : '.particle.json'));
      } catch (error) { if (start === generation) report(error.message || 'Export failed.'); }
    }
    async function shareLast() {
      const file = lastFile, start = generation;
      if (!file) return;
      try {
        const data = { files: [file] };
        if (navigator.share && navigator.canShare?.(data)) {
          await navigator.share(data);
          if (start === generation) report('Shared ' + file.name + '.');
        } else {
          download(file); report('Downloaded ' + file.name + ' for sharing.');
        }
      } catch (error) {
        if (start !== generation) return;
        if (error.name === 'AbortError') report('Sharing cancelled.');
        else { download(file); report('File sharing was unavailable. Downloaded ' + file.name + '.'); }
      }
    }
    async function importFile() {
      const file = open.files?.[0], revision = ++reading, start = generation;
      open.value = '';
      if (!file) return;
      try {
        const config = await readReplay(file);
        if (revision !== reading || start !== generation || disposed) return;
        // Reject unusable secondary media before switching the visible scene.
        if (config.settings.secondPhoto) await window.PointformPhoto.fromConfig(config.settings.secondPhoto);
        const clip = config.mode === 'music' ? config.settings.clip : config.settings.soundtrack;
        if (clip) window.PointformSound.unpack(clip);
        if (revision !== reading || start !== generation || disposed) return;
        await api.loadConfig(config);
        if (revision === reading && generation <= start + 1 && api.mode() === config.mode && !disposed) report('Replay opened.');
      } catch (error) {
        if (revision === reading && generation <= start + 1 && !disposed) report(error.message || 'Could not open this replay.');
      }
    }
    function release(session) {
      clearTimeout(session.timer);
      for (const track of session.stream.getTracks()) track.stop();
    }
    function resetRecorder() {
      current = null; record.hidden = false; finish.hidden = true; finish.disabled = false;
      format.disabled = false;
    }
    function stopRecording(keep) {
      const session = current;
      if (!session) return;
      session.keep = keep;
      finish.disabled = true;
      if (session.recorder?.state !== 'inactive') {
        try { session.recorder.stop(); } catch { session.keep = false; }
      }
      release(session);
      if (!keep) { session.chunks.length = 0; resetRecorder(); }
    }
    function startRecording() {
      if (current || !canRecord || disposed) return;
      let stream;
      try {
        api.checkReady?.();
        stream = api.canvas().captureStream(30);
        const sound = api.audioStream?.();
        for (const track of sound?.getAudioTracks() || []) {
          if (track.readyState === 'live') stream.addTrack(track.clone());
        }
        const options = format.value ? { mimeType:format.value } : {};
        options.videoBitsPerSecond = 8000000;
        const recorder = new MediaRecorder(stream, options);
        const session = current = { stream, recorder, chunks:[], size:0, keep:true, mode:api.mode(), timer:0 };
        recorder.ondataavailable = event => {
          if (!session.keep || !event.data.size) return;
          session.size += event.data.size;
          if (session.size > MAX_FILE) {
            stopRecording(false); report('Recording exceeded 64 MiB. Try a shorter clip.'); return;
          }
          session.chunks.push(event.data);
        };
        recorder.onerror = () => {
          if (current !== session) return;
          stopRecording(false); report('The browser could not record this format. Try a different format.');
        };
        recorder.onstop = () => {
          release(session);
          if (current !== session) return;
          resetRecorder();
          if (!session.keep || disposed) return;
          const type = recorder.mimeType || session.chunks[0]?.type || format.value;
          const blob = new Blob(session.chunks, { type });
          session.chunks.length = 0;
          if (!blob.size) { report('The recording was empty. Play the animation and try again.'); return; }
          try { publish(blob, 'particle-' + session.mode + (/mp4/i.test(type) ? '.mp4' : '.webm')); }
          catch (error) { report(error.message || 'Video download failed.'); }
        };
        recorder.start(500);
        record.hidden = true; finish.hidden = false; format.disabled = true;
        session.timer = setTimeout(() => stopRecording(true), 180000);
        api.play();
        report('Recording the artwork. Stop to save up to three minutes.');
      } catch (error) {
        if (current) stopRecording(false);
        else stream?.getTracks().forEach(track => track.stop());
        report(error.message || 'Could not start recording.');
      }
    }
    function modeChanged() {
      generation++;
      const recording = !!current;
      stopRecording(false); lastFile = null; share.disabled = true;
      report(recording ? 'Recording ended when the experience closed.' : '');
    }
    function hide() { if (document.hidden && current) modeChanged(); }
    function leave() { if (current) modeChanged(); }
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    function dispose() {
      disposed = true; modeChanged();
      document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', leave);
      for (const url of urls.keys()) revoke(url);
      container.replaceChildren();
    }
    return { modeChanged, dispose };
  }
  if (typeof window !== 'undefined') window.PointformExport = { mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = { readReplay, validateReplay, recordingFormats };
})();
