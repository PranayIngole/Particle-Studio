(() => {
  'use strict';
  const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
  const audioTypes = { mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', wav: 'audio/wav',
    flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', aac: 'audio/aac', webm: 'audio/webm' };
  const supported = new Set([...Object.values(audioTypes), 'audio/x-wav', 'audio/wave', 'audio/x-m4a', 'audio/x-flac', 'audio/mp3']);
  const mediaType = file => (file.type || audioTypes[file.name?.split('.').pop().toLowerCase()] || '').toLowerCase().split(';')[0];
  const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());
  const cancelled = () => new DOMException('Audio selection changed.', 'AbortError');

  function validateFile(file) {
    if (!file || !Number.isFinite(file.size) || !file.size || file.size > MAX_AUDIO_BYTES || !supported.has(mediaType(file))) {
      throw new Error('Choose a supported audio file up to 10 MiB.');
    }
    return file;
  }

  function unpack(clip) {
    if (!clip || typeof clip.name !== 'string' || clip.name.length > 255 || typeof clip.data !== 'string' ||
        clip.data.length > 4 * Math.ceil(MAX_AUDIO_BYTES / 3) + 100) throw new Error('Invalid saved audio clip.');
    const comma = clip.data.indexOf(',');
    const header = /^data:(audio\/[\w.+-]+);base64$/i.exec(clip.data.slice(0, comma));
    if (!header || !supported.has(header[1])) throw new Error('Invalid saved audio format.');
    let raw;
    try { raw = atob(clip.data.slice(comma + 1)); } catch { throw new Error('Invalid saved audio data.'); }
    if (!raw.length || raw.length > MAX_AUDIO_BYTES) throw new Error('Invalid saved audio size.');
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i);
    return new File([bytes], clip.name, { type: header[1] });
  }

  // Band energy and onset detection use wall time so their behaviour survives frame drops.
  function meter() {
    let last = -1, smooth = 0, floor = .012, previous = 0, lastClap = -1000, blowing = 0, fired = false;
    const values = { level: 0, bass: 0, mid: 0, treble: 0, clap: false, blow: false };
    return (wave, bins, sampleRate, now) => {
      const dt = last < 0 ? 16 : Math.max(0, Math.min(100, now - last));
      last = now;
      let power = 0;
      for (let i = 0; i < wave.length; i++) { const v = (wave[i] - 128) / 128; power += v * v; }
      const rms = Math.sqrt(power / wave.length);
      function band(lo, hi) {
        const a = Math.min(bins.length - 1, Math.floor(lo * bins.length * 2 / sampleRate));
        const b = Math.min(bins.length, Math.max(a + 1, Math.ceil(hi * bins.length * 2 / sampleRate)));
        let sum = 0;
        for (let i = a; i < b; i++) sum += bins[i];
        return sum / ((b - a) * 255);
      }
      smooth += (rms - smooth) * (1 - Math.exp(-dt / (rms > smooth ? 45 : 160)));
      floor += (Math.min(rms, .08) - floor) * (1 - Math.exp(-dt / 1800));
      values.bass = band(40, 250); values.mid = band(250, 2000); values.treble = band(2000, 7200);
      values.level = Math.min(1, smooth * 3.2);
      values.clap = rms > Math.max(.13, floor * 4) && rms - previous > .085 && now - lastClap >= 450;
      if (values.clap) lastClap = now;
      previous = rms;
      const breath = rms > Math.max(.045, floor * 1.85) && values.bass + values.mid + values.treble > .32;
      blowing = breath ? blowing + dt : Math.max(0, blowing - dt * 2);
      values.blow = blowing >= 420 && !fired;
      if (values.blow) fired = true;
      if (!blowing) fired = false;
      return values;
    };
  }

  function create({ signal, onState, getTime } = {}) {
    let ctx, output, trackAnalyser, micAnalyser, micSource, micStream, clip, pendingClip, voice;
    let disposed = false, wantsPlay = false, micRequest = 0, clipRequest = 0, seekTime = 0;
    const listeners = new Set(onState ? [onState] : []);
    const state = { mic: 'off', title: '', error: '', recordingVoice: false };
    const notify = () => { for (const fn of listeners) fn({ ...state }); };
    const problem = error => { if (!disposed) { state.error = error; notify(); } };
    const mix = { level: 0, bass: 0, mid: 0, treble: 0, micLevel: 0, clap: false, blow: false };

    function context() {
      if (disposed) throw cancelled();
      const Constructor = window.AudioContext || window.webkitAudioContext;
      if (!Constructor) throw new Error('Web Audio is unavailable in this browser.');
      if (!ctx) ctx = new Constructor();
      return ctx;
    }
    function analyser() {
      const node = ctx.createAnalyser();
      node.fftSize = 1024;
      node.smoothingTimeConstant = .65;
      const wave = new Uint8Array(node.fftSize), bins = new Uint8Array(node.frequencyBinCount);
      const read = meter();
      return { node, read(now) {
        node.getByteTimeDomainData(wave);
        node.getByteFrequencyData(bins);
        return read(wave, bins, ctx.sampleRate, now);
      } };
    }
    function dropClip(item) {
      if (!item) return;
      item.element.onerror = item.element.onloadedmetadata = null;
      item.source?.disconnect();
      item.element.pause(); item.element.removeAttribute('src'); item.element.load();
      URL.revokeObjectURL(item.url);
    }
    function clearClip() {
      clipRequest++;
      pendingClip?.abort(); pendingClip = null;
      dropClip(clip); clip = null; state.title = ''; state.error = ''; notify();
    }
    async function loadFile(file) {
      validateFile(file);
      const contextRef = context();
      const element = new Audio();
      if (!element.canPlayType(mediaType(file))) throw new Error('This browser cannot play that audio format.');
      contextRef.resume().catch(() => {});
      pendingClip?.abort();
      const attempt = ++clipRequest;
      const controller = new AbortController(); pendingClip = controller;
      const url = URL.createObjectURL(file);
      const next = { element, url, file };
      try {
        element.loop = true; element.preload = 'metadata';
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Audio took too long to open. Choose another file.')), 12000);
          const end = callback => { clearTimeout(timeout); callback(); };
          controller.signal.addEventListener('abort', () => end(() => reject(cancelled())), { once: true });
          element.onloadedmetadata = () => end(resolve);
          element.onerror = () => end(() => reject(new Error('Could not decode this audio file.')));
          element.src = url;
        });
        if (disposed || attempt !== clipRequest) throw cancelled();
        if (!trackAnalyser) {
          trackAnalyser = analyser();
          trackAnalyser.node.connect(ctx.destination);
        }
        next.source = ctx.createMediaElementSource(element);
        next.source.connect(trackAnalyser.node);
        dropClip(clip);
        clip = next; state.title = String(file.name || 'Voice message').slice(0, 255); state.error = '';
        element.onerror = () => problem('This audio file could not finish playing.');
        seek(getTime ? getTime() : seekTime);
        setPlaying(wantsPlay);
        notify();
      } catch (error) {
        element.onerror = null; dropClip(next); throw error;
      } finally {
        element.onloadedmetadata = null;
        if (attempt === clipRequest) pendingClip = null;
      }
    }
    function setPlaying(value) {
      wantsPlay = !!value;
      if (!clip) return;
      if (wantsPlay) {
        ctx.resume().catch(() => {});
        const item = clip;
        item.element.play().catch(error => {
          if (item === clip && wantsPlay && error.name !== 'AbortError') problem('Press Play to start the soundtrack.');
        });
      } else clip.element.pause();
    }
    function seek(seconds) {
      seekTime = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
      if (clip && Number.isFinite(clip.element.duration) && clip.element.duration > 0) {
        clip.element.currentTime = seekTime % clip.element.duration;
      }
    }
    function disableMic() {
      micRequest++;
      if (voice) finishVoice(false);
      micSource?.disconnect(); micSource = null;
      micAnalyser?.node.disconnect(); micAnalyser = null;
      if (micStream) {
        micStream.getTracks().forEach(track => track.removeEventListener('ended', lostMic));
        stopTracks(micStream); micStream = null;
      }
      state.mic = 'off'; notify();
    }
    function lostMic() {
      disableMic();
      problem('Microphone disconnected. Enable it again to reconnect.');
    }
    async function enableMic() {
      if (disposed || state.mic === 'requesting') return false;
      if (micStream) return true;
      const token = ++micRequest;
      let incoming;
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access requires HTTPS or localhost and a supported browser.');
        const contextRef = context();
        contextRef.resume().catch(() => {});
        state.mic = 'requesting'; state.error = ''; notify();
        incoming = await navigator.mediaDevices.getUserMedia({ video: false, audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
        if (disposed || token !== micRequest) { stopTracks(incoming); return false; }
        if (!incoming.getAudioTracks().some(track => track.readyState !== 'ended')) throw new Error('The microphone is disconnected.');
        micStream = incoming;
        micAnalyser = analyser();
        micSource = contextRef.createMediaStreamSource(incoming);
        micSource.connect(micAnalyser.node); // Leave live microphone input disconnected from speakers and movie sound.
        incoming.getTracks().forEach(track => track.addEventListener('ended', lostMic));
        state.mic = 'active'; notify(); return true;
      } catch (error) {
        if (disposed || token !== micRequest) { stopTracks(incoming); return false; }
        if (incoming !== micStream) stopTracks(incoming);
        disableMic();
        const messages = { NotAllowedError: 'Microphone access was denied. Allow it in site settings and retry.',
          NotFoundError: 'No microphone found.', NotReadableError: 'Microphone is busy. Close other apps using it and retry.' };
        problem(messages[error.name] || error.message); return false;
      }
    }
    function sample(now = performance.now()) {
      const song = clip && wantsPlay && trackAnalyser?.read(now);
      const mic = micStream && micAnalyser?.read(now);
      for (const band of ['bass', 'mid', 'treble', 'level']) mix[band] = Math.max(song?.[band] || 0, mic?.[band] || 0);
      mix.clap = !!mic?.clap; mix.blow = !!mic?.blow; mix.micLevel = mic?.level || 0;
      return mix;
    }
    async function startVoice() {
      if (disposed || voice || state.mic === 'requesting') return false;
      if (typeof MediaRecorder === 'undefined') { problem('Voice recording is unavailable. Choose an audio file instead.'); return false; }
      const newMic = !micStream;
      if (!(await enableMic()) || disposed || !micStream || voice) return false;
      try {
        const types = ['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus','audio/webm'];
        const mimeType = types.find(type => MediaRecorder.isTypeSupported(type));
        if (!mimeType) throw new Error('No supported voice recording format.');
        const recorder = new MediaRecorder(micStream, { mimeType });
        const session = voice = { recorder, chunks: [], save: true, newMic, stream: micStream, bytes: 0 };
        recorder.ondataavailable = ({ data }) => {
          session.bytes += data.size;
          if (session.bytes > MAX_AUDIO_BYTES) { finishVoice(false); return; }
          if (data.size) session.chunks.push(data);
        };
        recorder.onstop = async () => {
          clearTimeout(session.timer);
          if (voice === session) voice = null;
          state.recordingVoice = false;
          if (session.newMic && !disposed && micStream === session.stream) disableMic();
          notify();
          if (!session.save || disposed || !session.bytes) return;
          const type = recorder.mimeType.split(';')[0];
          try { await loadFile(new File(session.chunks, 'Voice message.' + (type === 'audio/mp4' ? 'm4a' : type.split('/')[1]), { type })); }
          catch (error) { if (error.name !== 'AbortError') problem(error.message); }
        };
        recorder.onerror = () => { finishVoice(false); problem('The voice recording stopped unexpectedly.'); };
        recorder.start(250);
        state.recordingVoice = true; state.error = ''; notify();
        session.timer = setTimeout(() => finishVoice(true), 30000);
        return true;
      } catch (error) {
        voice = null;
        if (newMic) disableMic();
        problem(error.message); return false;
      }
    }
    function finishVoice(save = true) {
      if (!voice) return;
      voice.save = save;
      clearTimeout(voice.timer);
      if (voice.recorder.state !== 'inactive') voice.recorder.stop();
    }
    async function exportClip() {
      if (!clip) return null;
      const file = clip.file;
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Could not read the local soundtrack.'));
        reader.readAsDataURL(file.slice(0, file.size, mediaType(file)));
      });
      return { name: String(file.name).slice(0, 255), data };
    }
    function stream() {
      if (!clip || !ctx?.createMediaStreamDestination) return null;
      if (!output) { output = ctx.createMediaStreamDestination(); trackAnalyser.node.connect(output); }
      return output.stream;
    }
    function hide() {
      if (document.hidden) suspend();
    }
    function suspend() {
      disableMic();
      setPlaying(false);
      if (ctx?.state === 'running') ctx.suspend?.().catch(() => {});
    }
    function pageHide(event) {
      if (event.persisted) suspend();
      else dispose();
    }
    function dispose() {
      if (disposed) return;
      disposed = true;
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', pageHide);
      signal?.removeEventListener('abort', dispose);
      listeners.clear(); disableMic(); clearClip();
      trackAnalyser?.node.disconnect(); output?.disconnect(); stopTracks(output?.stream);
      if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
      ctx = null;
    }
    document.addEventListener('visibilitychange', hide); window.addEventListener('pagehide', pageHide);
    signal?.addEventListener('abort', dispose, { once: true });
    if (signal?.aborted) dispose();
    return { enableMic, disableMic, sample, startVoice, finishVoice, exportClip, loadFile, clearClip, stream,
      restoreClip: saved => saved ? loadFile(unpack(saved)) : clearClip(), setPlaying, seek, dispose,
      getState: () => ({ ...state }), subscribe(fn) { listeners.add(fn); fn({ ...state }); return () => listeners.delete(fn); } };
  }

  function controls(container, audio, { microphone = false, micLabel = 'Enable microphone', micContainer = container } = {}) {
    const label = document.createElement('label'), file = document.createElement('input');
    file.type = 'file'; file.accept = 'audio/*,.m4a,.wav,.mp3,.webm';
    label.append('Local soundtrack', file);
    const button = text => { const el = document.createElement('button'); el.type = 'button'; el.textContent = text; return el; };
    const clear = button('Remove soundtrack'), mic = button(micLabel);
    const title = document.createElement('span'), indicator = document.createElement('span'), status = document.createElement('p');
    indicator.setAttribute('role', 'status'); status.setAttribute('role', 'status');
    container.append(label, title, clear);
    if (microphone) micContainer.append(mic, indicator);
    container.append(status);
    file.addEventListener('change', async () => {
      const selected = file.files[0]; file.value = '';
      if (!selected) return;
      try { await audio.loadFile(selected); } catch (error) { if (error.name !== 'AbortError') status.textContent = error.message; }
    });
    clear.onclick = () => audio.clearClip();
    mic.onclick = () => audio.getState().mic === 'off' ? audio.enableMic() : audio.disableMic();
    function update(state) {
      title.textContent = state.title; clear.hidden = !state.title;
      mic.textContent = state.mic === 'active' ? 'Disable microphone' : state.mic === 'requesting' ? 'Cancel microphone request' : micLabel;
      indicator.textContent = state.mic === 'active' ? '● Microphone active' : state.mic === 'requesting' ? 'Waiting for microphone permission…' : '';
      status.textContent = state.error;
    }
    audio.subscribe(update);
    return { update };
  }
  window.PointformSound = { create, controls, meter, validateFile, unpack };
})();
