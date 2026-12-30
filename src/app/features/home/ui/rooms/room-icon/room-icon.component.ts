import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** One stroke or shape of an icon: its path, and the color it is filled or drawn with. */
interface Mark {
    readonly d: string;
    readonly fill?: string;
    readonly line?: string;
    readonly wide?: number;
    readonly dash?: string;
}

const CREAM = '#f6ead6';
const GOLD = '#ffd76a';
const SKY = '#7cc8ff';
const MINT = '#7fe3c4';
const CORAL = '#ff9d8c';
const LILAC = '#c3b1ff';
const WOOD = '#cf9763';
const DUSK = '#22305e';

const WALL: Mark = { d: 'M2.5 4.5h19v15h-19z', fill: CREAM };

/**
 * The furnishing screens' icons, in the pack's own colors (owner 2026-12-22:
 * "better svgs/icons more colors"). Drawn on a 24-unit grid; always beside
 * their word or an accessible name, never the only thing that says it.
 */
export const ROOM_ICONS = {
    info: [{ d: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Z', fill: SKY }, { d: 'M12 11v6M12 7h.1', line: DUSK, wide: 2.8 }],
    /** Two pieces in one dashed box. */
    several: [{ d: 'M2.5 2.5h19v19h-19z', line: GOLD, wide: 2, dash: '3.4 2.4' }, { d: 'M6 6.5h5.5V12H6z', fill: SKY }, { d: 'M12.5 12H18v5.5h-5.5z', fill: MINT }],
    done: [{ d: 'm4 12.5 5 5L20 6.5', line: MINT, wide: 3.4 }],
    plan: [{ d: 'M3 3h18v18H3z', fill: DUSK, line: CREAM, wide: 2 }, { d: 'M12 3v6m0 5v7M3 13h5m5 0h8', line: GOLD, wide: 2 }],
    sofa: [{ d: 'M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5V13h-17V7A1.5 1.5 0 0 1 5 5.5Z', fill: '#e9b43f' }, { d: 'M2 11a2.2 2.2 0 0 1 4.4 0v2.5h11.2V11a2.2 2.2 0 0 1 4.4 0v6.5H2Z', fill: GOLD }, { d: 'M4 17.5h2.5V20H4zm13.5 0H20V20h-2.5z', fill: WOOD }],
    view: [{ d: 'M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12Z', fill: CREAM }, { d: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z', fill: '#3d7fd0' }, { d: 'M12 10.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6Z', fill: DUSK }],
    wand: [{ d: 'm3 19 9.5-9.5 2 2L5 21Z', fill: WOOD }, { d: 'm11.5 10.5 2-2 2 2-2 2Z', fill: CREAM }, { d: 'M17 2l1.2 3.3L21.5 6.5l-3.3 1.2L17 11l-1.2-3.3-3.3-1.2 3.3-1.2Z', fill: GOLD }, { d: 'm7 3 .8 2.2L10 6l-2.2.8L7 9l-.8-2.2L4 6l2.2-.8Zm12.5 10 .7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7Z', fill: LILAC }],
    save: [{ d: 'M3.5 3.5H17l3.5 3.5v13.5h-17z', fill: MINT }, { d: 'M7 3.5h8V9H7z', fill: DUSK }, { d: 'M7 13h10v7.5H7z', fill: CREAM }],
    undo: [{ d: 'M8.5 6H15a5.5 5.5 0 0 1 0 11H7', line: SKY, wide: 2.6 }, { d: 'M9.5 1.5 3.5 6l6 4.5Z', fill: SKY }],
    /** Every change since the last save goes back: not a bin, which would be the chosen piece's. */
    revert: [{ d: 'M13.5 6.5H16a5.2 5.2 0 0 1 0 10.4H8', line: CORAL, wide: 2.6 }, { d: 'M8.5 1.5 2.5 6.5l6 5Z', fill: CORAL }, { d: 'M14.5 1.5 8.5 6.5l6 5Z', fill: CORAL }],
    discard: [{ d: 'M5.5 7h13l-1.2 14H6.7Z', fill: CORAL }, { d: 'M4 4.5h5L10 3h4l1 1.5h5V7H4Z', fill: CREAM }, { d: 'M10 10v8m4-8v8', line: '#8c3b30', wide: 1.6 }],
    size: [{ d: 'M2.5 8.5h19v7h-19z', fill: GOLD }, { d: 'M6 8.5v3m3-3v4.5m3-4.5v3m3-3v4.5m3-4.5v3', line: '#7a5a14', wide: 1.4 }],
    kind: [{ d: 'M12 2.5 22 11h-3v10H5V11H2Z', fill: CORAL }, { d: 'M9.5 14h5v7h-5z', fill: CREAM }],
    plant: [{ d: 'M12 20v-9', line: MINT, wide: 2.4 }, { d: 'M12 12.5C5.5 12.5 3 9 3 4.5c6 0 9 3 9 8Zm0 0c0-4.6 3-7 9-7 0 4.5-2.5 7-9 7Z', fill: MINT }, { d: 'M4.5 18.5h15V22h-15z', fill: WOOD }],
    walls: [WALL, { d: 'M2.5 9.5h19m-19 5h19M9 4.5v5m6 0v5M9 14.5v5', line: '#c9a78a', wide: 1.3 }],
    floor: [{ d: 'm12 5 10 6-10 6L2 11Z', fill: WOOD }, { d: 'm7 8 10 6M12 5l10 6-10 6L2 11Zm5 3L7 14', line: '#8a5b30', wide: 1.1 }],
    whole: [WALL],
    window: [WALL, { d: 'M8 8h8v7.5H8z', fill: SKY }, { d: 'M12 8v7.5M8 11.7h8M7.5 7.5h9V16h-9z', line: '#8a7560', wide: 1.2 }],
    door: [WALL, { d: 'M9 8h6v11.5H9z', fill: WOOD }, { d: 'M13.2 13.5h.9v1.5h-.9z', fill: DUSK }],
    arch: [WALL, { d: 'M6 19.5V12a6 6 0 0 1 12 0v7.5Z', fill: DUSK }],
    none: [{ d: 'M2.5 4.5h3v15h-3zm16 0h3v15h-3z', fill: CREAM }, { d: 'M7 5h10M7 19h10', line: CREAM, wide: 1.3, dash: '2 2' }],
    out: [{ d: 'M3 3.5h3.5v17H3z', fill: CREAM }, { d: 'M9 12h8', line: GOLD, wide: 2.6 }, { d: 'M15.5 7 22 12l-6.5 5Z', fill: GOLD }],
    in: [{ d: 'M3 3.5h3.5v17H3z', fill: CREAM }, { d: 'M14 12h8', line: GOLD, wide: 2.6 }, { d: 'M15.5 7 9 12l6.5 5Z', fill: GOLD }],
    /** Through a doorway, to somewhere else. */
    visit: [{ d: 'M9 2.5h12.5v19H9z', fill: CREAM }, { d: 'M12 5.5h6.5v16H12z', fill: DUSK }, { d: 'M1.5 13.5h9', line: GOLD, wide: 2.8 }, { d: 'M9.5 8.5 16.5 13.5l-7 5Z', fill: GOLD }],
    paint: [{ d: 'M3 3h13v6H3z', fill: SKY }, { d: 'M16 5h4v6h-8v3', line: CREAM, wide: 1.8 }, { d: 'M10.2 14h3.6v7.5h-3.6z', fill: WOOD }],
    remove: [{ d: 'M3 3h18v18H3z', fill: DUSK, line: CORAL, wide: 2, dash: '3 2' }, { d: 'm8 8 8 8m0-8-8 8', line: CORAL, wide: 2.4 }],
    shop: [{ d: 'M4 10h16v11H4z', fill: CREAM }, { d: 'M3 3h18l1.5 6a2.9 2.9 0 0 1-5.2 1 3 3 0 0 1-5.3 0 3 3 0 0 1-5.3 0A2.9 2.9 0 0 1 1.5 9Z', fill: CORAL }, { d: 'M8.5 3h3.5v7.9A3 3 0 0 1 6.7 10Zm7 0H21l1.5 6a2.9 2.9 0 0 1-5.2 1Z', fill: '#fff' }, { d: 'M9.5 14h5v7h-5z', fill: WOOD }],
    talk: [{ d: 'M2.5 3.5h19v13h-10L6 21.5v-5H2.5z', fill: CREAM }, { d: 'M7 10h.1M12 10h.1M17 10h.1', line: '#3d7fd0', wide: 2.8 }],
    buy: [{ d: 'M1.5 3.5H5l2.5 12h11l2.5-9H6', line: CREAM, wide: 2 }, { d: 'M7 7.5h13.5l-2 7.3H8.5Z', fill: GOLD }, { d: 'M9.5 18a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4Zm8 0a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4Z', fill: CREAM }],
    track: [{ d: 'M5.5 2.5h13v19L12 16.5l-6.5 5Z', fill: CORAL }, { d: 'm12 5.5 1.3 2.7 3 .4-2.2 2 .6 2.9-2.7-1.4-2.7 1.4.6-2.9-2.2-2 3-.4Z', fill: '#fff' }],
    use: [{ d: 'M9 2.5a1.8 1.8 0 0 1 3.6 0V9l5.8 1.3a2 2 0 0 1 1.6 2.2L19 19l-2 3.5H9.5L4 14.5a1.7 1.7 0 0 1 2.7-2L9 14.5Z', fill: CREAM }, { d: 'M5.5 6.5A5.5 5.5 0 0 1 7 1.8M16 1.8a5.5 5.5 0 0 1 1.5 4.7', line: GOLD, wide: 1.6 }],
    today: [{ d: 'M3 4.5h18V21H3z', fill: CREAM }, { d: 'M3 4.5h18v5H3z', fill: CORAL }, { d: 'M7.5 2.5v4m9-4v4', line: DUSK, wide: 2 }, { d: 'm12 10.8 1.1 2.5 2.7.3-2 1.8.6 2.7-2.4-1.4-2.4 1.4.6-2.7-2-1.8 2.7-.3Z', fill: '#e9b43f' }],
    /** A hammer. */
    craft: [{ d: 'm3 18.5 9-9 2.6 2.6-9 9Z', fill: WOOD }, { d: 'M9.5 7 14 2.5h4.5L22 6l-2.5 1-1 1.5 1 1-3.5 3.5Z', fill: CREAM }],
    song: [{ d: 'M8.5 17V5L19.5 3v12', line: SKY, wide: 2.4 }, { d: 'M6 14.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6Zm11-2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6Z', fill: GOLD }],
    day: [{ d: 'M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z', fill: GOLD }, { d: 'M12 1.5v3m0 15v3M1.5 12h3m15 0h3M4.6 4.6l2.1 2.1m10.6 10.6 2.1 2.1m0-14.8-2.1 2.1M6.7 17.3l-2.1 2.1', line: GOLD, wide: 1.9 }],
    golden: [{ d: 'M5.5 15a6.5 6.5 0 0 1 13 0Z', fill: '#ffab5e' }, { d: 'M12 3v3M3.5 8l2 2m15-2-2 2M1.5 15h21', line: '#ffab5e', wide: 1.9 }, { d: 'M5 18.5h14M8.5 21.5h7', line: CORAL, wide: 1.7 }],
    night: [{ d: 'M15.5 2.5A9.8 9.8 0 1 0 21.5 16 8.5 8.5 0 0 1 15.5 2.5Z', fill: LILAC }, { d: 'm18.5 5 .8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8Z', fill: '#fff' }],
} as const satisfies Record<string, readonly Mark[]>;

export type RoomIconName = keyof typeof ROOM_ICONS;

@Component({
    selector: 'app-room-icon',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true' },
    template: `
        <svg viewBox="0 0 24 24" focusable="false" aria-hidden="true">
            @for (mark of marks(); track $index) {
                <path
                    [attr.d]="mark.d"
                    [attr.fill]="mark.fill ?? 'none'"
                    [attr.stroke]="mark.line ?? null"
                    [attr.stroke-width]="mark.wide ?? null"
                    [attr.stroke-dasharray]="mark.dash ?? null"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    fill-rule="evenodd" />
            }
        </svg>
    `,
    styles: [
        `
            :host { display: inline-flex; flex: none; width: var(--room-icon-size, 14px); height: var(--room-icon-size, 14px); line-height: 1; vertical-align: middle; }
            svg { display: block; width: 100%; height: 100%; }
        `,
    ],
})
export class RoomIconComponent {
    readonly name = input.required<RoomIconName>();
    protected readonly marks = computed<readonly Mark[]>(() => ROOM_ICONS[this.name()]);
}
