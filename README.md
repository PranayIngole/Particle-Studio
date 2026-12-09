# Particle Studio

Turn a local photo into a moving particle portrait. Use the **Experience** menu for Classic, Gesture Playground, Magical Memories, Birthday Surprise, Music Universe, Two Souls or Air Drawing. The app uses JavaScript, Canvas, bundled MediaPipe models and Web Audio. Processing runs on the device. No account, API key or processing backend is required.

## Open the studio

- Open the supplied **Particle Studio.html** in a browser for the self-contained offline build. On phones, make sure the file opens in a browser capable of running local HTML.
- Alternatively, extract the project ZIP, keep the files together and open **index.html**. The multi-file build loads its local AI assets when needed.
- For local development, install Node.js and run the following from PowerShell. Open `http://localhost:8080/`. Use `node serve.js 8081` for another port. Ctrl+C stops the optional read-only file server.

```powershell
Set-Location 'D:\check\Particle Studio'
node serve.js
```

For a phone on the same private Wi-Fi network, use the printed LAN address for photo, touch and playback features. Camera and microphone access on a phone require a secure origin, generally HTTPS. A phone's localhost refers to the phone itself.

## Experiences and manual checks

### Classic Particle Studio

Use **Choose an image** or drop a local raster photo. **Person Only** is enabled by default for uploaded portraits. The local Selfie Segmenter builds a transparent foreground mask before the canvas samples the points. Turn it off for landscapes or to retain the background. In the presentation, **Show original** and **Remove background** switch between versions. A clear portrait works best. Small or obscured people can be missed, and group pictures may retain more than one person.

The ten-second animation follows **Rise**, **Orbit** and **Resolve**. Use **Play**, **Pause**, **Replay**, the timeline or a stage shortcut. Choose Violet, Ice, Amber, White or original image colors, adjust the speed and use **Clarity** for softer or sharper detail. **Particle brightness** (40–100%, default 85%) darkens or lightens the particles in every experience; it is also in the experience settings panel, is remembered on this device and is saved in replay files. Move your pointer or drag a finger to twist nearby particles and make space around the pointer. Selecting a photo opens a centered presentation on black with fireworks. Reduced motion suppresses the fireworks. **Exit** returns to the controls. **Save frame** downloads the current stage as a PNG.

**Try it.** Compare a portrait with and without its background, choose White, change Clarity, scrub to the middle and save a PNG. Compare it with the artwork on screen.

### Gesture Playground

Select **Enable Magic Control** for hand input, or choose a particle action and move on the canvas with a pointer. Focus the canvas and use the arrow keys to move; Shift makes a larger step. **Practice gestures** advances when you perform the requested action, including its button alternative.

| Action | Particle response | Button |
| --- | --- | --- |
| Open palm | Scatter the portrait | Scatter |
| Closed fist | Reassemble the portrait | Reassemble |
| Move your hand | Follow its position | Follow |
| Pinch thumb and index finger | Attract particles | Attract |
| Release pinch | Release attracted points | Release |
| Move two hands apart | Expand outward | Explode |
| Bring two hands together | Contract inward | Compress |
| Touch index fingertips above touching thumbs | Form a heart | Heart |
| Trace with your index finger | Draw a glowing trail | Draw trail and drag |

**Try it.** Complete the three practice steps with buttons, then try a real camera. Show one hand, two hands, then none. Check the label, artwork and preview as the input changes.

### Magical Memories

Choose a photo, enter a personal message and select a theme and particle color. Adjust animation length, speed and density, and optionally choose a **Local soundtrack**. Stars and orbiting points assemble into the photo before a glowing halo, the message, fireworks and a galaxy ending. To use a person cutout, prepare it in Classic before switching. A new photo selected inside the experience uses the direct local image.

**Try it.** Set a distinctive message, play to the ending, pause, seek backward and replay. Check that the photo stays in view, the message fits and the soundtrack follows playback.

### Birthday Surprise

Enter the birthday name and message, choose a photo and theme, and add an optional soundtrack. The countdown leads to a particle cake and candles. At **Make a wish**, enable the wish microphone and blow steadily, or select **Blow out candles**. The animation waits for the wish before the celebration and message.

**Try it.** Complete a birthday with the button, replay and try the microphone, then deny permission and repeat with the button. Check the browser's microphone indicator after the wish.

### Music Universe

Use a **Local soundtrack**, enable the microphone, or select **Pulse particles**. Volume, frequency bands and clap onsets change the artwork. Choose Aurora, Ember or Ultraviolet and adjust **Audio sensitivity**. Select **Play** if the browser pauses audio on entry. Where supported, **Record voice message** captures up to 30 seconds. **Finish voice message** makes that recording the soundtrack.

**Try it.** Play and pause a local clip, pulse the scene manually, clap near a permitted microphone and record a short voice message. Replay it and confirm the scene responds.

### Two Souls, One Universe

Choose a primary **Source photo** and a **Second photograph**. Give the sculptures different colors, enter a personal message, and choose a Romantic, Friendship, Family or Anniversary theme. The pair approaches, orbits and merges into a heart before the final portrait reveal.

**Try it.** Use two visibly different images. Save and reopen a replay, then check both portraits, colors and message.

### Air Drawing

