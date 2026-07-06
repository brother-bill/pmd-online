# 06 — Items

Today: 11 hard-coded items in `shared/types/dungeon-item-types.ts` with
effects in `turn-system/item-use-handler.ts`. Target: a data-driven registry
covering the classic PMD item families, all working and animating, feeding
the shop (doc 08), rewards (docs 04/05), and boss/recruit modifiers (doc 03).

## §1 Item registry

New file: `shared/config/item-registry.ts` (splits into per-category files if
it grows past ~600 lines). Every item:

```ts
export interface ItemDef {
  id: string;
  category: 'food' | 'berry' | 'seed' | 'orb' | 'drink' | 'held' | 'tm' | 'throwable';
  // 'money' (Poké floor pickup) waits on a coin texture reaching the CDN;
  // 'key' is post-launch.
  texture: string;               // CDN item/{texture}.png
  buyPrice: number; sellPrice: number;
  effect: ItemEffect;            // discriminated union, executed by item-use-handler
  throwable?: { pierce?: boolean; damage?: number; applyEffectOnHit?: boolean }; // arc is the default; pierce = whole-line spikes
  shopWeight: number;            // 0 = never in Kecleon stock
  floorLoot?: boolean;           // appears in dungeon floor loot pools (replaces minDL gating)
  particle?: string;             // particle/manifest.json base name played on use (orbs)
}
```

## §2 Launch item set (~60 items)

| Category | Items |
|---|---|
| Food | Apple, Big Apple, Grimy Food (belly + status risk), Gummis (rainbow only at launch — a premium belly food until IQ exists) |
| Berries | Oran, Sitrus, Pecha (cure poison), Cheri (cure paralysis), Chesto (cure sleep), Rawst (cure burn), Aspear (cure freeze) — cures land with doc 07's status system |
| Seeds | Reviver (auto-revive, consumed — checked before faint), Blast, Sleep, Stun, Warp, Heal, Doom (level −1, classic trap loot), Joy (level +1, rare) |
| Drinks | Elixir, Max Elixir (exist), Protein/Iron/Calcium/Zinc (+1 permanent stat, rare) |
| Orbs (room/floor scope) | Escape (exists), Petrify (exists), Luminous (reveal map), All-Mach (speed+1 team), Foe-Hold, Totter (confuse room), Warp (warp foes), Cleanse (unstick — later), Rescue-signal (MP flare, doc 10) |
| Held | Power Band (+atk), Special Band (+spatk), Defense Scarf, Zinc Band, Pecha Scarf (immune poison), Sleepless (immune sleep), **Friend Bow** (+10% recruit), Joy Ribbon (XP on hit taken) |
| TMs | Single-use, teach compatible move (learnset check via `@pkmn/dex`); launch with ~10 classics (Dig, Thunderbolt, Ice Beam…) |
| Throwables | Gravelerock (stack, 10 dmg arc), Iron Thorn (pierce line), Silver Spike |
| Money/keys | Poké (floor pickup → wallet), Key (locked chambers — later) |

## §3 Mechanics to build

1. **Bag limit** — inventory store gains a cap from team rank (16→56, doc 04).
   Full bag → step-over prompt (swap/leave), classic behavior.
2. **Throwing** — new `ThrowHandler` in the turn system: arc items
   (Gravelerock, seeds) fly to first entity within 10 tiles; piercing thorns
   travel the line. Thrown seeds apply their *eat* effect to the target
   (Sleep Seed → sleeps the enemy) — this is the PMD-critical interaction
   and already half-exists for Sleep Seed.
3. **Orb effects** — room/floor scope resolution reusing `range-resolver.ts`
   `room`/`floor` ranges.
4. **Reviver Seed** — intercept in the faint path in `combat-resolver.ts`
   before defeat handling (listed TODO in the old roadmap).
5. **Held items** — `held` slot on party members; hooks: damage calc
   modifiers (bands/scarves feed `calculatePMDDamage` extras), status
   immunity checks (doc 07), recruit bonus (doc 03).
6. **Animations** — throw arc tween (Phaser), orb room-flash particle (665
   particle effects available — map each orb to one in the registry), item
   sparkle on floor (exists), eat/drink bounce + message.

## §4 Effect execution

Refactor `item-use-handler.ts` from a switch into an executor keyed by the
`ItemEffect` union (`heal-hp`, `heal-belly`, `restore-pp`, `cure-status`,
`apply-status`, `damage`, `warp`, `stat-stage`, `revive`, `escape`,
`room-effect`, `teach-move`, `permanent-stat`). Each executor is a pure-ish
function over turn-store state + EventBus emissions → unit-testable per
effect (doc 11).

## §5 Asset audit (prereq)

Item textures load from CDN `item/{texture}.png` but no manifest exists in
the repo. Before locking the registry:
`scripts/audit-item-assets.ts` — HEAD-checks every `texture` in the registry
against the CDN, reports missing; also probe for a CDN-side manifest/index
to discover what else is available ("we have a lot of usable assets" —
enumerate them once, pick textures from reality). Same script style as the
dungeon registry validator (doc 02 §7); both run in `pnpm validate:content`.

## Definition of done (M7)

- [ ] Registry with ~60 items, all textures CDN-verified
- [ ] Bag cap by rank + full-bag flow
- [ ] Throwing (arc + pierce) with tween animation
- [ ] Orbs with room/floor scope + particle mapping
- [ ] Reviver Seed intercept; held-item hooks (calc, status immunity, recruit)
- [ ] TM teach flow
- [ ] Effect executors unit-tested; e2e: pick up → throw seed → enemy status
