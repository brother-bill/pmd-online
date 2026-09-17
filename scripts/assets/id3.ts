/** Read attribution text only; never interpret album-wide tags as track credits. */
export function id3Size(bytes: Uint8Array): number {
    if (new TextDecoder().decode(bytes.slice(0, 3)) !== 'ID3') return 0;
    if (bytes.length < 10 || ![3, 4].includes(bytes[3]) || bytes.slice(6, 10).some(b => b > 127)) {
        throw new Error('Unsupported ID3 header');
    }
    return 10 + syncSafe(bytes.slice(6, 10));
}

function syncSafe(bytes: Uint8Array): number {
    return bytes.reduce((value, byte) => value * 128 + byte, 0);
}

export function id3Credits(bytes: Uint8Array): Record<string, string> {
    const end = id3Size(bytes);
    if (!end) return {};
    if (end > bytes.length) throw new Error('Truncated ID3 tag');
    // Do not silently misparse unsynchronised or extended-header tags.
    if (bytes[5] !== 0) throw new Error('Unsupported ID3 header flags');
    const tags: Record<string, string> = {};
    const decoder = new TextDecoder();
    for (let offset = 10; offset + 10 <= end;) {
        const name = decoder.decode(bytes.slice(offset, offset + 4));
        if (bytes[offset] === 0) break;
        const sizeBytes = bytes.slice(offset + 4, offset + 8);
        const size = bytes[3] === 4 ? syncSafe(sizeBytes)
            : sizeBytes.reduce((value, byte) => value * 256 + byte, 0);
        const start = offset + 10;
        if (!/^[A-Z0-9]{4}$/.test(name) || start + size > end) throw new Error('Invalid ID3 frame');
        if (['TPE1', 'TPE2', 'TCOM', 'TENC', 'TCOP', 'TALB'].includes(name)) {
            if (bytes[offset + 8] || bytes[offset + 9]) throw new Error('Unsupported ID3 frame flags');
            const encodings = ['windows-1252', 'utf-16', 'utf-16be', 'utf-8'];
            const encoding = encodings[bytes[start]];
            if (!encoding) throw new Error('Unsupported ID3 text encoding');
            tags[name] = new TextDecoder(encoding).decode(bytes.slice(start + 1, start + size))
                .replace(/\0/g, ' / ').replace(/(?: \/ )+$/, '').trim();
        }
        offset = start + size;
    }
    return tags;
}
