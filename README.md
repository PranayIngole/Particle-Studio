# Particle Studio

Choose an image to turn it into a ten-second particle animation. The points rise, rotate into a sphere and assemble into the image. Everything runs in your browser using plain JavaScript and the Canvas 2D API.

## Open on a computer

Extract the project ZIP and open `index.html` in your browser. Keep the HTML, CSS and JS files together. You can also open the accompanying standalone `Particle Studio.html` directly. It contains the complete app and works offline.

Select **Choose an image** or drop a photo into the picker. JPG, PNG and WebP work across modern browsers. Transparent PNGs preserve the shape of the visible subject. For the most defined portrait, try a photo with good contrast and a simple background.

The sample shows the finished sculpture when you open the page. Press **Play** to see it form. Selecting your own image starts its animation. With reduced motion enabled on your device, the finished image appears first and Play starts the animation.

## Open on a phone or tablet

Open the standalone HTML in a browser if your device supports local HTML apps. If your file manager displays a document preview, use the included local server to open the studio in Safari or Chrome.

1. Connect the phone and computer to the same private Wi-Fi network.
2. On the computer, open a terminal in the extracted project folder. With Node.js installed, run `node serve.js`. The server uses Node's built-in libraries.
3. Open the printed **Phone on the same network** address in the phone's browser. If several addresses appear, use the computer's Wi-Fi address. If your computer asks for local network access, allow it for your private network.
4. Tap **Choose an image** on the phone and select a photo. The computer serves only the app files. The phone reads and renders its own photo.

Use `node serve.js 8081` to choose another port. Press Ctrl+C in the terminal to stop serving the app.

## Controls

**Person Only** is on by default. Choose a portrait and the studio removes its background before generating particles. For landscapes or other subjects, turn it off beside the image picker. In full screen, **Show original** and **Remove background** switch between the two views. If detection fails, the preview shows the error and you can choose the original.

The bundled Google MediaPipe Selfie Segmenter runs locally in a dedicated worker using WebAssembly and WebGL. Use a current browser with WebGL and worker OffscreenCanvas support. A clear portrait works best. Small, distant or obscured people can be missed, and more than one person may be retained. The worker and current cutout are reused during the session. Only the versioned model/runtime asset is eligible for long-lived HTTP caching. Person Only also works from the offline standalone HTML.

- Move your mouse or drag a finger across the artwork to twist nearby particles clockwise. They leave a small opening around the pointer and drift back as it moves away.

- **Play**, **Pause** and **Replay** control the animation. Drag the timeline for an exact frame.
- Select **Rise**, **Orbit** or **Resolve** to play from that stage.
- Choose a particle color and playback speed under **Studio settings**.
- Adjust **Clarity** from 0% for soft, single-color dots to 100% for the sharpest photo detail within each dot. The setting applies to the finished artwork and saved frames.
- Choosing a photo opens a full-screen presentation. The complete photo forms in the center, with fireworks in the surrounding black space. Reduced-motion mode turns off the fireworks.
- If the browser keeps its address bar visible, tap **Full screen** when available. Use **Exit** to return to the studio for playback and timeline controls.
- **Save frame** downloads the studio frame as a PNG at the current canvas resolution.

## Privacy

The file picker reads the local image into browser memory. A temporary object URL is revoked after sampling. The app stores no photo data in browser storage. Its content security policy blocks outgoing data connections. The packaged demo, styles and scripts are all local. Closing or reloading the page clears the selection.

## Project files

| File | Purpose |
| --- | --- |
| `index.html` | Interface and controls |
| `style.css` | Responsive desktop and mobile layout |
| `app.js` | File selection, playback, color controls and export |
| `particles.js` | Image sampling, motion and particle rendering |
| `sample.js` | Embedded demo portrait |
| `person-only.js` | Local segmentation worker, foreground mask and transparent PNG creation |
| `selfie-assets-v1.js` | Bundled MediaPipe runtime, compressed WebAssembly and Selfie Segmenter model |
| `THIRD-PARTY.txt` | Model/runtime sources and third-party license |
| `serve.js` | Optional read-only local network server |
| `make-standalone.js` | Creates a portable, all-in-one HTML file |

After editing the project, run `node make-standalone.js` to rebuild the standalone app in the project folder.
