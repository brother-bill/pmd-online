/** Who walks about Sudowoodo's shop. */
export const BONSLY = { species: 'Bonsly', dexNo: 438 } as const;

/** What Bonsly says, word for word the owner's (2026-12-26). */
export const BONSLY_LINES = ['packRooms.wares.bonsly.talk', 'packRooms.wares.bonsly.busy', 'packRooms.wares.bonsly.quiet', 'packRooms.wares.bonsly.home'] as const;
export type BonslyLine = (typeof BONSLY_LINES)[number];

/** Any of them but the last one said. */
export function nextBonslyLine(last: BonslyLine | null, random: () => number = Math.random): BonslyLine {
    const lines = BONSLY_LINES.filter(line => line !== last);
    return lines[Math.floor(random() * lines.length)];
}
