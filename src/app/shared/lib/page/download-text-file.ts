/**
 * A name as part of a file name: lower case, letters and digits of any script
 * kept (a Japanese title stays readable), everything else, the characters a
 * file system refuses among them, one hyphen, and at most `max` characters.
 * Empty when nothing is left; the caller names the file without it.
 */
export function fileNameSlug(name: string, max: number): string {
    return name
        .normalize('NFC')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, max)
        .replace(/-+$/, '');
}

/**
 * Hand `text` to the browser as a download named `name`: a Blob behind an
 * object URL and a link with `download`, the one way that works on a phone
 * as well as a desktop (Safari on iOS shows its download sheet for it, and
 * Chrome on Android saves to Downloads). The URL is revoked only after
 * `revokeAfterMs`, not at once: Safari reads the blob after the click
 * returns, and a URL revoked under it saves nothing.
 */
export function downloadTextFile(
    doc: Document,
    text: string,
    name: string,
    revokeAfterMs: number,
): void {
    const view = doc.defaultView;
    const urls = view?.URL ?? URL;
    const url = urls.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = doc.createElement('a');
    link.href = url;
    link.download = name;
    link.rel = 'noopener';
    link.hidden = true;
    // In the document for the click: Firefox ignores a click on a detached link.
    doc.body.appendChild(link);
    try {
        link.click();
    } finally {
        link.remove();
        (view ?? globalThis).setTimeout(() => urls.revokeObjectURL(url), revokeAfterMs);
    }
}
