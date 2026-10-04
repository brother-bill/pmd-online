# Square at 21:00

| Before | After |
| --- | --- |
| ![Before: duplicate river frames, missing windows and pale flower edges](night-before.png) | ![After: one river frame, restored windows and the two beds removed](night-after.png) |

Captured from `pnpm run dev` at `http://localhost:4201/?title=0`, using Chrome's DevTools Protocol directly (no Playwright). The before image caught the intermittent whole-atlas river draw. The after image explicitly pauses the water on frame zero, the frame that previously drew the atlas.

Both views use a 1440×1080 viewport, `window.__pmdLighting.setHour(21)` and:

```js
await __pmdTestApi.cameraFly({
    fromX: 472, fromY: 352, toX: 472, toY: 352,
    fromZoom: 2, zoom: 2, ms: 0, refollow: false,
});
```

Boot used `__pmdTestApi.completeQuiz('Docile', 'Charmander')`, marked `square.pond`, `act1.awakening` and `square.chat`, then clicked Play and waited for `hubStations().promptReady`. The app's development-only green collider outlines remain visible in both images; the separate Arcade physics debug draw was disabled for capture. NPC positions and chatter vary with the live scene.

The square's Kecleon counter already receives the painting's grade. The unregistered wares tent and furniture are created by `PlotScene.createWaresKeeper()` on the home plot, outside this change's owned files; they require a separate registration fix.
