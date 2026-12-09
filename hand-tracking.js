(() => {
  'use strict';

  // Runs in its own worker, sharing only the packaged runtime with Person Only.
  function handWorker() {
    let detector;
    async function inflate(text) {
      const compressed = Uint8Array.fromBase64 ? Uint8Array.fromBase64(text) : Uint8Array.from(atob(text), c => c.charCodeAt(0));
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    async function initialize(data) {
      const wasmBinary = await inflate(data.wasm);
      const modelAssetBuffer = await inflate(data.model);
      function create(delegate, canvas) {
        self.Module = { wasmBinary };
        return self.mpVision.HandLandmarker.createFromOptions(
          { wasmLoaderPath: '', wasmBinaryPath: '' },
          { canvas, baseOptions: { modelAssetBuffer, delegate },
            runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.6,
            minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.6 });
      }
      const canvas = new OffscreenCanvas(1, 1);
      const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
      if (gl) {
        // Some browsers accept the context above even with a software rasterizer.
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
        if (!/swiftshader|llvmpipe|software rasterizer|basic render|\bwarp\b/i.test(renderer)) {
          try { return await create('GPU', canvas); }
          catch { /* Retry with CPU inference on a fresh context. */ }
        }
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
      return create('CPU', new OffscreenCanvas(1, 1));
    }
    self.onmessage = async ({ data }) => {
      try {
        if (!data.frame) {
          detector = await initialize(data);
          self.postMessage({ ready: true, connections: self.mpVision.HandLandmarker.HAND_CONNECTIONS });
          return;
        }
        const result = detector.detectForVideo(data.frame, data.time);
        const reply = { landmarks: result.landmarks, confidence: result.handedness.map(hand => hand[0]?.score ?? 0),
          time: data.time, aspect: data.frame.width / data.frame.height };
        if (data.preview) {
          reply.frame = data.frame;
          self.postMessage(reply, [data.frame]);
        } else {
          self.postMessage(reply);
        }
      } catch (error) {
        self.postMessage({ error: String(error.message || error) });
      } finally {
        data.frame?.close();
      }
    };
  }

  const byId = id => document.getElementById(id);
  const toggle = byId('magic-control');
  const indicator = byId('camera-active');
  const option = byId('hand-preview-option');
  const showPreview = byId('show-hand-preview');
  const preview = byId('hand-preview');
  const status = byId('hand-status');
  const interval = 1000 / 15;
  let current;

  function publish(landmarks, confidence, aspect, time) {
    // Avoid exposing raw camera frames to the scene or the export system.
    if (typeof CustomEvent === 'function') document.dispatchEvent(new CustomEvent('pointform:landmarks',
      { detail: { landmarks, confidence, aspect, time } }));
  }

  function clearPreview() {
    preview.hidden = true;
    preview.width = preview.height = 1;
  }
  function message(text) {
    if (status.textContent !== text) status.textContent = text;
  }
  function release(stream) {
    for (const track of stream.getTracks()) track.stop();
  }
  function stop(text = 'Camera off.') {
    const session = current;
    if (!session) return;
    current = null;
    clearTimeout(session.timer);
    clearTimeout(session.watchdog);
    session.worker?.terminate();
    if (session.stream) {
      for (const track of session.stream.getTracks()) track.removeEventListener('ended', session.ended);
      release(session.stream);
    }
    if (session.video) {
      session.video.onerror = null;
      session.video.pause();
      session.video.srcObject = null;
    }
    session.capture = null;
    clearPreview();
    indicator.hidden = option.hidden = true;
    showPreview.checked = false;
    toggle.textContent = 'Enable Magic Control';
    message(text);
    publish([], [], 1, globalThis.performance?.now() ?? 0);
  }

  function armWatchdog(session, text) {
    clearTimeout(session.watchdog);
    session.watchdog = setTimeout(() => {
      if (current === session) stop(text);
    }, 30000);
  }
  function paint(frame, hands, connections) {
    if (preview.width !== frame.width || preview.height !== frame.height) {
      preview.width = frame.width;
      preview.height = frame.height;
    }
    const ctx = preview.getContext('2d');
    ctx.drawImage(frame, 0, 0);
    ctx.strokeStyle = '#adffcf';
    ctx.fillStyle = '#fff';
    ctx.lineWidth = 2;
    for (const points of hands) {
      ctx.beginPath();
      for (const { start, end } of connections) {
        ctx.moveTo(points[start].x * frame.width, points[start].y * frame.height);
        ctx.lineTo(points[end].x * frame.width, points[end].y * frame.height);
      }
      ctx.stroke();
      for (const p of points) {
        ctx.beginPath();
        ctx.arc(p.x * frame.width, p.y * frame.height, 2.5, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
    preview.hidden = false;
  }
  const trackingError = 'Hand tracking stopped. Check WebGL and try enabling Magic Control again.';
  function nextFrame(session) {
    if (current !== session) return;
    const video = session.video;
    const now = performance.now();
    if (!video.videoWidth || !video.videoHeight || video.readyState < 2 ||
        video.currentTime === session.lastVideoTime || now < session.nextTime) {
      session.timer = setTimeout(() => nextFrame(session), Math.max(16, session.nextTime - now));
      return;
    }
    let frame;
    try {
      const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.max(1, Math.round(video.videoWidth * scale));
      const h = Math.max(1, Math.round(video.videoHeight * scale));
      if (!session.capture || session.capture.width !== w || session.capture.height !== h) {
        session.capture = new OffscreenCanvas(w, h);
      }
      session.capture.getContext('2d').drawImage(video, 0, 0, w, h);
      frame = session.capture.transferToImageBitmap();
      session.lastVideoTime = video.currentTime;
      session.nextTime = now + interval;
      session.worker.postMessage({ frame, time: now, preview: showPreview.checked }, [frame]);
      // The worker reply schedules the next capture. Slow devices never queue frames.
    } catch {
      frame?.close();
      stop(trackingError);
    }
  }
  function failure(error) {
    switch (error.name) {
      case 'SecurityError':
      case 'NotAllowedError': return 'Camera permission was denied or blocked. Allow camera access in site settings, then try again.';
      case 'NotFoundError': return 'No camera found. Connect a camera and try again.';
      case 'NotReadableError': return 'Camera unavailable. Close other apps using it and try again.';
      default: return error.message || trackingError;
    }
  }

  async function start() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      message('Camera access requires a supported browser on HTTPS or localhost.');
      return;
    }
    if (!window.Worker || !window.OffscreenCanvas || !window.DecompressionStream || !window.WebAssembly) {
      message('Hand tracking requires a browser with WebAssembly and worker canvas support.');
      return;
    }
    const session = { nextTime: 0, lastVideoTime: -1 };
    current = session;
    toggle.textContent = 'Cancel camera request';
    message('Waiting for camera permission…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } }
      });
      if (current !== session) { release(stream); return; }
      session.stream = stream;
      session.ended = () => { if (current === session) stop('Camera disconnected. Enable Magic Control to reconnect.'); };
      const tracks = stream.getVideoTracks();
      if (!tracks.length || tracks.every(track => track.readyState === 'ended')) { session.ended(); return; }
      for (const track of tracks) track.addEventListener('ended', session.ended);
      indicator.hidden = option.hidden = false;
      toggle.textContent = 'Disable Magic Control';
      message('Starting hand tracking…');
      armWatchdog(session, 'Camera startup timed out. Enable Magic Control to retry.');
      const video = session.video = document.createElement('video');
      video.muted = video.playsInline = true;
      video.onerror = () => { if (current === session) stop('Camera playback failed. Enable Magic Control to retry.'); };
      video.srcObject = stream;
      const [assets, model] = await Promise.all([window.PointformVision.assets(), window.PointformVision.handModel(), video.play()]);
      if (current !== session) return;
      const worker = session.worker = window.PointformVision.worker(assets.runtime, handWorker);
      worker.onerror = worker.onmessageerror = () => { if (current === session) stop(trackingError); };
      worker.onmessage = ({ data }) => {
        try {
          if (current !== session) return;
          if (data.error) { stop(trackingError); return; }
          if (data.ready) {
            session.connections = data.connections;
            message('Looking for hands…');
          } else {
            const count = data.landmarks.length;
            publish(data.landmarks, data.confidence, data.aspect, data.time);
            message(count ? count + (count === 1 ? ' hand tracked.' : ' hands tracked.') : 'No hands detected.');
            if (showPreview.checked && data.frame) paint(data.frame, data.landmarks, session.connections);
          }
          armWatchdog(session, 'Camera frames stopped. Enable Magic Control to retry.');
          nextFrame(session);
        } catch {
          if (current === session) stop(trackingError);
        } finally {
          data.frame?.close();
        }
      };
      worker.postMessage({ wasm: assets.wasm, model });
    } catch (error) {
      if (current === session) stop(failure(error));
    }
  }

  toggle.addEventListener('click', () => current ? stop() : start());
  showPreview.addEventListener('change', () => { if (!showPreview.checked) clearPreview(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  window.addEventListener('pagehide', () => stop());
  byId('preview-panel').addEventListener('presentationexit', () => stop());
  window.PointformHands = { stop: () => stop() };
})();
