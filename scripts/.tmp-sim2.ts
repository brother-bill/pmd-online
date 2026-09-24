import { REACTION_MODELS, Player, simulate3dCast } from '../src/testing/fishing-reel-sim';
import { FishingMachine3d } from '../src/app/shared/lib/fishing/fishing-machine-3d';
// monkeypatch to capture phase at escape
const orig = FishingMachine3d.prototype.snapshot;
let lastPhaseBeforeEnd = '';
const tick = FishingMachine3d.prototype.tick;
FishingMachine3d.prototype.tick = function (n: number) { const before = (this as any).phase; const r = tick.call(this, n); if (r==='escaped' && before!=='escaped') lastPhaseBeforeEnd = before; return r; };
const press = FishingMachine3d.prototype.press;
FishingMachine3d.prototype.press = function (n: number) { const before = (this as any).phase; const r = press.call(this, n); if (r==='escaped' && before!=='escaped') lastPhaseBeforeEnd = before; return r; };
const setPull = FishingMachine3d.prototype.setPull;
FishingMachine3d.prototype.setPull = function (p: any, n: number) { const before = (this as any).phase; const r = setPull.call(this, p, n); if (r==='escaped' && before!=='escaped') lastPhaseBeforeEnd = before; return r; };
for (const m of REACTION_MODELS) for (const tier of ['rare','veryRare','legendary'] as const) {
  const c: Record<string, number> = {};
  for (let i = 0; i < 400; i++) { lastPhaseBeforeEnd=''; const o = simulate3dCast(1000+i, tier, new Player(m, 77+i*31)); const k = o + (o==='escaped' ? ':' + lastPhaseBeforeEnd : ''); c[k] = (c[k] ?? 0) + 1; }
  console.log(m.name, tier, JSON.stringify(c));
}
