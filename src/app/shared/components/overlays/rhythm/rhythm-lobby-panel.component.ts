import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    afterNextRender,
    computed,
    inject,
    input,
    output,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import type { RhythmLobby, RhythmLobbyMember, RhythmRoomRun } from '../../../../core/services/rhythm/rhythm-session.service';
import type { RhythmPhase } from '../../../../core/services/rhythm/rhythm.service';
import type { RhythmSyncNotice } from './rhythm-overlay.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * What the lobby panel is showing.
 *
 * - `choose`: the star's choices, before anything is loaded (`RhythmService.choose`).
 * - `open`: we are a member of a lobby that has not started.
 * - `started`: the lobby's song started while we were not ready — or the
 *   room's song was already playing when we asked — and we are not in it.
 * - `full`: the lobby had no seat for us.
 * - `incompatible`: the lobby is dancing to a different version of the chart.
 * - `closed`: the lobby ended before anybody started it.
 */
export type RhythmLobbyMode = 'choose' | 'open' | 'started' | 'full' | 'incompatible' | 'closed';

/** A press on the panel. The overlay owns what each one does. */
export type RhythmLobbyAction = 'open' | 'join-lobby' | 'join-song' | 'ready' | 'start' | 'alone' | 'leave';

/** One member row, every string already resolved. */
export interface RhythmLobbyMemberView {
    peerId: string;
    self: boolean;
    host: boolean;
    ready: boolean;
    name: string;
}

/** Everything the panel draws, as the overlay hands it over. */
export interface RhythmLobbyView {
    mode: RhythmLobbyMode;
    /** `choose`: what the room is advertising — nothing, a lobby or a song under way. */
    offer: 'none' | 'lobby' | 'song';
    /** The lobby's (or the advertised lobby's) host, already named. */
    hostName: string;
    members: readonly RhythmLobbyMemberView[];
    capacity: number;
    /** Our own Ready — the Ready button's `aria-pressed`. */
    ready: boolean;
    /** We host this lobby: Start is ours. */
    host: boolean;
    /** Whole seconds to the all-ready start, or null while somebody is not ready. */
    countdown: number | null;
}

/** Which mode the overlay's state puts the panel in, or null for no panel. */
export function lobbyMode(
    phase: RhythmPhase,
    notice: RhythmSyncNotice,
    lobby: RhythmLobby | null,
): RhythmLobbyMode | null {
    if (phase === 'choose') return 'choose';
    if (phase !== 'lobby') return null;
    switch (notice) {
        case 'refused-full':
            return 'full';
        case 'refused-chart':
            return 'incompatible';
        case 'lobby-started':
            return 'started';
        default:
            return lobby && lobby.state !== 'cancelled' ? 'open' : 'closed';
    }
}

/** What the star can offer from the room's advertised run. */
export function lobbyOffer(room: RhythmRoomRun | null): RhythmLobbyView['offer'] {
    if (!room) return 'none';
    return room.phase === 'lobby' ? 'lobby' : 'song';
}

/** The members in list order: ours first, then by peer id — never by name or by readiness, so no row moves. */
export function orderLobbyMembers(members: readonly RhythmLobbyMember[]): RhythmLobbyMember[] {
    return [...members].sort((a, b) => {
        if (a.self !== b.self) return a.self ? -1 : 1;
        return a.peerId < b.peerId ? -1 : a.peerId > b.peerId ? 1 : 0;
    });
}

/**
 * What changed in a lobby's membership between two looks: who arrived, who
 * pressed Ready, who went. Our own row is never in it — our Ready is the
 * button's `aria-pressed`, which says it already.
 */
export function lobbyMemberChanges(
    before: ReadonlyMap<string, RhythmLobbyMember>,
    members: readonly RhythmLobbyMember[],
): { joined: RhythmLobbyMember[]; ready: RhythmLobbyMember[]; left: RhythmLobbyMember[] } {
    const joined: RhythmLobbyMember[] = [];
    const ready: RhythmLobbyMember[] = [];
    const present = new Set<string>();
    for (const member of members) {
        if (member.self) continue;
        present.add(member.peerId);
        const was = before.get(member.peerId);
        if (!was) joined.push(member);
        else if (!was.ready && member.ready) ready.push(member);
    }
    const left = [...before.values()].filter(member => !present.has(member.peerId));
    return { joined, ready, left };
}

