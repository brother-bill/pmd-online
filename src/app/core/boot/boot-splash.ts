/**
 * The pre-boot splash in `index.html` (doc 40 §1.1): plain DOM, drawn before
 * any script runs, so the page is never blank while the bundle downloads and
 * Phaser builds its first scene.
 *
 * Two things reach it, both through here:
 *
 * - **BootScene borrows its wordmark.** The `<img>` is an inline data URI the
 *   browser decoded with the page, so `textures.addImage` turns it into a
 *   texture at once, with no fetch: the loading screen has its mark on
 *   frame one even before (or without) the CDN copy.
 * - **Whoever takes over retires it.** The preloader, after its own first
 *   frame, which is the same picture at the same place; or the app, when the
 *   first route is not the game at all (the wiki). Retiring fades it out and
 *   then removes it, or removes it outright under reduced motion.
 *
 * - **The static text goes with it.** `#pmd-about`, index.html's real text
 *   for crawlers, sits before app-root so the bootstrap does not wipe it
 *   (owner 2026-11-29: a render caught mid-boot quoted the slow-boot notice
 *   as Google's snippet, the only text left once Angular had emptied
 *   app-root). The splash is what kept it off screen, so retiring the splash
 *   tucks it away first (`.tucked`: clipped to nothing, styled in the head)
 *   and makes it inert (no focus, no pointer, no screen reader). It stays in
 *   the DOM, so a render of the booted game still has the description to
 *   quote.
 *
 * Both are idempotent and both tolerate a document without the splash (unit
 * specs, a page some other shell serves).
 */

export const BOOT_SPLASH_ID = 'pmd-boot-splash';
/**
 * Route data flag: this page retires the splash itself (the game, from its
 * loading screen). The first page WITHOUT it has AppComponent retire the
 * splash on activation, or the wiki would open under it and stay there.
 */
export const OWNS_BOOT_SPLASH = 'ownsBootSplash';
export const BOOT_SPLASH_WORDMARK_ID = 'pmd-boot-wordmark';
/** index.html's static text for crawlers (scripts/seo-head.mjs `STATIC_BLOCK_ID`). */
export const STATIC_BLOCK_ID = 'pmd-about';
/** The head's class that clips the static block once the splash is gone. */
export const STATIC_BLOCK_TUCKED_CLASS = 'tucked';
/** Matches the `transition` in index.html; the removal's fallback timer waits a little longer. */
export const BOOT_SPLASH_FADE_MS = 250;

/** The splash's wordmark, if it is there and decoded. */
export function bootSplashWordmark(doc: Document): HTMLImageElement | null {
    const img = doc.getElementById(BOOT_SPLASH_WORDMARK_ID);
    if (!(img instanceof HTMLImageElement)) return null;
    return img.complete && img.naturalWidth > 0 ? img : null;
}

/**
 * Fade the splash out and remove it. `transitionend` does the removal; the
 * timer is there because a background tab, or a browser that skips the
 * transition, may never send one.
 */
export function retireBootSplash(doc: Document, options: { reducedMotion: boolean }): void {
    // Before the fade starts: what the fading splash uncovers is the game.
    tuckStaticBlock(doc);
    const splash = doc.getElementById(BOOT_SPLASH_ID);
    if (!splash || splash.classList.contains('retiring')) return;
    if (options.reducedMotion) {
        splash.remove();
        return;
    }
    const remove = () => splash.remove();
    splash.addEventListener('transitionend', remove, { once: true });
    setTimeout(remove, BOOT_SPLASH_FADE_MS + 100);
    splash.classList.add('retiring');
}

/** Clip the static block to nothing and make it inert; it stays in the DOM. */
export function tuckStaticBlock(doc: Document): void {
    const block = doc.getElementById(STATIC_BLOCK_ID);
    if (!block) return;
    block.classList.add(STATIC_BLOCK_TUCKED_CLASS);
    block.setAttribute('inert', '');
}
