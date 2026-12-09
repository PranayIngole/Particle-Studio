(() => {
  'use strict';
  const maxBytes = 24 * 1024 * 1024;
  const maxPixels = 36e6;
  function dimensions(w, h) {
    if (!(w > 0 && h > 0) || w * h > maxPixels || Math.max(w,h) > 16384) {
      throw new Error('Choose an image under 36 megapixels and 16,384 pixels per side.');
    }
  }
  function signature(bytes) {
    const text = String.fromCharCode(...bytes.subarray(0, 32));
    if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
    if (text.startsWith('\xff\xd8\xff')) return 'jpeg';
    if (text.startsWith('RIFF') && text.slice(8,12) === 'WEBP') return 'webp';
    if (/^GIF8[79]a/.test(text)) return 'gif';
    if (text.startsWith('BM')) return 'bmp';
    if (text.slice(4,8) === 'ftyp' && /avif|avis|heic|heix|mif1/.test(text.slice(8))) return 'avif';
    throw new Error('Choose a raster photo such as JPG, PNG or WebP.');
  }
  function checkHeader(bytes) {
    const type = signature(bytes);
    if (type === 'png') {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (bytes.length < 24) throw new Error('The PNG header is incomplete.');
      dimensions(view.getUint32(16), view.getUint32(20));
    }
    return type;
  }
  async function decode(url) {
    const image = new Image();
    await new Promise((resolve,reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('This browser could not read the photo.'));
      image.src = url;
    });
    dimensions(image.naturalWidth, image.naturalHeight);
    return image;
  }
  async function file(blob) {
    if (!blob.size || blob.size > maxBytes) throw new Error('Choose a photo up to 24 MiB.');
    checkHeader(new Uint8Array(await blob.slice(0,32).arrayBuffer()));
    const url = URL.createObjectURL(blob);
    try { return await decode(url); } finally { URL.revokeObjectURL(url); }
  }
  async function fromConfig(value) {
    if (typeof value !== 'string' || value.length > 12 * 1024 * 1024 ||
        !value.startsWith('data:image/png;base64,') || !/^[A-Za-z0-9+/]+=*$/.test(value.slice(22))) {
      throw new Error('The replay contains an invalid photo.');
    }
    const bytes = Uint8Array.from(atob(value.slice(22,66)), c => c.charCodeAt(0));
    if (checkHeader(bytes) !== 'png') throw new Error('Expected a PNG replay photo.');
    return decode(value);
  }
  function encode(image) {
    const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
    dimensions(w,h);
    const factor = Math.min(1, 1440 / Math.max(w,h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * factor));
    canvas.height = Math.max(1, Math.round(h * factor));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/png');
  }
  window.PointformPhoto = { file, decode, fromConfig, encode };
})();
