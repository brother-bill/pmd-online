/**
 * Stop a media element's download, the one way the HTML spec gives: take
 * `src` off and run the load algorithm again (`load()`), which aborts the
 * fetch in flight and empties the buffer.
 *
 * Taking `src` off is NOT enough on its own. The spec says plainly that
 * removing the attribute does not run the load algorithm, so the element
 * keeps fetching. Phaser's `Video.destroy` does only that
 * (`removeVideoElement`), on an element it created with `preload="auto"`. So
 * a title loop torn down while it was still streaming went on downloading
 * the 4.9 MB film in the background, behind the main menu
 * (docs/launch-readiness.md).
 *
 * `TitleVideoService.teardown` does the same for the intro film inline.
 */
export function abortMediaFetch(element: HTMLMediaElement | null | undefined): void {
    if (!element) return;
    element.pause();
    element.removeAttribute('src');
    element.load();
}
