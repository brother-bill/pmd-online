import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * The dungeon HUD's drawn icons (owner 2026-11-03: "The emojis used too are
 * too ugly"). One small inline SVG per name, drawn on a 16-unit grid in
 * `currentColor`, so an icon takes the colour of the words beside it and
 * stays crisp at every UI size. Always decorative (`aria-hidden`): the HUD
 * never lets an icon carry a meaning its words do not (WCAG 1.4.1).
 */
export const HUD_ICON_PATHS = {
    // Two footprints, offset: on the move, nothing near.
    explore:
        'M4 2.5c1.2 0 2 1.3 2 3s-.8 3.5-2 3.5S2 7.2 2 5.5s.8-3 2-3Zm-.9 7.3h1.8l.3 1.6c.1.9-.5 1.6-1.2 1.6s-1.3-.7-1.2-1.6l.3-1.6ZM11.5 4c1.2 0 2 1.3 2 3s-.8 3.5-2 3.5-2-1.8-2-3.5.8-3 2-3Zm-.9 7.3h1.8l.3 1.6c.1.9-.5 1.6-1.2 1.6s-1.3-.7-1.2-1.6l.3-1.6Z',
    // Crossed blades: an enemy within reach.
    combat:
        'M2 2h2.6l5.1 5.1-1.3 1.3L3.3 3.3 2 2Zm12 0v2.6L8.9 9.7l1.4 1.4 1-1 1.4 1.4-1 1 1.6 1.6-1.3 1.3-1.6-1.6-1 1-1.4-1.4 1-1L7.6 11 2.4 16H2v-.4L7 10.4l-1.1-1.1-1 1-1.4-1.4 1-1L4 7.3 11.4 2H14ZM2.5 12.6l1.4 1.4L2.7 15.2 1.3 13.8l1.2-1.2Z',
    // A fallen body: a cross in a ring.
    down: 'M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Zm0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9ZM6.1 5l1.9 1.9L9.9 5l1.1 1.1L9.1 8l1.9 1.9-1.1 1.1L8 9.1 6.1 11 5 9.9 6.9 8 5 6.1 6.1 5Z',
    // The Status panel: a lowercase i in a ring.
    status: 'M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Zm0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9ZM7 7h2v4.5H7V7Zm0-2.5h2v1.8H7V4.5Z',
    // The online party: two heads.
    coop: 'M5.5 3a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Zm5.5 1a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM1 13.5C1 11 3 9 5.5 9S10 11 10 13.5V14H1v-.5Zm10-4c2.2 0 4 1.8 4 4v.5h-4v-.5c0-1.4-.4-2.8-1.2-3.8.4-.1.8-.2 1.2-.2Z',
    // The floor host's crown.
    crown: 'M1.5 4.5 5 7.5 8 2.5l3 5 3.5-3-1.5 8.5H3L1.5 4.5ZM3.5 14h9v1.5h-9V14Z',
    // Waiting on an acknowledgement: two arcs.
    sync: 'M8 2a6 6 0 0 1 5.6 3.8L15 4.5V9h-4.5l1.6-1.6A4 4 0 0 0 4.3 6.5L2.4 5.8A6 6 0 0 1 8 2Zm-7 5h4.5L3.9 8.6a4 4 0 0 0 7.8.9l1.9.7A6 6 0 0 1 2.4 10.2L1 11.5V7Z',
    // Trouble: a triangle with a bar.
    warn: 'M8 1.5 15.5 14.5h-15L8 1.5Zm0 3.8L3.9 12.5h8.2L8 5.3ZM7.1 7h1.8v3H7.1V7Zm0 3.8h1.8v1.4H7.1v-1.4Z',
    // The bag: a satchel with a flap.
    bag: 'M5.5 2.5h5L11.5 5H14l-1 9.5H3L2 5h2.5l1-2.5ZM6.3 4.2 6 5h4l-.3-.8H6.3ZM3.9 6.7l.7 6.1h6.8l.7-6.1H3.9ZM6 8h4v1.6H6V8Z',
    // The menu: three dots.
    menu: 'M2 6.5h3v3H2v-3Zm4.5 0h3v3h-3v-3Zm4.5 0h3v3h-3v-3Z',
    // Face in place: a ring with four ticks and a centre.
    face: 'M7.2 1h1.6v2.1a5 5 0 0 1 4.1 4.1H15v1.6h-2.1a5 5 0 0 1-4.1 4.1V15H7.2v-2.1a5 5 0 0 1-4.1-4.1H1V7.2h2.1a5 5 0 0 1 4.1-4.1V1ZM8 4.7a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6Zm0 2a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6Z',
    // The on-screen keyboard: a key grid.
    keyboard:
        'M1 4h14v9H1V4Zm1.6 1.6v5.8h10.8V5.6H2.6ZM3.6 6.6h1.6v1.4H3.6V6.6Zm2.6 0h1.6v1.4H6.2V6.6Zm2.6 0h1.6v1.4H8.8V6.6Zm2.6 0H13v1.4h-1.6V6.6ZM5 9.2h6v1.3H5V9.2Z',
    // Send: an arrow head.
    send: 'M1.5 2 15 8 1.5 14l1.8-5.2L9 8 3.3 7.2 1.5 2Z',
    // Quick Chat: a speech balloon with lines.
    chat: 'M2 2.5h12v8.5H7.2L3.5 14v-3H2V2.5Zm1.6 1.6v5.3h1.5v1.4l1.6-1.4h5.7V4.1H3.6ZM5 5.5h6v1.3H5V5.5Zm0 2h4v1.3H5V7.5Z',
    // Quick Chat beside the log: the balloon with a bolt in it.
    'quick-chat': 'M1.5 1.5h13v10H8L4 15v-3.5H1.5v-10Zm1.6 1.6v6.8h2.5v1.6l1.8-1.6h5.5V3.1H3.1ZM8.9 3.7 5.4 7h2.1L6.9 9.4 10.6 6H8.4l.5-2.3Z',
    // The dungeon's log: a page with lines of text.
    log: 'M2.5 1h11v14h-11V1Zm1.6 1.6v10.8h7.8V2.6H4.1ZM5.3 4.2h5.4v1.4H5.3V4.2Zm0 2.7h5.4v1.4H5.3V6.9Zm0 2.7h3.6V11H5.3V9.6Z',
    // Something is left out: a funnel.
    filter: 'M1.5 2h13v2.2L9.6 9v5.5L6.4 12V9L1.5 4.2V2Z',
    // Folds: a chevron each way.
    'chevron-down': 'M2.6 5 8 10.4 13.4 5 14.8 6.4 8 13.2 1.2 6.4 2.6 5Z',
    'chevron-up': 'M8 2.8 14.8 9.6 13.4 11 8 5.6 2.6 11 1.2 9.6 8 2.8Z',
    // Move a panel: a cross of four arrows.
    move: 'M8 1 10.6 3.6 9.5 4.7 8.8 4v3.2H12l-.7-.7 1.1-1.1L15 8l-2.6 2.6-1.1-1.1.7-.7H8.8V12l.7-.7 1.1 1.1L8 15l-2.6-2.6 1.1-1.1.7.7V8.8H4l.7.7-1.1 1.1L1 8l2.6-2.6 1.1 1.1-.7.7h3.2V4l-.7.7-1.1-1.1L8 1Z',
    // Resize a panel from its top-right corner: two arrow heads on the diagonal.
    resize: 'M9 2h5v5l-1.8-1.8-3.4 3.4-1.4-1.4 3.4-3.4L9 2ZM7 14H2V9l1.8 1.8 3.4-3.4 1.4 1.4-3.4 3.4L7 14Z',
    // The party panel's collapse tab (sidenav-style): in toward the edge, out.
    'chevron-left': 'M11 2.6 5.6 8l5.4 5.4-1.4 1.4L2.8 8l6.8-6.8L11 2.6Z',
    'chevron-right': 'M5 2.6 6.4 1.2 13.2 8l-6.8 6.8L5 13.4 10.4 8 5 2.6Z',
    // Linked moves: two links.
    link: 'M6.2 4.5h2.4v1.6H6.2a1.9 1.9 0 0 0 0 3.8h2.4v1.6H6.2a3.5 3.5 0 0 1 0-7Zm3.6 0a3.5 3.5 0 0 1 0 7H7.4V9.9h2.4a1.9 1.9 0 0 0 0-3.8H7.4V4.5h2.4ZM5.5 7.2h5v1.6h-5V7.2Z',
    // More moves: a wheel of four.
    wheel: 'M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Zm0 1.8A4.7 4.7 0 0 0 3.4 7.2H6.2a2 2 0 0 1 1-1V3.3H8Zm.8 0v2.9a2 2 0 0 1 1 1h2.8A4.7 4.7 0 0 0 8.8 3.3ZM3.4 8.8a4.7 4.7 0 0 0 3.8 3.9V9.8a2 2 0 0 1-1-1H3.4Zm6.4 0a2 2 0 0 1-1 1v2.9a4.7 4.7 0 0 0 3.8-3.9H9.8Z',
    // A teammate's chat, audible: a speaker with a wave.
    speaker: 'M2 6h3l4-3.5v11L5 10H2V6Zm9.2-.8a4 4 0 0 1 0 5.6l-1.1-1.1a2.4 2.4 0 0 0 0-3.4l1.1-1.1Zm1.9-1.9a6.7 6.7 0 0 1 0 9.4l-1.1-1.1a5.1 5.1 0 0 0 0-7.2l1.1-1.1Z',
    // …and muted: the speaker with a cross.
    muted: 'M2 6h3l4-3.5v11L5 10H2V6Zm9.1-.7 1.6 1.6 1.6-1.6 1.1 1.1L13.8 8l1.6 1.6-1.1 1.1-1.6-1.6-1.6 1.6-1.1-1.1L11.6 8 10 6.4l1.1-1.1Z',
    // The floor's weather, one drawing a sky (weatherIcon picks it; the
    // chip's word is what says which weather it is).
    // Sunny: a sun disc with rays.
    weather:
        'M7.2 1h1.6v2.2H7.2V1Zm0 11.8h1.6V15H7.2v-2.2ZM1 7.2h2.2v1.6H1V7.2Zm11.8 0H15v1.6h-2.2V7.2ZM8 4.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7ZM3 2l1.6 1.6-1.1 1.1L1.9 3.1 3 2Zm8.4 9.4 1.6 1.6-1.1 1.1-1.6-1.6 1.1-1.1ZM13 2l1.1 1.1-1.6 1.6-1.1-1.1L13 2ZM3.5 11.3l1.1 1.1L3 14l-1.1-1.1 1.6-1.6Z',
    // Cloudy: a cloud.
    'weather-cloud': 'M4.5 13a3.5 3.5 0 0 1-.6-6.95A4.5 4.5 0 0 1 12.6 6.6 3.2 3.2 0 0 1 12 13H4.5Z',
    // Rain: a cloud with three slanted drops under it.
    'weather-rain':
        'M4.5 9a3 3 0 0 1-.5-5.96A4 4 0 0 1 11.7 3.5 2.8 2.8 0 0 1 11.5 9h-7Zm0 1.5h1.4l-1 3.5H3.5l1-3.5Zm3.3 0h1.4l-1 3.5H6.8l1-3.5Zm3.3 0h1.4l-1 3.5H10.1l1-3.5Z',
    // Hail and snow: a cloud with stones falling.
    'weather-hail':
        'M4.5 9a3 3 0 0 1-.5-5.96A4 4 0 0 1 11.7 3.5 2.8 2.8 0 0 1 11.5 9h-7ZM4 10.5h2v2H4v-2Zm3.5 1.5h2v2h-2v-2Zm3.5-1.5h2v2h-2v-2Z',
    // Sandstorm: swept streaks with grains between them.
    'weather-sand':
        'M1 3h10v1.6H1V3Zm12 0h1.6v1.6H13V3ZM4 7.2h11v1.6H4V7.2ZM1 7.2h1.6v1.6H1V7.2Zm1 4.2h9V13H2v-1.6Zm11 0h1.6V13H13v-1.6Z',
    // Fog: three level bands.
    'weather-fog': 'M2 3.5h12v1.6H2V3.5Zm-1 3.7h14v1.6H1V7.2Zm1 3.7h12v1.6H2v-1.6Z',
    // The 3D views' buttons: turn it either way, nearer, farther, the whole of it again.
    'turn-left': 'M8 2.5a5.5 5.5 0 1 1-5.3 4h1.9A3.7 3.7 0 1 0 8 4.3V7L4 3.7 8 .4v2.1Z',
    'turn-right': 'M8 2.5a5.5 5.5 0 1 0 5.3 4h-1.9A3.7 3.7 0 1 1 8 4.3V7l4-3.3L8 .4v2.1Z',
    // The camera taken round, where 'turn-left' turns a thing: a camera under the way it goes.
    'camera-left': 'M1 4.2 4.6.8v2.4h9.6v2H4.6v2.4L1 4.2ZM2 9h2.6l1-1.4h4.8l1 1.4H14v6H2V9Zm6 1a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
    'camera-right': 'M15 4.2 11.4.8v2.4H1.8v2h9.6v2.4L15 4.2ZM2 9h2.6l1-1.4h4.8l1 1.4H14v6H2V9Zm6 1a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
    'zoom-in':
        'M6.8 1.5a5.3 5.3 0 0 1 4.2 8.5l3.7 3.7-1.2 1.2-3.7-3.7A5.3 5.3 0 1 1 6.8 1.5Zm0 1.7a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2ZM6 4.7h1.6V6h1.3v1.6H7.6v1.3H6V7.6H4.7V6H6V4.7Z',
    'zoom-out':
        'M6.8 1.5a5.3 5.3 0 0 1 4.2 8.5l3.7 3.7-1.2 1.2-3.7-3.7A5.3 5.3 0 1 1 6.8 1.5Zm0 1.7a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2ZM4.7 6h4.2v1.6H4.7V6Z',
    // The song at home: two notes under one beam.
    song: 'M5 2.5 14 1v10.2a2.3 2.3 0 1 1-1.8-2.2V5.1L6.8 6v7a2.3 2.3 0 1 1-1.8-2.2V2.5Z',
    // Put this away.
    close: 'M3.3 2 8 6.7 12.7 2 14 3.3 9.3 8l4.7 4.7-1.3 1.3L8 9.3 3.3 14 2 12.7 6.7 8 2 3.3 3.3 2Z',
    whole: 'M2 2h4.5v1.7H3.7v2.8H2V2Zm7.5 0H14v4.5h-1.7V3.7H9.5V2ZM2 9.5h1.7v2.8h2.8V14H2V9.5Zm10.3 0H14V14H9.5v-1.7h2.8V9.5Z',
    // Guild night's fishing: a fish, its eye cut out.
    fish: 'M1 8c1.7-2.9 4-4.3 6.4-4.3 2 0 3.6 1 4.7 2.5L15 3.9v8.2l-2.9-2.3c-1.1 1.5-2.7 2.5-4.7 2.5C5 12.3 2.7 10.9 1 8Zm3.9-1.9a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z',
    // Moving a piece of furniture: across the view, up and down off the floor, and back.
    bookmark: 'M3.5 1.5h9v13L8 11.2l-4.5 3.3v-13Z',
    'arrow-left': 'M1.5 8 7 2.5l1.3 1.3L5 7.1h9.5v1.8H5l3.3 3.3L7 13.5 1.5 8Z',
    'arrow-right': 'M14.5 8 9 2.5 7.7 3.8 11 7.1H1.5v1.8H11l-3.3 3.3L9 13.5 14.5 8Z',
    'arrow-up': 'M8 1.5 13.5 7l-1.3 1.3L8.9 5v9.5H7.1V5L3.8 8.3 2.5 7 8 1.5Z',
    'arrow-down': 'M8 14.5 2.5 9l1.3-1.3L7.1 11V1.5h1.8V11l3.3-3.3L13.5 9 8 14.5Z',
    raise: 'M8 .8 12.5 5.3l-1.2 1.2L8.9 4.1v6.7H7.1V4.1L4.7 6.5 3.5 5.3 8 .8ZM2.5 13h11v1.8h-11V13Z',
    lower: 'M8 11.5 3.5 7 4.7 5.8l2.4 2.4V1.5h1.8v6.7l2.4-2.4L12.5 7 8 11.5ZM2.5 13h11v1.8h-11V13Z',
    undo: 'M6 2 1.5 6 6 10V7.2h3.5a2.4 2.4 0 0 1 0 4.8H5v1.8h4.5a4.2 4.2 0 0 0 0-8.4H6V2Z',
    // Sell the whole pile: a coin over a stack of them.
    'sell-all':
        'M8 .8a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7ZM7.3 2.6v3.4h1.4V2.6H7.3ZM2.5 9h11a1 1 0 0 1 0 2h-11a1 1 0 0 1 0-2Zm0 2.7h11a1 1 0 0 1 0 2h-11a1 1 0 0 1 0-2ZM2.5 14.4h11a.8.8 0 0 1 0 1.6h-11a.8.8 0 0 1 0-1.6Z',
    check: 'M6.3 12.8 1.7 8.2l1.4-1.4 3.2 3.2 6.6-6.6 1.4 1.4-8 8Z',
} as const;

export type HudIconName = keyof typeof HUD_ICON_PATHS;

@Component({
    selector: 'app-hud-icon',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true', class: 'hud-icon' },
    template: `
        <svg viewBox="0 0 16 16" focusable="false" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" [attr.d]="path()" /></svg>
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                flex: none;
                width: var(--hud-icon-size, 1em);
                height: var(--hud-icon-size, 1em);
                line-height: 1;
            }

            svg {
                display: block;
                width: 100%;
                height: 100%;
            }
        `,
    ],
})
export class HudIconComponent {
    readonly name = input.required<HudIconName>();
    protected readonly path = computed(() => HUD_ICON_PATHS[this.name()]);
}