Drag to draw, or enable your webcam and extend the index finger with the other fingers folded. On the focused canvas use arrow keys to move and Space to lower or lift the pen. Choose **Ink color** and **Stroke thickness**. **Identify shapes** labels supported closed hearts, stars and circles. **Undo stroke**, **Clear drawing**, **Animate sculpture** and **Return to drawing** let you edit and animate your work. **Save drawing PNG** captures the transparent ink layer. Use the shared **Download PNG** for the displayed artwork.

**Try it.** Draw separate strokes with touch or keyboard, undo one, draw a circle and save the ink. Animate it as a sculpture and return to drawing. Check that the downloaded ink retains transparency.

## Device permissions, privacy and quality

- **Camera.** Camera input is opt-in in Classic, Gesture Playground and Air Drawing. **Camera active** identifies a live stream. **Webcam preview** displays a mirrored camera image with up to 21 landmarks per hand, separate from the artwork canvas. The Hand Landmarker supports two hands. The dedicated worker scales frames to a maximum dimension of 480 pixels and processes at most 15 attempts per second, with one frame in flight. **Disable Magic Control**, mode exit, hiding the tab and leaving the page release capture. Re-enable explicitly when returning.
- **Microphone.** Birthday and Music have their own permission controls and active indicator. A live mic drives the effects. Explicit voice recording creates an audio clip. Video export can include a selected soundtrack. After permission denial, allow the device in browser site settings and try again. Manual wish, pulse, gesture and drawing controls work without device access.
- **Photos and audio.** JPG, PNG and WebP are good starting formats. Transparent photos preserve the silhouette. The shared reader allows photos up to 24 MiB, 36 megapixels and 16,384 pixels on a side. The second-photo picker accepts JPG, PNG and WebP up to 16 MiB. Local audio is limited to 10 MiB and requires a decoder supported by the browser.
- **Performance.** Camera and Person Only require a current browser with WebAssembly, worker OffscreenCanvas and WebGL. The hand detector prefers accelerated inference and can fall back to CPU. Software graphics can be slower. Choose **Low** render quality on a slower device or leave **Adaptive** enabled. A system preference for reduced motion starts the Universe experiences paused.
- **Local media.** The studio reads files in browser memory. Its content security policy blocks outgoing data connections. The static host serves app assets and model files. User photos, webcam frames and microphone signals stay on the device during processing. Save a replay before switching modes or leaving a session when you need to preserve edits.

## Export, share and reopen

1. Expand **Export and replay** and choose **Download PNG** to save the current canvas at its rendered resolution.
2. Pick an available **Video format**, select **Record video**, then **Stop and save video**. The browser determines WebM or MP4 availability. Recording is capped at three minutes and 64 MiB. Finish recording before switching experiences or hiding the tab. PNG and local replay remain available where recording is unsupported.
3. **Save replay file** creates a local JSON file containing applicable settings, photos, messages, drawings and soundtrack. Replay photos have bounded dimensions. **Open replay** restores the artwork to Particle Studio. The file can contain personal media, and the maximum accepted replay size is 64 MiB.
4. **Share last file** uses the device's file share sheet where supported, otherwise it downloads the file for manual sharing. Recipients can view an exported image or video directly, or import a replay in their own copy of the studio. The ordinary page URL opens a fresh copy.

## Physical-device checklist

On each target computer or phone, check camera and microphone indicators after disabling, hiding the tab, leaving the experience and locking the screen. Test poor lighting, a noisy room and denied permissions. Rotate the phone during playback, try keyboard navigation and reduced motion, then open a short exported clip in the device's own player. Try the native share sheet using a nonpersonal image. Physical checks cover sensor accuracy, battery use, thermal behavior and OS sharing behavior that simulated inputs and viewport emulation cannot establish.

## Verify, package and host

Node 22+ and Chromium or Chrome are used for the automated tests. In the project folder:

```powershell
node --test --test-concurrency=1 "tests/*.test.cjs"
node make-standalone.js "../Particle Studio.html"
```

`CHROME_PATH` overrides the test browser executable. `HAND_APP` points the camera suite at a particular standalone HTML. `UNIVERSE_APP` does the same for the all-mode suite. The camera suite uses simulated capture and real inference on a local fixture. See the [implementation and verification report](IMPLEMENTATION.md) for recorded results and limitations.

For static hosting or GitHub Pages, place the application's `index.html` at the publishing root and preserve the relative names of its scripts, styles and model assets, including `selfie-assets-v1.js` and `hand-model-v1.js`. This layout also works under a repository subpath. HTTPS enables the device permission flow. The optional Node server is for local development. Publishing remains a separate owner action.

| File group | Responsibility |
| --- | --- |
| `index.html`, `style.css`, `app.js`, `particles.js`, `sample.js` | Classic studio, demo, canvas and shared particle sampling |
| `local-photo.js`, `person-only.js`, `vision-runtime.js`, `hand-tracking.js` | Local files, segmentation, vision assets and webcam lifecycle |
| `universe.js`, `universe.css` | Experience entry and exit, shared playback, sizing and quality |
| `gesture-core.js`, `gesture-modes.js`, `gesture.css` | Recognition, Playground and Air Drawing |
| `cinema.js`, `cinema.css` | Memories, Birthday and Two Souls |
| `sound.js`, `sound-music.js` | Audio analysis, recording and Music Universe |
| `export.js` | PNG, recording, replay files and file sharing |
| `serve.js`, `make-standalone.js`, `THIRD-PARTY.txt` | Local file serving, packaging and model/runtime notices |
