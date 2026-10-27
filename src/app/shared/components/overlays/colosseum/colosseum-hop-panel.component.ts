import {
    ChangeDetectionStrategy,
    Component,
    type ElementRef,
    afterRenderEffect,
    computed,
    effect,
    inject,
    signal,
    viewChildren,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGamepadButton } from '@singularity/ngx-ui';
import {
    ColosseumHudStore,
    type HopFighterView,
    type HopMoveView,
    type HopTargetView,
} from '../../../../core/services/colosseum/colosseum-hud.store';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { keyName, padButtonName } from '../../dialog/controls-dialog/controls-labels';
import { colosseumT } from './colosseum-hud.model';

/**
 * Hop-in, solo (doc 64 §3.6, "your side only"): the bell, then the pilot's
 * turns. The bout is paused on this panel; nothing plays until it answers.
 *
 * - **The bell**: the backed side's standing fighters as cards (name, HP),
 *   and "No thanks". Focusing a card marks that fighter on the sand.
 * - **A turn**: the pilot's four moves (PP, and greyed when it cannot use
 *   one); picking a move lists every foe it could go for, nearest in range
 *   first, each saying what choosing it does: strike it (in range), take a
 *   step toward it (out of range), or wait (boxed in). Choosing a target
 *   gives the order. Wait and "Let the AI decide" are always there.
 *
 * Every control is a lib button, so the cursor is the shared gold ring for
 * keyboard, pad and pointer alike; the line under the title names the
 * actual keys or pad buttons for the device in use. B (or Escape) is "Let
 * the AI decide" on a turn, and "No thanks" at the bell (the HUD routes it).
 */
