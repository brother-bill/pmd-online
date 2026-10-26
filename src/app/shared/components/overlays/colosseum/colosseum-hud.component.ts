import {
    ChangeDetectionStrategy,
    Component,
    type ElementRef,
    afterRenderEffect,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../config/balance.config';
import { ColosseumRunService } from '../../../../core/services/colosseum/colosseum-run.service';
import { ColosseumHudStore } from '../../../../core/services/colosseum/colosseum-hud.store';
import { FINALE_BOUT, gateOpenToday, piecePrice, stakeLimits } from '../../../lib/colosseum/colosseum-run';
import type { ColosseumSide, KitPiece } from '../../../lib/colosseum/colosseum-types';
import type { ColosseumSettled } from '../../../lib/colosseum/colosseum-receipt';
import { affixLines, kitTotalLines, quickBuyIns, scoutSide, type KitLine } from './colosseum-hud.model';

/**
 * Marowak's Colosseum overlay (doc 64 §1.2, phase 1): DOM over the arena,
 * in DESIGN space (inside `.overlay-wrapper`: raw 1920×1080 px, font sizes
 * times `--ui-font-scale`), owning its own visibility like the café's HUD.
 *
 * - **Top bar**: the venue and the bout, the purse, carried Poké, Leave.
 * - **Panel** (bottom, while not watching): the run's current step — the
 *   buy-in, the bet (scouting both sides, the opening line as multiples,
 *   the stake, what the kit adds on the backed side), Spoils, Kecleon's
 *   stall, the Finale's offer, the run's end.
 * - **Scoreboard** (top, while a bout plays): standing and summed HP per
 *   side, the turn against its limit, the speed (1×/2×/3×).
 * - **Result card** after a settle, with Continue.
 *
 * WCAG 2.2 AA: every control is a real button or range input with an
 * accessible name; each choice (a side, an amount, a speed, a kit slot) is a toggle button with `aria-pressed`; a side is never named
 * by colour alone (Red and Blue are words on every card); the settle and
 * refusals are announced in a polite live region; each new step moves
 * focus to its primary control.
 */
@Component({
    selector: 'app-colosseum-hud',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (store.active()) {
            <div class="hud" data-testid="colosseum-hud">
                <header class="topbar strip">
                    <span class="venue">{{ t('story.colosseum.venue') }}</span>
                    @if (boutLabel(); as label) {
                        <span class="chip" data-testid="colosseum-bout">{{ label }}</span>
                    }
                    <span class="spacer"></span>
                    @if (receipt(); as r) {
                        @if (!r.paid) {
                            <span class="money" data-testid="colosseum-purse">
                                {{ t('story.colosseum.purse', { amount: fmt(r.run.purse) }) }}
                            </span>
                        }
                    }
                    <span class="money carried" data-testid="colosseum-carried">
                        {{ t('story.colosseum.carried', { amount: fmt(run.money()) }) }}
                    </span>
                    @if (store.stage() !== 'watching') {
                        <button
                            type="button"
                            class="pmd-button"
                            data-testid="colosseum-leave"
                            [disabled]="store.busy()"
                            (click)="leave()">
                            {{ t('story.colosseum.leave') }}
                        </button>
                    }
                </header>

                @if (store.stage() === 'watching' && store.watch(); as w) {
                    <section class="scoreboard strip" data-testid="colosseum-scoreboard" [attr.aria-label]="w.title">
                        <div class="side red">
                            <span class="side-name">{{ t('story.colosseum.side.red') }}{{ w.backed === 'red' ? ' ★' : '' }}</span>
                            <span class="count">{{ t('story.colosseum.standing', { n: w.red.standing, total: w.red.total }) }}</span>
                            <span class="bar" role="img" [attr.aria-label]="hpLabel('red', w.red.hp, w.red.maxHp)">
                                <span class="fill" [style.width.%]="share(w.red.hp, w.red.maxHp)"></span>
                            </span>
                        </div>
                        <div class="centre">
                            <span class="title">{{ w.title }}</span>
                            <span class="turn" data-testid="colosseum-turn">
                                {{ t('story.colosseum.turn', { n: w.turn, limit: w.turnLimit }) }}
                            </span>
                            <div class="speeds" role="group" [attr.aria-label]="t('story.colosseum.speed.label')">
                                @for (s of speeds; track s) {
                                    <button
                                        type="button"
                                        class="pmd-button speed"
                                        [attr.aria-pressed]="w.speed === s"
                                        [attr.data-testid]="'colosseum-speed-' + s"
                                        (click)="setSpeed(s)">
                                        {{ t('story.colosseum.speed.x', { n: s }) }}
                                    </button>
                                }
                            </div>
                        </div>
                        <div class="side blue">
                            <span class="side-name">{{ w.backed === 'blue' ? '★ ' : '' }}{{ t('story.colosseum.side.blue') }}</span>
                            <span class="count">{{ t('story.colosseum.standing', { n: w.blue.standing, total: w.blue.total }) }}</span>
                            <span class="bar" role="img" [attr.aria-label]="hpLabel('blue', w.blue.hp, w.blue.maxHp)">
                                <span class="fill" [style.width.%]="share(w.blue.hp, w.blue.maxHp)"></span>
                            </span>
                        </div>
                    </section>
                }

                @if (store.stage() === 'settled' && store.settled(); as s) {
                    <section class="result panel" data-testid="colosseum-result" role="dialog" aria-modal="false"
                        [attr.aria-label]="t('story.colosseum.result.label')">
                        <h2 class="result-title">
                            {{ s.winner ? t('story.colosseum.result.winner', { side: sideName(s.winner) }) : t('story.colosseum.result.tie') }}
                        </h2>
                        <p data-testid="colosseum-result-line">
                            {{ resultLine(s) }}
                        </p>
                        @if (receipt(); as r) {
                            <p>
                                {{
                                    r.paid
                                        ? t('story.colosseum.result.paid', { amount: fmt(r.run.purse), net: signed(r.run.purse - r.run.buyIn) })
                                        : t('story.colosseum.purse', { amount: fmt(r.run.purse) })
                                }}
                            </p>
                        }
                        <button #primary type="button" class="pmd-button primary" data-testid="colosseum-continue" (click)="continueOn()">
                            {{ t('story.colosseum.continue') }}
                        </button>
                    </section>
                }

                @if (store.stage() === 'ready') {
                    <section class="panel bottom" data-testid="colosseum-panel" [attr.data-phase]="phaseKey()">
                        @switch (phaseKey()) {
                            @case ('closed') {
                                <p class="lede">{{ t('story.colosseum.book.closed') }}</p>
                            }
                            @case ('loading') {
                                <p class="lede">{{ t('story.colosseum.book.loading') }}</p>
                            }
                            @case ('corrupt') {
                                <p class="lede">{{ t('story.colosseum.corrupt') }}</p>
                            }
                            @case ('buyIn') {
                                <h2 class="panel-title">{{ t('story.colosseum.buyin.title') }}</h2>
                                @if (lastRun(); as last) {
                                    <p class="note" data-testid="colosseum-last-run">
                                        {{ t('story.colosseum.buyin.last', { amount: fmt(last.purse), net: signed(last.net) }) }}
                                    </p>
                                }
                                @if (!gateOpen()) {
                                    <p class="lede">{{ t('story.colosseum.gate.cap') }}</p>
                                } @else if (buyInChoices().length === 0) {
                                    <p class="lede">{{ t('story.colosseum.buyin.short', { min: fmt(rules.minBuyIn) }) }}</p>
                                } @else {
                                    <p class="lede">{{ t('story.colosseum.buyin.lede', { min: fmt(rules.minBuyIn), max: fmt(rules.maxBuyIn) }) }}</p>
                                    <div class="row" role="group" [attr.aria-label]="t('story.colosseum.buyin.amount')">
                                        @for (amount of buyInChoices(); track amount) {
                                            <button
                                                type="button"
                                                class="pmd-button"
                                                [attr.aria-pressed]="buyInAmount() === amount"
                                                [attr.data-testid]="'colosseum-buyin-' + amount"
                                                (click)="buyInAmount.set(amount)">
                                                {{ fmt(amount) }}
                                            </button>
                                        }
                                    </div>
                                    <button
                                        #primary
                                        type="button"
                                        class="pmd-button primary"
                                        data-testid="colosseum-buyin"
                                        [disabled]="store.busy() || !buyInAmount()"
                                        (click)="buyIn()">
                                        {{ t('story.colosseum.buyin.go', { amount: fmt(buyInAmount() ?? 0) }) }}
                                    </button>
                                }
                            }
                            @case ('bet') {
                                @if (line(); as l) {
                                    <div class="sides">
                                        @for (side of sides; track side) {
                                            <button
                                                type="button"
                                                class="card"
                                                [class.red]="side === 'red'"
                                                [class.blue]="side === 'blue'"
                                                [attr.aria-pressed]="betSide() === side"
                                                [attr.data-testid]="'colosseum-side-' + side"
                                                (click)="betSide.set(side)">
                                                <span class="card-head">
                                                    <span class="side-name">{{ sideName(side) }}</span>
                                                    <span class="multiple">×{{ (side === 'red' ? l.red : l.blue).toFixed(2) }}</span>
                                                </span>
                                                @for (g of scout()[side]; track g.species) {
                                                    <span class="group">
                                                        {{ t('story.colosseum.scout.group', { species: g.species, count: g.count, level: g.levels }) }}
                                                        <small>{{ g.moves.join(' · ') }}</small>
                                                    </span>
                                                }
                                            </button>
                                        }
                                    </div>
                                    <div class="stake-row">
                                        <label class="stake-label" for="colosseum-stake">
                                            {{ t('story.colosseum.bet.stake', { min: fmt(limits().min), max: fmt(limits().max) }) }}
                                        </label>
                                        <input
                                            id="colosseum-stake"
                                            type="range"
                                            data-testid="colosseum-stake"
                                            [min]="limits().min"
                                            [max]="limits().max"
                                            [step]="stakeStep"
                                            [value]="stake()"
                                            [disabled]="limits().min === limits().max"
                                            [attr.aria-valuetext]="fmt(stake())"
                                            (input)="setStake($any($event.target).valueAsNumber)" />
                                        <span class="stake-value" data-testid="colosseum-stake-value">{{ fmt(stake()) }}</span>
                                        <button type="button" class="pmd-button" (click)="setStake(limits().min)">{{ t('story.colosseum.bet.ante') }}</button>
                                        <button type="button" class="pmd-button" (click)="setStake(limits().max)">{{ t('story.colosseum.bet.max') }}</button>
                                    </div>
                                    @if (kitLines().length > 0) {
                                        <p class="note" data-testid="colosseum-kit-totals">
                                            {{ t('story.colosseum.kit.on', { side: sideName(betSide() ?? 'red') }) }}
                                            {{ kitText(kitLines()) }}
                                        </p>
                                    }
                                    <div class="row">
                                        <button
                                            #primary
                                            type="button"
                                            class="pmd-button primary"
                                            data-testid="colosseum-lock"
                                            [disabled]="store.busy() || !betSide()"
                                            (click)="lockBet()">
                                            {{
                                                betSide()
                                                    ? t('story.colosseum.bet.lock', { side: sideName(betSide()!), stake: fmt(stake()) })
                                                    : t('story.colosseum.bet.pick')
                                            }}
                                        </button>
                                        <button type="button" class="pmd-button" data-testid="colosseum-cashout" [disabled]="store.busy()" (click)="cashOut()">
                                            {{ t('story.colosseum.cashout') }}
                                        </button>
                                    </div>
                                } @else {
                                    <p class="lede">{{ t('story.colosseum.book.closed') }}</p>
                                }
                            }
                            @case ('spoils') {
                                <h2 class="panel-title">{{ t('story.colosseum.spoils.title') }}</h2>
                                <p class="lede">{{ kitFull() ? t('story.colosseum.spoils.full') : t('story.colosseum.spoils.lede') }}</p>
                                <div class="pieces">
                                    @for (piece of receipt()?.spoils ?? []; track piece.id; let i = $index) {
                                        <button
                                            #primary
                                            type="button"
                                            class="piece"
                                            [class]="'piece ' + piece.rarity"
                                            [attr.data-testid]="'colosseum-spoils-' + i"
                                            [disabled]="store.busy() || (kitFull() && replaceSlot() === null)"
                                            (click)="takeSpoils(i)">
                                            <span class="rarity">{{ rarityName(piece) }}</span>
                                            @for (line of pieceLines(piece); track line.key + (line.type ?? '')) {
                                                <span class="affix">{{ affixText(line) }}</span>
                                            }
                                        </button>
                                    }
                                </div>
                                <ng-container *ngTemplateOutlet="kitSlots" />
                                <button type="button" class="pmd-button" data-testid="colosseum-spoils-pass" [disabled]="store.busy()" (click)="passSpoils()">
                                    {{ t('story.colosseum.spoils.pass') }}
                                </button>
                            }
                            @case ('stall') {
                                <h2 class="panel-title">{{ t('story.colosseum.stall.title') }}</h2>
                                <p class="lede">{{ t('story.colosseum.stall.lede') }}</p>
                                <div class="pieces">
                                    @for (piece of receipt()?.stall ?? []; track piece.id; let i = $index) {
                                        <button
                                            type="button"
                                            [class]="'piece ' + piece.rarity"
                                            [attr.data-testid]="'colosseum-stall-' + i"
                                            [disabled]="store.busy() || (kitFull() && replaceSlot() === null)"
                                            (click)="buyStall(i)">
                                            <span class="rarity">{{ rarityName(piece) }}</span>
                                            @for (line of pieceLines(piece); track line.key + (line.type ?? '')) {
                                                <span class="affix">{{ affixText(line) }}</span>
                                            }
                                            <span class="price">{{ t('story.colosseum.stall.price', { amount: fmt(price(piece)) }) }}</span>
                                        </button>
                                    }
                                </div>
                                <ng-container *ngTemplateOutlet="kitSlots" />
                                <button #primary type="button" class="pmd-button primary" data-testid="colosseum-stall-done" [disabled]="store.busy()" (click)="leaveStall()">
                                    {{ t('story.colosseum.stall.done') }}
                                </button>
                            }
                            @case ('finaleOffer') {
                                <h2 class="panel-title">{{ t('story.colosseum.finale.title') }}</h2>
                                <p class="lede">
                                    {{ t('story.colosseum.finale.offer', { amount: fmt(finaleStake()), min: rules.finaleMultipleMin, max: rules.finaleMultipleMax }) }}
                                </p>
                                <div class="row">
                                    <button #primary type="button" class="pmd-button primary" data-testid="colosseum-finale-accept" [disabled]="store.busy()" (click)="acceptFinale()">
                                        {{ t('story.colosseum.finale.accept') }}
                                    </button>
                                    <button type="button" class="pmd-button" data-testid="colosseum-cashout" [disabled]="store.busy()" (click)="cashOut()">
                                        {{ t('story.colosseum.finale.walk', { amount: fmt(receipt()?.run?.purse ?? 0) }) }}
                                    </button>
                                </div>
                            }
                        }
                        @if (refusalText(); as refusal) {
                            <p class="refusal" data-testid="colosseum-refusal">{{ refusal }}</p>
                        }
                    </section>
                }

                <ng-template #kitSlots>
                    @if (kitFull()) {
                        <div class="row" role="group" [attr.aria-label]="t('story.colosseum.kit.replace')">
                            @for (piece of receipt()?.run?.kit ?? []; track piece.id; let i = $index) {
                                <button
                                    type="button"
                                    class="pmd-button slot"
                                    [attr.aria-pressed]="replaceSlot() === i"
                                    [attr.data-testid]="'colosseum-kit-slot-' + i"
                                    (click)="replaceSlot.set(i)">
                                    {{ t('story.colosseum.kit.slot', { n: i + 1 }) }}: {{ pieceSummary(piece) }}
                                </button>
                            }
                        </div>
                    } @else if ((receipt()?.run?.kit?.length ?? 0) > 0) {
                        <p class="note">{{ t('story.colosseum.kit.held') }} {{ kitSummary() }}</p>
                    }
                </ng-template>
                <p class="sr-only" aria-live="polite">{{ announce() }} {{ refusalText() }}</p>
            </div>
        }
    `,
    imports: [NgTemplateOutlet],
    styles: [
        `
            :host {
                position: absolute;
                inset: 0;
                pointer-events: none;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: #fff;
            }
            .hud {
                position: absolute;
                inset: 0;
            }
            .panel {
                pointer-events: auto;
                box-sizing: border-box;
                background: var(--pmd-menu-panel-bg, rgba(16, 24, 64, 0.88));
                border: calc(6px * var(--ui-font-scale, 1)) solid #f8f8f8;
                border-image: var(--pmd-menu-border);
                border-radius: calc(8px * var(--ui-font-scale, 1));
                text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }
            .strip {
                pointer-events: auto;
                box-sizing: border-box;
                /* Near-opaque, unlike the hub's HUD: the arena's stands run on
                   under the bars, and a see-through bar shows half a crowd
                   member or a lantern through it. */
                background: rgba(22, 19, 14, 0.96);
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                border-radius: 6px;
                text-shadow: var(--hud-text-shadow, 1px 1px 0 rgba(0, 0, 0, 0.85));
                -webkit-font-smoothing: none;
            }
            .topbar {
                position: absolute;
                top: 8px;
                left: 16px;
                right: 16px;
                height: 60px;
                display: flex;
                align-items: center;
                gap: 20px;
                padding: 0 16px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 0.625;
            }
            .venue {
                color: var(--pmd-gold, #f8d030);
            }
            .chip {
                padding: 6px 12px;
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 6px;
            }
            .spacer {
                flex: 1;
            }
            .money.carried {
                color: var(--pmd-gold, #f8d030);
            }
            .bottom {
                position: absolute;
                left: 16px;
                right: 16px;
                bottom: 12px;
                max-height: 400px;
                padding: 14px 22px;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 10px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1;
                overflow: hidden;
            }
            .panel-title {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 0.625;
                font-weight: normal;
                color: var(--pmd-gold, #f8d030);
            }
            .lede,
            .note {
                margin: 0;
            }
            .note {
                color: var(--pmd-info, #9fd3ff);
            }
            .row {
                display: flex;
                gap: 12px;
                flex-wrap: wrap;
                align-items: center;
            }
            .pmd-button {
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1;
                padding: 8px 18px;
            }
            .pmd-button[aria-pressed='true'] {
                background: rgba(248, 208, 48, 0.3);
                border-color: var(--pmd-gold, #f8d030);
            }
            .pmd-button.primary {
                border-color: var(--pmd-gold, #f8d030);
            }
            .pmd-button:focus-visible,
            .card:focus-visible,
            .piece:focus-visible,
            input:focus-visible {
                outline: 3px solid var(--pmd-gold, #f8d030);
                outline-offset: 2px;
            }
            .sides {
                align-self: stretch;
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 16px;
                min-height: 0;
            }
            .card {
                display: flex;
                flex-direction: column;
                gap: 6px;
                text-align: left;
                font: inherit;
                color: inherit;
                padding: 10px 14px;
                background: rgba(255, 255, 255, 0.06);
                border: 2px solid rgba(255, 255, 255, 0.25);
                border-radius: 6px;
                cursor: pointer;
                max-height: 150px;
                overflow: hidden;
            }
            .card.red {
                border-left: 10px solid #e8483c;
            }
            .card.blue {
                border-left: 10px solid #3f7ff0;
            }
            .card[aria-pressed='true'] {
                border-color: var(--pmd-gold, #f8d030);
                background: rgba(248, 208, 48, 0.16);
            }
            .card-head {
                display: flex;
                justify-content: space-between;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }
            .multiple {
                color: var(--pmd-gold, #f8d030);
            }
            .group small {
                display: block;
                opacity: 0.75;
                font-size: calc(7px * var(--ui-font-scale, 1));
                margin-top: 2px;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .stake-row {
                align-self: stretch;
                display: flex;
                align-items: center;
                gap: 14px;
            }
            .stake-row input {
                flex: 1;
                accent-color: var(--pmd-gold, #f8d030);
                height: 28px;
            }
            .stake-value {
                min-width: 120px;
                text-align: right;
                color: var(--pmd-gold, #f8d030);
            }
            .pieces {
                display: flex;
                gap: 16px;
            }
            .piece {
                display: flex;
                flex-direction: column;
                gap: 6px;
                min-width: 260px;
                padding: 10px 14px;
                font: inherit;
                color: inherit;
                text-align: left;
                background: rgba(255, 255, 255, 0.06);
                border: 2px solid rgba(255, 255, 255, 0.3);
                border-radius: 6px;
                cursor: pointer;
            }
            .piece:disabled {
                opacity: 0.5;
                cursor: not-allowed;
            }
            .piece.uncommon {
                border-color: #6fd08c;
            }
            .piece.rare {
                border-color: var(--pmd-gold, #f8d030);
            }
            .rarity {
                font-size: calc(8px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }
            .price {
                color: var(--pmd-gold, #f8d030);
            }
            .refusal {
                margin: 0;
                min-height: 1em;
                color: var(--pmd-warn, #ffb347);
            }
            .scoreboard {
                position: absolute;
                bottom: 12px;
                left: 16px;
                right: 16px;
                height: 84px;
                display: grid;
                grid-template-columns: 1fr auto 1fr;
                align-items: center;
                gap: 24px;
                padding: 0 20px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1;
            }
            .side {
                display: grid;
                grid-template-columns: auto auto 1fr;
                align-items: center;
                gap: 14px;
            }
            .side.blue {
                grid-template-columns: 1fr auto auto;
            }
            .side.blue .bar {
                order: 1;
            }
            .side.blue .count {
                order: 2;
            }
            .side.blue .side-name {
                order: 3;
            }
            .side.red .side-name {
                color: #ff8a7e;
            }
            .side.blue .side-name {
                color: #8fb8ff;
            }
            .bar {
                display: block;
                height: 16px;
                background: #222;
                border: 2px solid #000;
                border-radius: 3px;
                overflow: hidden;
            }
            .side.red .fill {
                display: block;
                height: 100%;
                background: #ff6b5e;
            }
            .side.blue .fill {
                display: block;
                height: 100%;
                background: #6fa3ff;
                margin-left: auto;
            }
            .centre {
                display: flex;
                align-items: center;
                gap: 16px;
            }
            .centre .title {
                color: var(--pmd-gold, #f8d030);
            }
            .speeds {
                display: flex;
                gap: 6px;
            }
            .pmd-button.speed {
                padding: 6px 10px;
            }
            .result {
                position: absolute;
                left: 50%;
                bottom: 24px;
                transform: translateX(-50%);
                width: 900px;
                padding: 18px 26px;
                display: flex;
                flex-direction: column;
                gap: 12px;
                align-items: flex-start;
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1;
            }
            .result p {
                margin: 0;
            }
            .result-title {
                margin: 0;
                font-weight: normal;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 0.625;
                color: var(--pmd-gold, #f8d030);
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }
        `,
    ],
})
export class ColosseumHudComponent {
    protected readonly store = inject(ColosseumHudStore);
    protected readonly run = inject(ColosseumRunService);
    private readonly trans = inject(TranslationService);

    protected readonly rules = BALANCE.colosseum;
    protected readonly stakeStep = BALANCE.casino.betStep;
    protected readonly sides: readonly ColosseumSide[] = ['red', 'blue'];
    protected readonly speeds = [1, 2, 3] as const;

    protected readonly receipt = this.run.receipt;
    protected readonly buyInAmount = signal<number | null>(null);
    protected readonly betSide = signal<ColosseumSide | null>(null);
    private readonly stakeChoice = signal<number | null>(null);
    protected readonly replaceSlot = signal<number | null>(null);

    private readonly primary = viewChild<ElementRef<HTMLElement>>('primary');

    protected readonly phaseKey = computed(() => {
        if (this.run.refusal() === 'corrupt') return 'corrupt';
        const book = this.run.book();
        const phase = this.run.phase();
        if (phase && phase !== 'over' && phase !== 'bout') return phase;
        if (book === 'loading') return 'loading';
        if (book === 'closed') return 'closed';
        return 'buyIn';
    });

    protected readonly line = computed(() => (this.receipt(), this.run.currentLine()));
    protected readonly scout = computed(() => {
        const l = this.line();
        return l ? { red: scoutSide(l.row.matchup.red), blue: scoutSide(l.row.matchup.blue) } : { red: [], blue: [] };
    });
    protected readonly limits = computed(() => {
        const r = this.receipt();
        return r ? stakeLimits(r.run) : { min: 0, max: 0 };
    });
    protected readonly stake = computed(() => {
        const { min, max } = this.limits();
        const chosen = this.stakeChoice() ?? min;
        return Math.max(min, Math.min(max, chosen));
    });
    protected readonly kitFull = computed(() => (this.receipt()?.run.kit.length ?? 0) >= this.rules.kitSlots);
    protected readonly kitLines = computed(() => {
        const r = this.receipt();
        const l = this.line();
        const side = this.betSide();
        if (!r || !l || !side) return [];
        return kitTotalLines(r.run.kit, l.row.matchup, side);
    });
    protected readonly gateOpen = computed(() => gateOpenToday(this.run.day().net));
    protected readonly buyInChoices = computed(() =>
        quickBuyIns(this.run.money(), this.rules.minBuyIn, this.rules.maxBuyIn, this.rules.buyInStep),
    );
    protected readonly lastRun = computed(() => {
        const r = this.receipt();
        return r?.paid ? { purse: r.run.purse, net: r.run.purse - r.run.buyIn } : null;
    });
    protected readonly finaleStake = computed(() => Math.min(this.receipt()?.run.purse ?? 0, this.rules.maxStake));
    protected readonly boutLabel = computed(() => {
        const r = this.receipt();
        if (!r || r.paid) return null;
        const bout = Math.min(r.run.bout, FINALE_BOUT);
        return bout >= FINALE_BOUT
            ? this.t('story.colosseum.title.finale')
            : this.t('story.colosseum.bout.of', { n: bout + 1, total: FINALE_BOUT + 1 });
    });
    protected readonly refusalText = computed(() => {
        const reason = this.run.refusal();
        return reason ? this.t(`story.colosseum.refusal.${reason}`) : '';
    });
    protected readonly announce = computed(() => {
        const s = this.store.settled();
        if (this.store.stage() !== 'settled' || !s) return '';
        return s.winner ? this.t('story.colosseum.result.winner', { side: this.sideName(s.winner) }) : this.t('story.colosseum.result.tie');
    });

    constructor() {
        // A new step's primary control takes focus (keyboard and pad users
        // land on what the panel is asking for).
        let lastKey = '';
        afterRenderEffect(() => {
            const key = `${this.store.stage()}:${this.phaseKey()}:${this.receipt()?.rev ?? -1}`;
            const el = this.primary()?.nativeElement;
            if (!el || key === lastKey) return;
            lastKey = key;
            el.focus({ preventScroll: true });
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected fmt(n: number): string {
        return Math.round(n).toLocaleString('en-US');
    }

    protected signed(n: number): string {
        return `${n >= 0 ? '+' : '−'}${this.fmt(Math.abs(n))}`;
    }

    protected sideName(side: ColosseumSide): string {
        return this.t(`story.colosseum.side.${side}`);
    }

    protected resultLine(s: ColosseumSettled): string {
        return this.t(`story.colosseum.result.${s.outcome}`, {
            side: this.sideName(s.side),
            stake: this.fmt(s.stake),
            multiple: s.multiple.toFixed(2),
            delta: this.fmt(Math.abs(s.delta)),
        });
    }

    protected rarityName(piece: KitPiece): string {
        return this.t(`story.colosseum.rarity.${piece.rarity}`);
    }

    protected share(hp: number, max: number): number {
        return max > 0 ? Math.max(0, Math.min(100, (hp / max) * 100)) : 0;
    }

    protected hpLabel(side: ColosseumSide, hp: number, max: number): string {
        return this.t('story.colosseum.hp', { side: this.sideName(side), pct: Math.round(this.share(hp, max)) });
    }

    protected pieceLines(piece: KitPiece): KitLine[] {
        return affixLines(piece.affixes);
    }

    protected affixText(line: KitLine): string {
        return this.t(`story.colosseum.affix.${line.key}`, { value: line.value, type: line.type ?? '' });
    }

    protected kitText(lines: readonly KitLine[]): string {
        return lines.map(l => this.affixText(l)).join(', ');
    }

    protected pieceSummary(piece: KitPiece): string {
        return this.kitText(this.pieceLines(piece));
    }

    protected kitSummary(): string {
        return (this.receipt()?.run.kit ?? []).map(p => this.pieceSummary(p)).join(' · ');
    }

    protected price(piece: KitPiece): number {
        const r = this.receipt();
        return r ? piecePrice(r.run, piece.rarity) : 0;
    }

    protected setStake(value: number): void {
        if (!Number.isFinite(value)) return;
        const step = this.stakeStep;
        const { min, max } = this.limits();
        const snapped = value >= max ? max : value <= min ? min : Math.round(value / step) * step;
        this.stakeChoice.set(snapped);
    }

    protected async buyIn(): Promise<void> {
        const amount = this.buyInAmount();
        if (!amount) return;
        await this.store.run(a => a.buyIn(amount));
        this.betSide.set(null);
        this.stakeChoice.set(null);
    }

    protected async lockBet(): Promise<void> {
        const side = this.betSide();
        if (!side) return;
        const ok = await this.store.run(a => a.bet(side, this.stake()));
        if (ok) {
            this.betSide.set(null);
            this.stakeChoice.set(null);
        }
    }

    protected async takeSpoils(i: number): Promise<void> {
        const replace = this.kitFull() ? (this.replaceSlot() ?? undefined) : undefined;
        await this.store.run(a => a.spoils(i, replace));
        this.replaceSlot.set(null);
    }

    protected async passSpoils(): Promise<void> {
        await this.store.run(a => a.spoils(-1));
        this.replaceSlot.set(null);
    }

    protected async buyStall(i: number): Promise<void> {
        const replace = this.kitFull() ? (this.replaceSlot() ?? undefined) : undefined;
        await this.store.run(a => a.buyStall(i, replace));
        this.replaceSlot.set(null);
    }

    protected async leaveStall(): Promise<void> {
        await this.store.run(a => a.leaveStall());
    }

    protected async acceptFinale(): Promise<void> {
        await this.store.run(a => a.acceptFinale());
    }

    protected async cashOut(): Promise<void> {
        await this.store.run(a => a.cashOut());
    }

    protected continueOn(): void {
        this.store.act()?.continueAfterSettle();
    }

    protected setSpeed(speed: 1 | 2 | 3): void {
        this.store.act()?.setSpeed(speed);
    }

    protected leave(): void {
        this.store.act()?.leave();
    }
}
