import { Injectable, computed, signal } from '@angular/core';
import { getBlueprint } from '../../../shared/config/restaurant/blueprints';
import { layoutOf } from '../../../shared/lib/kitchen/kitchen-layout';
import type { KitchenState } from '../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenHostInput } from '../../../shared/lib/kitchen/kitchen-protocol';
import type {
    EditorAction,
    EditorContext,
    EditorEcho,
    LayoutDraft,
} from '../../scenes/restaurant/planning/layout-editor';
import {
    draftChanged,
    draftLayout,
    draftVerdict,
    editLayout,
    paletteOf,
    startDraft,
} from '../../scenes/restaurant/planning/layout-editor';
import type { PlanningAction } from './restaurant-planning';
import { hostInputFor, ledgerView, menuView, radioRows, shopRows, tomorrowView } from './restaurant-planning';

/** What the café scene publishes while a run is in planning. */
export interface PlanningFeed {
    state: KitchenState;
    /** This client drives the panel (§13.3: the host advances; everyone else mirrors). */
    host: boolean;
    /** The local player's café level — the shop's unlock gate (§15.1). */
    cafeLevel: number;
}

/**
 * The planning phase's seam (doc 45 §13.3, R11): the scene publishes the
 * state it just applied, the panel and the layout layer read it, and every
 * panel action goes back out as ONE host input through the sink the scene
 * attached — `RestaurantSessionService.host`, which queues it for the next
 * frame on the host (solo, this client) and refuses it anywhere else.
 *
 * So there is exactly one author (the host) and nothing to arbitrate: a
 * guest's panel is the same derivation of the same frame, read-only, and
 * the only thing a guest can press is the courtesy *Ready* (never a gate).
 *
 * The layout editor's DRAFT lives here too, not in the machine: it is the
 * host's private scratch until *Done* commits it as one `layout` input, and
 * the others see the room change on the tick that input lands (§15.2).
 */
@Injectable({ providedIn: 'root' })
export class RestaurantPlanningService {
    private readonly _feed = signal<PlanningFeed | null>(null);
    private readonly _draft = signal<LayoutDraft | null>(null);
    private readonly _echo = signal<EditorEcho | null>(null);
    private readonly _ready = signal(false);
    private sink: ((input: KitchenHostInput) => void) | null = null;

    readonly feed = this._feed.asReadonly();
    readonly state = computed(() => this._feed()?.state ?? null);
    /** A run is in planning, on this screen. */
    readonly active = computed(() => {
        const state = this.state();
        return !!state?.run && state.phase === 'planning' && state.run.status === 'on';
    });
    readonly isHost = computed(() => this._feed()?.host === true);
    /** `runId:day` of the planning phase on screen — the panel opens once per key. */
    readonly phaseKey = computed(() => {
        const run = this.state()?.run;
        return this.active() && run ? `${run.id}:${run.day}` : null;
    });

    readonly ledger = computed(() => (this.active() ? ledgerView(this.state()!) : null));
    readonly tomorrow = computed(() => (this.active() ? tomorrowView(this.state()!) : null));
    readonly shop = computed(() => (this.active() ? shopRows(this.state()!, this._feed()!.cafeLevel) : []));
    readonly menu = computed(() => (this.active() ? menuView(this.state()!) : null));
    readonly radio = computed(() => (this.active() ? radioRows(this.state()!) : []));
    readonly radioAt = computed(() => this.state()?.radio?.at ?? 0);
    /** The run's sign (R18) — null for Spinda's own name. */
    readonly sign = computed(() => this.state()?.run?.sign ?? null);

    // ─── the layout editor ───

    /** The host's draft while the Layout tab is editing; null otherwise. */
    readonly draft = this._draft.asReadonly();
    /** What the editor last did or refused (the live region's line). */
    readonly echo = this._echo.asReadonly();
    readonly editorContext = computed((): EditorContext | null => {
        const state = this.state();
        const blueprint = state ? getBlueprint(state.blueprintId) : undefined;
        if (!state || !blueprint) return null;
        return { blueprint, menu: state.menu, upgrades: state.appliances };
    });
    readonly verdict = computed(() => {
        const draft = this._draft();
        const ctx = this.editorContext();
        return draft && ctx ? draftVerdict(draft, ctx) : null;
    });
    readonly palette = computed(() => {
        const draft = this._draft();
        const ctx = this.editorContext();
        return draft && ctx ? paletteOf(draft, ctx) : [];
    });
    /** *Done* commits: nothing in hand, and the machine would accept it. */
    readonly canCommit = computed(() => {
        const draft = this._draft();
        return !!draft && !draft.held && this.verdict()?.ok === true;
    });

    /** The courtesy *Ready* (§13.3) — never a gate; the host opens the doors regardless. */
    readonly ready = this._ready.asReadonly();

    /** The scene hands over where host inputs go. Returns the detach. */
    attach(sink: (input: KitchenHostInput) => void): () => void {
        this.sink = sink;
        return () => {
            if (this.sink === sink) this.sink = null;
        };
    }

    /** The scene publishes once per applied tick. Leaving planning drops the draft. */
    publish(feed: PlanningFeed): void {
        const was = this.phaseKey();
        this._feed.set(feed);
        const now = this.phaseKey();
        if (now !== was) {
            this._draft.set(null);
            this._echo.set(null);
            this._ready.set(false);
        }
    }

    clear(): void {
        this._feed.set(null);
        this._draft.set(null);
        this._echo.set(null);
        this._ready.set(false);
    }

    /** One panel action → one host input. False when this client is not the host, or nothing is planning. */
    act(action: PlanningAction): boolean {
        const state = this.state();
        if (!state || !this.active() || !this.isHost() || !this.sink) return false;
        this.sink(hostInputFor(action, state));
        return true;
    }

    toggleReady(): void {
        if (this.active()) this._ready.update(ready => !ready);
    }

    // ─── editing ───

    startEditing(): boolean {
        const state = this.state();
        const ctx = this.editorContext();
        if (!state || !ctx || !this.active() || !this.isHost()) return false;
        this._draft.set(startDraft(ctx.blueprint, state.layout ?? layoutOf(ctx.blueprint)));
        this._echo.set(null);
        return true;
    }

    /** Every keyboard, pad and touch route of the editor ends here. */
    dispatch(action: EditorAction): void {
        const draft = this._draft();
        const ctx = this.editorContext();
        if (!draft || !ctx) return;
        const result = editLayout(draft, action, ctx);
        this._draft.set(result.draft);
        if (result.echo) this._echo.set(result.echo);
    }

    /** Has the draft moved anything since editing began? */
    readonly dirty = computed(() => {
        const draft = this._draft();
        const state = this.state();
        const ctx = this.editorContext();
        if (!draft || !state || !ctx) return false;
        return draftChanged(draft, state.layout ?? layoutOf(ctx.blueprint));
    });

    /** *Done*: one `layout` host input, and the editor closes. Refused until it validates. */
    commit(): boolean {
        const draft = this._draft();
        if (!draft || !this.canCommit()) return false;
        const sent = this.dirty() ? this.act({ kind: 'layout', layout: draftLayout(draft) }) : true;
        if (sent) this.stopEditing();
        return sent;
    }

    /** Leave the editor without committing: the room stays as it is. */
    stopEditing(): void {
        this._draft.set(null);
        this._echo.set(null);
    }
}
