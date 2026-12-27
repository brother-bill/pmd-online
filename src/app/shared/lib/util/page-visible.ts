/**
 * How long the page has been on screen without a break, ms; 0 while hidden.
 *
 * A background tab draws no frames, so anything timed by frames stands still
 * there while `setTimeout` goes on. A watchdog that measures such work asks
 * this first: time the page spent hidden is not time the game was stuck.
 */
let visibleSince = performance.now();

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') visibleSince = performance.now();
});

export function pageVisibleForMs(): number {
    return document.visibilityState === 'hidden' ? 0 : performance.now() - visibleSince;
}