@Component({
    selector: 'app-colosseum-hop-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        @if (store.hop(); as hop) {
            <section class="hop" data-testid="colosseum-hop" role="region" aria-labelledby="colosseum-hop-title" [attr.data-phase]="hop.phase">
                @if (hop.phase === 'claim') {
                    <h2 id="colosseum-hop-title" class="title">{{ t('story.colosseum.hop.bell', { side: backedName() }) }}</h2>
                    <p class="lede">{{ t('story.colosseum.hop.claimLede', { left: hop.left }) }}</p>
                    <p class="keys" data-testid="colosseum-hop-keys">{{ keysLine() }}</p>
                    <div class="grid fighters">
                        @for (f of hop.fighters; track f.id; let i = $index) {
                            <button type="button"
                                #choice
                                libGameBtn variant="card"
                                class="fighter"
                                [attr.data-testid]="'colosseum-hop-fighter-' + i"
                                (focus)="previewClaim(f.id)"
                                (mouseenter)="previewClaim(f.id)"
                                (click)="claim(f.id)">
                                <span class="name">{{ f.label }}</span>
                                <span class="hpbar" aria-hidden="true"><span class="fill" [style.width.%]="share(f)"></span></span>
                                <span class="sub">{{ f.hp }}/{{ f.maxHp }} HP</span>
                            </button>
                        }
                    </div>
                    <div class="foot">
                        <button type="button" libGameBtn variant="secondary" data-testid="colosseum-hop-decline" (click)="claim(null)">{{ t('story.colosseum.hop.decline') }}</button>
                    </div>
                } @else {
                    <div class="head">
                        <h2 id="colosseum-hop-title" class="title">{{ t('story.colosseum.hop.title', { name: hop.pilot.label }) }}</h2>
                        <span class="lede">{{ t('story.colosseum.hop.turn', { n: hop.turn, hp: hop.pilot.hp, max: hop.pilot.maxHp }) }}</span>
                    </div>
                    <p class="keys" data-testid="colosseum-hop-keys">{{ keysLine() }}</p>
                    <div class="order">
                        <div class="grid moves" role="group" [attr.aria-label]="hop.pilot.label">
                            @for (m of hop.moves; track m.move; let i = $index) {
                                <button type="button"
                                    #choice
                                    libGameBtn variant="card"
                                    class="move"
                                    [attr.aria-pressed]="moveIndex() === i"
                                    [attr.aria-disabled]="!m.usable || null"
                                    [attr.data-testid]="'colosseum-hop-move-' + i"
                                    (click)="pickMove(i)">
                                    <span class="name">{{ m.move }}</span>
                                    <span class="sub">{{ moveNote(m) }}</span>
                                </button>
                            }
                        </div>
                        <div class="targets" role="group" [attr.aria-label]="targetsLabel()">
                            @if (move(); as m) {
                                <span class="targets-title">{{ targetsLabel() }}</span>
                                @if (!m.usable) {
                                    <p class="lede">{{ t('story.colosseum.hop.noPp') }}</p>
                                } @else if (m.self) {
                                    <button type="button" #target libGameBtn variant="card" data-testid="colosseum-hop-use" (click)="order(null)">
                                        {{ t('story.colosseum.hop.useSelf', { move: m.move }) }}
                                    </button>
                                } @else {
                                    <div class="target-list">
                                        @for (tg of m.targets; track tg.id; let j = $index) {
                                            <button type="button"
                                                #target
                                                libGameBtn variant="card"
                                                class="target"
                                                [class.out]="tg.reach !== 'hit'"
                                                [attr.data-testid]="'colosseum-hop-target-' + j"
                                                (focus)="previewTarget(m, tg.id)"
                                                (mouseenter)="previewTarget(m, tg.id)"
                                                (click)="order(j)">
                                                <span class="name">{{ tg.label }}</span>
                                                <span class="hpbar foe" aria-hidden="true"><span class="fill" [style.width.%]="share(tg)"></span></span>
                                                <span class="sub">{{ tg.hp }}/{{ tg.maxHp }} HP · {{ reachLabel(tg.reach) }}</span>
                                            </button>
                                        }
                                    </div>
                                }
                            } @else {
                                <p class="lede">{{ t('story.colosseum.hop.pickMove') }}</p>
                            }
                        </div>
                    </div>
                    <div class="foot">
                        <button type="button" libGameBtn variant="secondary" data-testid="colosseum-hop-wait" (click)="wait()">{{ t('story.colosseum.hop.wait') }}</button>
                        <button type="button" libGameBtn variant="secondary" data-testid="colosseum-hop-auto" (click)="auto()">{{ t('story.colosseum.hop.auto') }}</button>
                    </div>
                }
            </section>
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                min-height: 0;
            }
            .hop {
                flex: 1 1 auto;
                min-height: 0;
                display: flex;
                flex-direction: column;
                gap: 8px;
                font-size: calc(7px * var(--ui-font-scale, 1));
                line-height: 1.25;
            }
            .title {
                margin: 0;
                font-weight: normal;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 0.8;
                color: var(--pmd-gold, #f8d030);
            }
            .head {
                display: flex;
                align-items: baseline;
                gap: 18px;
            }
            .lede,
            .keys {
                margin: 0;
            }
            .hop .lib-game-btn[data-variant='card'] {
                padding: var(--lib-game-ring-clearance) 12px;
                gap: 4px;
            }
            .keys {
                color: var(--pmd-info, #9fd3ff);
                font-size: calc(6.5px * var(--ui-font-scale, 1));
            }
            .grid {
                display: grid;
                gap: 10px;
            }
            .fighters {
                flex: 0 1 auto;
                min-height: 0;
                grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
                overflow-y: auto;
                padding: 2px;
            }
            .order {
                flex: 1 1 auto;
                display: grid;
                grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
                gap: 18px;
                min-height: 0;
            }
            .moves {
                grid-template-columns: 1fr 1fr;
                align-content: start;
                min-height: 0;
                overflow-y: auto;
                padding: 2px;
            }
            .targets {
                display: flex;
                flex-direction: column;
                gap: 6px;
                min-height: 0;
            }
            .targets-title {
                color: #c9d4e8;
                font-size: calc(6.5px * var(--ui-font-scale, 1));
            }
            .target-list {
                flex: 1 1 auto;
                min-height: 0;
                display: flex;
                flex-direction: column;
                gap: 6px;
                overflow-y: auto;
                padding: 2px;
            }
            .name {
                font-size: calc(7.5px * var(--ui-font-scale, 1));
                line-height: 1.1;
            }
            .sub {
                font-size: calc(6px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: #c9d4e8;
            }
            .target.out .name {
                color: #d8d8d8;
            }
            .hpbar {
                display: block;
                height: 6px;
                background: #222;
                border: 1px solid #000;
            }
            .hpbar .fill {
                display: block;
                height: 100%;
                background: var(--pmd-ok, #6fd08c);
            }
            .hpbar.foe .fill {
                background: #ff8a7e;
            }
            .foot {
                display: flex;
                gap: 12px;
                flex-wrap: wrap;
            }
        `,
    ],
})
export class ColosseumHopPanelComponent {
    protected readonly store = inject(ColosseumHudStore);
    private readonly trans = inject(TranslationService);
    private readonly device = inject(InputDeviceService);
    protected readonly t = colosseumT(this.trans);

    protected readonly moveIndex = signal<number | null>(null);
    private readonly choices = viewChildren<ElementRef<HTMLElement>>('choice');
    private readonly targets = viewChildren<ElementRef<HTMLElement>>('target');
    /** Bumped when a move is picked, so focus moves on to its first target. */
    private readonly focusTargets = signal(0);

    protected readonly move = computed(() => {
        const hop = this.store.hop();
        const i = this.moveIndex();
        return hop?.phase === 'order' && i !== null ? (hop.moves[i] ?? null) : null;
    });

    protected readonly backedName = computed(() => {
        const side = this.store.watch()?.backed;
        return side ? this.t(`story.colosseum.side.${side}`) : '';
    });

    protected readonly targetsLabel = computed(() => {
        const m = this.move();
        return m ? this.t('story.colosseum.hop.targets', { move: m.move }) : '';
    });

    /** The keys line, for the device in use: the real keys, or the real pad buttons. */
    protected readonly keysLine = computed(() => {
        const pad = this.device.device() === 'gamepad';
        const t = (key: string, params?: object) => this.t(key, params as Record<string, string | number>);
        const claim = this.store.hop()?.phase === 'claim';
        // Touch has no keys to name: the line says what to tap.
        if (this.device.device() === 'touch') return this.t(claim ? 'story.colosseum.hop.tapClaim' : 'story.colosseum.hop.tapOrder');
        // At the bell, back (Esc / B) declines; on an order it hands the turn to the AI.
        // Keys and buttons are named by the controls dialog's own helpers, so
        // the prompt reads exactly as Settings > Controls does, in every language.
        const key = claim ? 'story.colosseum.hop.keysClaim' : 'story.colosseum.hop.keys';
        return pad
            ? this.t(key, {
                  move: this.t('story.colosseum.hop.dpad'),
                  confirm: padButtonName(LibGamepadButton.A, t),
                  back: padButtonName(LibGamepadButton.B, t),
              })
            : this.t(key, { move: this.t('story.colosseum.hop.arrows'), confirm: keyName('enter', t), back: keyName('escape', t) });
    });

    constructor() {
        // A new prompt: forget the last move, and put the cursor on the
        // first choice (the first fighter, or the first usable move).
        let lastKey = '';
        effect(() => {
            const hop = this.store.hop();
            const key = hop ? `${hop.phase}:${hop.turn}` : '';
            if (key === lastKey) return;
            lastKey = key;
            if (hop?.phase === 'order') {
                const first = hop.moves.findIndex(m => m.usable && (m.self || m.targets.length > 0));
                this.moveIndex.set(first >= 0 ? first : null);
                const m = first >= 0 ? hop.moves[first]! : null;
                if (m) this.previewTarget(m, m.targets[0]?.id ?? null);
            } else {
                this.moveIndex.set(null);
                if (hop?.phase === 'claim') this.previewClaim(hop.fighters[0]?.id ?? null);
            }
        });
        let focusedKey = '';
        afterRenderEffect(() => {
            const hop = this.store.hop();
            const key = hop ? `${hop.phase}:${hop.turn}` : '';
            const choices = this.choices();
            if (!hop || key === focusedKey || choices.length === 0) return;
            focusedKey = key;
            const i = hop.phase === 'order' ? (this.moveIndex() ?? 0) : 0;
            choices[i]?.nativeElement.focus({ preventScroll: true });
        });
        let lastFocusTargets = 0;
        afterRenderEffect(() => {
            const bump = this.focusTargets();
            const first = this.targets()[0];
            if (bump === lastFocusTargets || !first) return;
            lastFocusTargets = bump;
            first.nativeElement.focus({ preventScroll: true });
        });
    }

    protected share(f: HopFighterView): number {
        return f.maxHp > 0 ? Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100)) : 0;
    }

    protected reachLabel(reach: HopTargetView['reach']): string {
        return this.t(`story.colosseum.hop.reach.${reach}`);
    }

    protected moveNote(m: HopMoveView): string {
        if (!m.usable) return this.t('story.colosseum.hop.noPp');
        const pp = m.pp !== undefined ? this.t('story.colosseum.hop.pp', { pct: Math.round(m.pp * 100) }) : '';
        const reach = m.self
            ? this.t('story.colosseum.hop.selfMove')
            : this.t(`story.colosseum.hop.reachShort.${m.targets[0]?.reach ?? 'blocked'}`);
        return [pp, reach].filter(Boolean).join(' · ');
    }

    protected previewClaim(id: string | null): void {
        const hop = this.store.hop();
        if (hop?.phase !== 'claim') return;
        this.store.act()?.hopPreview(
            hop.fighters.map(f => ({ id: f.id, kind: 'pick' as const })),
            id,
        );
    }

    protected previewTarget(m: HopMoveView, id: string | null): void {
        this.store.act()?.hopPreview(
            m.targets.map((tg: HopTargetView) => ({ id: tg.id, kind: tg.reach })),
            id,
        );
    }

    protected pickMove(i: number): void {
        const hop = this.store.hop();
        if (hop?.phase !== 'order') return;
        const m = hop.moves[i];
        if (!m?.usable) return;
        this.moveIndex.set(i);
        this.previewTarget(m, m.targets[0]?.id ?? null);
        this.focusTargets.update(n => n + 1);
    }

    protected claim(id: string | null): void {
        this.store.act()?.hopClaim(id);
    }

    protected order(target: number | null): void {
        const i = this.moveIndex();
        if (i === null) return;
        this.store.act()?.hopOrder({ move: i, target });
    }

    protected wait(): void {
        this.store.act()?.hopOrder('wait');
    }

    protected auto(): void {
        this.store.act()?.hopOrder('auto');
    }
}
