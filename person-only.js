(() => {
  'use strict';
  let assetsLoading;
  let worker;
  let activeJob;

  // Classic scripts also work when the project is opened directly from disk.
  function loadAssets() {
    if (window.PointformSelfieAssets) return Promise.resolve(window.PointformSelfieAssets);
    if (!assetsLoading) {
      assetsLoading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'selfie-assets-v1.js';
        script.onload = () => resolve(window.PointformSelfieAssets);
        script.onerror = () => reject(new Error('Could not load the bundled Person Only model. Reopen the complete project or standalone app.'));
        document.head.append(script);
      }).catch(error => { assetsLoading = null; throw error; });
    }
    return assetsLoading;
  }

  // This function runs entirely inside a dedicated worker. Its input is a
  // small copy of the image. Only the resulting foreground mask comes back.
  function workerMain() {
    const unpack = text => Uint8Array.from(atob(text), char => char.charCodeAt(0));
    let modelReady;
    async function initialize(assets) {
      const stream = new Blob([unpack(assets.wasm)]).stream().pipeThrough(new DecompressionStream('gzip'));
      self.Module = { wasmBinary: new Uint8Array(await new Response(stream).arrayBuffer()) };
      return self.mpVision.ImageSegmenter.createFromOptions({ wasmLoaderPath: '', wasmBinaryPath: '' }, {
        canvas: new OffscreenCanvas(1, 1),
        baseOptions: { modelAssetBuffer: unpack(assets.model), delegate: 'CPU' },
        runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false
      });
    }
    self.onmessage = async ({ data }) => {
      try {
        if (!modelReady) modelReady = initialize(data.assets);
        const segmenter = await modelReady;
        const canvas = new OffscreenCanvas(data.width, data.height);
        canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.pixels), data.width, data.height), 0, 0);
        segmenter.segment(canvas, result => {
          // The bundled binary selfie model has one sigmoid output: person probability.
          const mask = result.confidenceMasks[0];
          const confidence = mask.getAsFloat32Array();
          const alpha = new Uint8ClampedArray(confidence.length);
          let foreground = 0;
          let background = 0;
          for (let i = 0; i < confidence.length; i++) {
            if (confidence[i] >= 0.7) foreground++;
            if (confidence[i] <= 0.5) background++;
            alpha[i] = 255 * Math.min(1, Math.max(0, (confidence[i] - 0.5) / 0.2));
          }
          if (foreground < Math.max(4, confidence.length * 0.0005)) {
            self.postMessage({ noPerson: true });
          } else if (!background && !new Uint8Array(data.pixels).some((v, i) => i % 4 === 3 && v === 0)) {
            self.postMessage({ noBackground: true });
          } else {
            self.postMessage({ width: mask.width, height: mask.height, alpha: alpha.buffer }, [alpha.buffer]);
          }
        });
      } catch (error) {
        self.postMessage({ error: String(error.message || error) });
      }
    };
  }

  function stopWorker() {
    worker?.terminate();
    worker = null;
  }
  function cancel() {
    if (!activeJob) return;
    stopWorker();
    activeJob.reject(new DOMException('Selection changed.', 'AbortError'));
    activeJob = null;
  }

  async function detect(image, signal) {
    const assets = await loadAssets();
    if (signal.aborted) throw new DOMException('Selection changed.', 'AbortError');
    if (!window.Worker || !window.OffscreenCanvas || !window.DecompressionStream) {
      throw new Error('Person Only needs a browser with WebAssembly and OffscreenCanvas. Try a current browser or turn Person Only off.');
    }
    const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer;
    const first = !worker;
    if (first) {
      const code = new Blob([assets.runtime, '\n(', workerMain.toString(), ')();'], { type: 'text/javascript' });
      const url = URL.createObjectURL(code);
      try { worker = new Worker(url); } finally { URL.revokeObjectURL(url); }
    }
    return new Promise((resolve, reject) => {
      activeJob = { reject };
      function fail() {
        stopWorker();
        activeJob = null;
        reject(new Error('Person detection could not run. Check that WebGL is available, retry in a current browser, or turn Person Only off.'));
      }
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.onmessage = ({ data }) => {
        activeJob = null;
        if (data.error) { fail(); return; }
        if (data.noPerson) reject(new Error('No person detected. Try a closer portrait or turn Person Only off to use this photo.'));
        else if (data.noBackground) reject(new Error('The model could not separate a background in this photo. Try another portrait or choose the original.'));
        else resolve(data);
      };
      signal.addEventListener('abort', cancel, { once: true });
      worker.postMessage({ assets: first ? { wasm: assets.wasm, model: assets.model } : null,
        pixels, width: canvas.width, height: canvas.height }, [pixels]);
    }).finally(() => signal.removeEventListener('abort', cancel));
  }

  async function cutoutPNG(image, signal) {
    const mask = await detect(image, signal);
    const matte = document.createElement('canvas');
    matte.width = mask.width;
    matte.height = mask.height;
    const matteCtx = matte.getContext('2d');
    const rgba = matteCtx.createImageData(mask.width, mask.height);
    const alpha = new Uint8ClampedArray(mask.alpha);
    for (let i = 0; i < alpha.length; i++) rgba.data[i * 4 + 3] = alpha[i];
    matteCtx.putImageData(rgba, 0, 0);
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 3072 / Math.max(image.naturalWidth, image.naturalHeight),
      Math.sqrt(5000000 / (image.naturalWidth * image.naturalHeight)));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(matte, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Could not create the transparent PNG. Try a smaller photo.'));
    }, 'image/png'));
  }
  window.PointformPerson = { cutoutPNG };
})();
