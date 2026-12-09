// Optional read-only LAN server for opening the app on a phone.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const port = Number(process.argv[2] || 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('Choose a port between 1 and 65535.');
  process.exit(1);
}
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/sample.js', ['sample.js', 'text/javascript']],
  ['/particles.js', ['particles.js', 'text/javascript']],
  ['/person-only.js', ['person-only.js', 'text/javascript']],
  ['/vision-runtime.js', ['vision-runtime.js', 'text/javascript']],
  ['/hand-tracking.js', ['hand-tracking.js', 'text/javascript']],
  ['/hand-model-v1.js', ['hand-model-v1.js', 'text/javascript']],
  ['/selfie-assets-v1.js', ['selfie-assets-v1.js', 'text/javascript']],
]);
for (const filename of ['local-photo.js','gesture-core.js','gesture-modes.js','sound.js','sound-music.js',
  'cinema.js','export.js','universe.js','universe.css','cinema.css','gesture.css']) {
  assets.set('/' + filename, [filename, filename.endsWith('.css') ? 'text/css' : 'text/javascript']);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const asset = assets.get(req.url.split('?')[0]);
  if (!asset) {
    res.writeHead(404).end();
    return;
  }
  fs.readFile(path.join(__dirname, asset[0]), (error, contents) => {
    if (error) {
      res.writeHead(500).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': asset[1] + '; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': ['selfie-assets-v1.js', 'hand-model-v1.js'].includes(asset[0]) ? 'private, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : contents);
  });
});
server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE'
    ? 'That port is busy. Try node serve.js ' + (port === 65535 ? 8080 : port + 1)
    : error.message);
  process.exitCode = 1;
});
server.listen(port, '0.0.0.0', () => {
  console.log('Computer  http://localhost:' + port);
  for (const interfaces of Object.values(os.networkInterfaces())) {
    for (const address of interfaces || []) {
      if (!address.internal && address.family === 'IPv4') {
        console.log('Phone on the same network  http://' + address.address + ':' + port);
      }
    }
  }
  console.log('Press Ctrl+C to stop.');
});
