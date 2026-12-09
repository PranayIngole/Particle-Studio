// Bundle the local stylesheet, renderer, demo and controls into one portable HTML file.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
let html = read('index.html');
html = html.replace('<script src="vision-runtime.js">', '<script src="selfie-assets-v1.js"></script>\n  <script src="hand-model-v1.js"></script>\n  <script src="vision-runtime.js">');
html = html.replace('</body>', () => '<script type="text/plain" id="third-party-notices">\n' + read('THIRD-PARTY.txt') + '\n</script>\n</body>');
html = html.replace(/<link rel="stylesheet" href="([\w.-]+)">/g,
  (_, name) => '<style>\n' + read(name) + '\n</style>');
const scriptHashes = [];
html = html.replace(/<script src="([\w.-]+)"><\/script>/g, (_, name) => {
  // HTML parsing normalizes line endings before CSP checks the script's contents.
  const body = '\n' + read(name).replace(/\r\n?/g, '\n').replace(/<\/script/gi, '<\\/script') + '\n';
  scriptHashes.push("'sha256-" + createHash('sha256').update(body).digest('base64') + "'");
  return '<script>' + body + '</script>';
});
html = html.replace("script-src 'self'", "script-src " + scriptHashes.join(' '))
  .replace("style-src 'self' 'unsafe-inline'", "style-src 'unsafe-inline'");
const output = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, 'Particle Studio.html');
fs.writeFileSync(output, html);
console.log(output);
