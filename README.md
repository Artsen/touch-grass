# Touch Grass

[Touch grass. Stay inside.](https://grass.h3x.xyz/) Drag across the ASCII lawn. Open the three-dot menu to check offline readiness or install the app.

## Deployment

Connect this repository to the existing Cloudflare Worker `grass` under Settings → Build. Select production branch `main`, root directory `/`, build command `node check.mjs`, and deploy command `npx wrangler@4 deploy`. Disable non-production builds. After connecting, pushes to main publish only public/. Keep the domain and manifest identity stable for installed copies.

Increment VERSION in public/sw.js whenever changing cached assets. Test on localhost with `python3 -m http.server 8000 --directory public`. Wait for offline readiness, reload offline, then return online. Run `node check.mjs` before pushing.

To undo a release revert the change and assign a fresh cache version. Cloudflare's Deployments view can roll back the Worker in an emergency.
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

- Dense, staggered ASCII grass. No playground sliders or export panels.
- Movement changes plants into directional strokes; stopping lets them grow back.
- The v1.1 brush fix is preserved, including delayed tiny movements and wide brushes.
- Mouse hover and one primary finger. Multi-finger raking is not in this version;
  the field preserves the original engine's pinch-zoom behavior.
- The phone brush adapts to the shorter viewport dimension.
- Focus the field and use arrow keys to brush with a keyboard. Shift increases
  the step. There is no score, account, or required task.
- Reduced-motion preferences make the field static by default. The user can
  explicitly enable the effect for the current visit in the app UI.
- The animation loop stops after the field returns to rest; it is also suspended
  when the document is hidden. There is no continuous auto-brush or sound.

## Editing the grass

Search `index.html` for:

```js
// ===== EDIT THE GRASS SETTINGS HERE =====
const GRASS_SETTINGS = { /* ... */ };
```

That object contains the fixed colors, character pools, density, brush radius,
pressure, and timing. `ADAPT_BRUSH_ON_TOUCH_SCREENS` controls the phone-size brush.
No end-user settings UI is included.

To change app branding, edit the title/text in `index.html`, the `name` and
`short_name` in `manifest.webmanifest`, and replace the icons at the same sizes.
Installed icon/name updates are controlled by the browser and may not appear
immediately. Reinstalling is a simple way to check branding during development.