/**
 * The Stadium's lobby panel (doc 26 §10.6): the star's choices, the lobby's
 * members and their Ready, the host's Start, the all-ready countdown, and the
 * ways out of each refusal.
 *
 * Presentational only, like `RhythmPartyPanelComponent` and for the same
 * reason — the overlay's 12 kB style budget. The overlay owns the state, the
 * pad claim (its `.panel` wrapper is the claim's element), Escape, and the ONE
 * live region; this draws the view it is handed and emits a `RhythmLobbyAction`
 * per press. Every control is a real `<button>`, so a keyboard, the pad's
 * focus walk (`DialogService.claimInput`) and a finger all press the same set.
 *
 * Focus moves ONCE, to the first control, when the panel appears — which is
 * always the player's own doing (the star, a choice, a refusal answering it).
 * A mode change while it is up (the song starting without us, the lobby
 * closing) is somebody else's doing, and leaves focus alone.
 *
 * State is text, never colour alone: each member reads "Ready" or "Not
 * ready", the host is tagged "Host", and our own Ready is `aria-pressed`.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-rhythm-lobby-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[attr.data-mode]': 'view().mode' },
    template: `
        <section class="lobby" aria-labelledby="rh-lobby-title">
            <h2 class="title" id="rh-lobby-title">{{ t(titleKey()) }}</h2>
            @switch (view().mode) {
                @case ('choose') {
                    <p class="line">{{ t('story.rhythm.lobby.chooseBody') }}</p>
                }
                @case ('open') {
                    <p class="line">
                        {{ t('story.rhythm.lobby.count', { count: view().members.length, capacity: view().capacity }) }}
                    </p>
                    <ul class="members">
                        @for (member of view().members; track member.peerId) {
                            <li class="member" [class.self]="member.self" [class.ready]="member.ready">
                                <span class="name">{{ member.name }}</span>
                                @if (member.host) {
                                    <span class="tag">{{ t('story.rhythm.lobby.host') }}</span>
                                }
                                <span class="state">{{
                                    t(member.ready ? 'story.rhythm.lobby.statusReady' : 'story.rhythm.lobby.statusWaiting')
                                }}</span>
                            </li>
                        }
                    </ul>
                    @if (view().countdown; as sec) {
                        <!-- Not a live region: it changes every second. The
                             overlay's region says "Starting in 3" once. -->
                        <p class="line countdown">{{ t('story.rhythm.lobby.countdown', { sec }) }}</p>
                    } @else {
                        <p class="line dim">{{ t('story.rhythm.lobby.readyHint') }}</p>
                    }
                }
                @case ('started') {
                    <p class="line">{{ t('story.rhythm.lobby.started') }}</p>
                }
                @case ('full') {
                    <p class="line warn">{{ t('story.rhythm.lobby.full') }}</p>
                }
                @case ('incompatible') {
                    <p class="line warn">{{ t('story.rhythm.lobby.incompatible') }}</p>
                }
                @case ('closed') {
                    <p class="line">{{ t('story.rhythm.lobby.closed') }}</p>
                }
            }
            <div class="controls">
                @switch (view().mode) {
                    @case ('choose') {
                        @switch (view().offer) {
                            @case ('lobby') {
                                <button type="button" libGameBtn class="action" (click)="act.emit('join-lobby')">
                                    {{ t('story.rhythm.lobby.joinLobby', { name: view().hostName }) }}
                                </button>
                            }
                            @case ('song') {
                                <button type="button" libGameBtn class="action" (click)="act.emit('join-song')">
                                    {{ t('story.rhythm.lobby.joinSong') }}
                                </button>
                            }
                            @default {
                                <button type="button" libGameBtn class="action" (click)="act.emit('open')">
                                    {{ t('story.rhythm.lobby.open') }}
                                </button>
                            }
                        }
                    }
                    @case ('open') {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [class.lib-game-btn[data-variant='primary']]="view().ready"
                            [attr.aria-pressed]="view().ready"
                            (click)="act.emit('ready')"
                        >
                            {{ t('story.rhythm.lobby.ready') }}
                        </button>
                        @if (view().host) {
                            <button type="button" libGameBtn variant="secondary" class="action" (click)="act.emit('start')">
                                {{ t('story.rhythm.lobby.start') }}
                            </button>
                        }
                    }
                    @case ('started') {
                        <button type="button" libGameBtn class="action" (click)="act.emit('join-song')">
                            {{ t('story.rhythm.lobby.joinSong') }}
                        </button>
                    }
                    @case ('closed') {
                        <button type="button" libGameBtn variant="secondary" class="action" (click)="act.emit('open')">
                            {{ t('story.rhythm.lobby.open') }}
                        </button>
                    }
                }
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [class.lib-game-btn[data-variant='primary']]="view().mode === 'full' || view().mode === 'incompatible'"
                    (click)="act.emit('alone')"
                >
                    {{ t('story.rhythm.lobby.alone') }}
                </button>
                <button type="button" libGameBtn variant="secondary" class="action" (click)="act.emit('leave')">
                    {{ t('story.rhythm.ui.leave') }}
                </button>
            </div>
        </section>
    `,
    styles: [
        `
            /* Design space, inside the overlay's .panel (which wears the
               dialog chrome and is the pad claim's element). Font sizes x
               --ui-font-scale, never vh/vw; --rh-* are the overlay's. */
            :host {
                display: block;
            }
            .title {
                margin: 0 0 10px;
                font-size: calc(18px * var(--ui-font-scale, 1));
                font-weight: normal;
            }
            .line {
                margin: 0 0 10px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }
            .dim {
                color: var(--rh-ink-dim, #dfe4f2);
            }
            .warn {
                color: var(--pmd-warn);
            }
            .members {
                display: flex;
                flex-direction: column;
                gap: 4px;
                margin: 0 0 10px;
                padding: 0;
                list-style: none;
                text-align: left;
            }
            .member {
                display: flex;
                align-items: baseline;
                gap: 10px;
                padding: 4px 10px;
                border-left: 3px solid transparent;
                background: rgba(255, 255, 255, 0.07);
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            .member.self {
                border-left-color: var(--pmd-gold, #ffd76a);
            }
            .name {
                flex: 1 1 auto;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .tag {
                color: var(--pmd-gold, #ffd76a);
            }
            /* The word carries it; the colour is trim. */
            .state {
                flex: 0 0 auto;
                color: var(--pmd-info);
            }
            .member.ready .state {
                color: var(--pmd-ok);
            }
            .countdown {
                color: var(--pmd-gold, #ffd76a);
                animation: rh-lobby-pulse 1s ease-in-out infinite;
            }
            @keyframes rh-lobby-pulse {
                50% {
                    opacity: 0.6;
                }
            }
            :host-context(.reduced) .countdown {
                animation: none;
            }
            @media (prefers-reduced-motion: reduce) {
                .countdown {
                    animation: none;
                }
            }
            .controls {
                display: flex;
                flex-wrap: wrap;
                gap: 12px;
                justify-content: center;
            }
            /* The overlay's .action: 56 design px is a 24px target (2.5.8)
               at the magnification floor. */
            .action {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
                padding: 8px 16px;
                min-width: 56px;
                min-height: 56px;
                touch-action: manipulation;
            }
        `,
    ],
})
export class RhythmLobbyPanelComponent {
    private readonly trans = inject(TranslationService);

    readonly view = input.required<RhythmLobbyView>();
    readonly act = output<RhythmLobbyAction>();

    protected readonly titleKey = computed(() =>
        this.view().mode === 'choose' ? 'story.rhythm.lobby.chooseTitle' : 'story.rhythm.lobby.title',
    );

    constructor() {
        // The panel's first control takes focus as the panel appears, and
        // never again — see the class doc.
        const host = inject<ElementRef<HTMLElement>>(ElementRef);
        afterNextRender(() => host.nativeElement.querySelector<HTMLButtonElement>('button')?.focus());
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return this.trans.instant(key, params);
    }
}
