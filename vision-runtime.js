(() => {
  'use strict';
  const loading = new Map();
  function asset(filename, name) {
    if (window[name]) return Promise.resolve(window[name]);
    if (!loading.has(filename)) {
      const pending = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = filename;
        script.onload = () => window[name] ? resolve(window[name]) : reject(new Error('Invalid local model asset.'));
        script.onerror = () => reject(new Error('Could not load ' + filename + '. Reopen the complete project or standalone app.'));
        document.head.append(script);
      }).finally(() => loading.delete(filename));
      loading.set(filename, pending);
    }
    return loading.get(filename);
  }

  function worker(runtime, main) {
    const code = new Blob([runtime, '\n(', main.toString(), ')();'], { type: 'text/javascript' });
    const url = URL.createObjectURL(code);
    try { return new Worker(url); } finally { URL.revokeObjectURL(url); }
  }
  window.PointformVision = {
    assets: () => asset('selfie-assets-v1.js', 'PointformSelfieAssets'),
    handModel: () => asset('hand-model-v1.js', 'PointformHandModel'),
    worker
  };
})();
