// Bundle the local stylesheet, renderer, demo and controls into one portable HTML file.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
let html = read('index.html');
html = html.replace('<script src="person-only.js">', '<script src="selfie-assets-v1.js"></script>\n  <script src="person-only.js">');
html = html.replace('</body>', () => '<script type="text/plain" id="third-party-notices">\n' + read('THIRD-PARTY.txt') + '\n</script>\n</body>');
html = html.replace('<link rel="stylesheet" href="style.css">',
  () => '<style>\n' + read('style.css') + '\n</style>');
html = html.replace(/<script src="([\w.-]+)"><\/script>/g,
  (_, name) => '<script>\n' + read(name).replace(/<\/script/gi, '<\\/script') + '\n</script>');
html = html.replace("script-src 'self' 'unsafe-inline'", "script-src 'unsafe-inline'")
  .replace("style-src 'self' 'unsafe-inline'", "style-src 'unsafe-inline'");
const output = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, 'Particle Studio.html');
fs.writeFileSync(output, html);
console.log(output);
