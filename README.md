# Touch Grass

[Touch grass. Stay inside.](https://grass.h3x.xyz/) Drag across the ASCII lawn. Open the three-dot menu to touch something else, check offline readiness or install the app.

| Surface | What touching it does | How it recovers |
| --- | --- | --- |
| Grass | Bends the way you drag | Stands back up in about a second, sometimes with a wildflower |
| Snow | Leaves tracks that pack down and bank up | Flakes fill it in, about 40 seconds |
| Frost | Wipes the window clear, with a night scene outside | Ferns creep back from the edges |
| Water | Taps splash, drags leave a wake | Ripples bounce off the edges and settle |
| Ice | Drags scratch, a tap cracks, a second tap breaks through | Freezes over again |

Grass is the default. The app remembers the last surface picked in the menu, and a link can name one: `https://grass.h3x.xyz/#snow`.

## Deployment

Pushes to `main` run `node check.mjs` in Cloudflare Workers Builds. If checks pass, `npx wrangler@4 deploy` publishes `public/` to the existing `grass` Worker. Keep the domain and manifest identity stable for installed copies.

After changing anything in `public/`, run `node check.mjs --stamp`. It updates the fingerprint at the end of `VERSION` in `public/sw.js`. The app answers from its offline cache first, so without a new fingerprint nobody who has visited before would get the change. The check fails if you forget. Change the number before the `+` when you want people to see a new release number. Test on localhost with `python3 -m http.server 8000 --directory public`. Wait for offline readiness, reload offline, then return online. Run `node check.mjs` before pushing.

To undo a release, revert the change and stamp it again. Cloudflare's Deployments view can roll back the Worker in an emergency.

## Installing

**iPhone / iPad:** Open in Safari, open the Share menu, choose Add to Home Screen,
enable Open as Web App if offered, then Add. If needed, find the action under
Edit Actions. The page cannot launch Apple's install flow with a custom prompt.
Open the new icon while connected once so that installed app can finish caching.

**Android:** Open in Chrome and use the in-app button when a real install prompt
is available, or the browser menu's Install app / Add to Home screen option.
Exact wording and installation behavior depend on the browser/device. An in-app
browser from a social app may need to be replaced with the normal browser.

**Desktop:** Chrome and Edge can offer an install icon/menu. Supported Safari
versions on macOS use File > Add to Dock. Other browsers can still run the page
even when they do not offer the same installation experience.

The manifest asks for **standalone** display, meaning no normal browser address
bar when launched as an installed app. It does not force OS status bars to hide.
An optional Fullscreen button is shown where the browser exposes that API.

## Interaction

- Mouse hover and one primary finger. Pinch-zoom still works.
- Focus the field and use the arrow keys to brush. Shift increases the step.
  Space or Enter taps, on every surface except grass.
- The brush adapts to the shorter side of a phone's screen.
- Reduced-motion preferences make the field static by default. The user can
  enable the effect for the current visit.
- The animation loop stops once a surface is back at rest, and while the page is
  hidden. Snow falls only while there are tracks to fill.
- Tracks, wipes, ripples and cracks survive a resize or a rotated phone.
- No score, account, sound or required task.

## The meadow and the rabbit

- Grass you have bent occasionally comes back as a wildflower. Flowers are saved
  in this browser, so the meadow is still there next time. **Mow the lawn** in the
  menu clears it.
- Now and then a rabbit visits. It moves the real grass, so the rustle comes first
  and then the ears. It looks around, and may eat a flower.
- It notices the pointer. Fast movement nearby makes it bolt. Hold still and it
  comes closer, and slow strokes count as petting.
- The first visit comes 14 to 22 seconds in, then every 30 to 90 seconds, less
  often if nobody is playing. Visits only start after a pause in touching, never
  with the menu open and never with reduced motion. The app sleeps in between.

To see it right away while working on it, run
`touchField.visitor.arrive(performance.now()); touchField._wake()` in the console.

## How it is put together

No build step and no libraries. `index.html` loads these in order:

- `field.js`: the grid, glyph sprites, pointer input and animation loop. It does
  not know what it is drawing.
- `visitors/*.js`: animals that live on a surface. The comment at the top of
  `field.js` lists what one has to provide.
- `surfaces/*.js`: one file per surface, with its settings, colors, words and
  behavior. The settings sit at the top under an EDIT heading.
- `app.js`: the menu, surface picker, install help and offline status.

To add a surface, copy the closest file in `surfaces/`, give it a new `id`, then
add it to the script tags in `index.html` and to `FILES` in `sw.js`. The comment
at the top of `field.js` lists what a surface's Material has to provide. The menu
picks it up by itself. To remove one, delete its file and those two lines.

To change app branding, edit the title in `index.html`, the words in each surface,
the `name` and `short_name` in `manifest.webmanifest`, and replace the icons at the
same sizes. Installed icon and name updates are controlled by the browser and may
not appear immediately.
