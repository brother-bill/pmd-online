import LIVE from '../../../../testing/fixtures/square-v5.json';
import NORTH_MAP from '../../../../../public/maps/north.json';
import SOUTH_MAP from '../../../../../public/maps/south.json';
import NORTH_OBS from '../../../../testing/fixtures/north-obstacles.json';
import SOUTH_OBS from '../../../../testing/fixtures/south-obstacles.json';
import { parseSquareV5Contract } from '../../town/scenes/hub-world/square-v5-contract';
import { squareV5Layout } from '../../town/scenes/hub-world/square-layout';
import { arrivalPoint } from '../../../core/scenes/district-kit/district-descriptor';
import { readDistrictMap, type TiledMapJson, type ColliderSpec, type MapPoint, type MapRect } from '../../../core/scenes/district-kit/district-map';
import { v4TiledMap } from '../../town/scenes/hub-world/square-v4-layout';
import { mapReach, campSolidBoxes, type ObstacleFixture } from '../../../../testing/station-reach';
import { committedZoneMaps, terrainMapJson, terrainObstacles, zoneMapJson, zoneObstacles } from '../../../../testing/home-zone-maps';
import { stageGround } from '../../../shared/lib/cutscene-stage/stage-ground';
import { NORTH_DESCRIPTOR } from '../../town/scenes/district/guild-grounds-stations';
import { SOUTH_DESCRIPTOR } from '../../town/scenes/district/landing-stations';
import { GUILD_GROUNDS_POIS } from '../../town/scenes/district/guild-grounds-pois';
import { LANDING_POIS } from '../../town/scenes/district/landing-pois';
import { GUILD_GROUNDS_LAMP_LAYOUTS } from '../../town/scenes/district/guild-grounds-lamps';
import { poiSolidRects } from '../../town/scenes/district/district-poi';
import { safeGroundSurfaces, supportedGroundColliders } from '../../../core/scenes/district-kit/district-ground-surfaces';
const eff = (map: ReturnType<typeof readDistrictMap>) => supportedGroundColliders(map.rawColliders, safeGroundSurfaces(map.rawColliders, map.groundSurfaces, map.supportableWater), map.supportableWater);
import { CAMPS } from '../../../shared/config/terrain-registry';
import { FRIEND_AREA_MAP_SLUGS } from '../../../shared/config/maps/map-preview-registry';
import { PAINTED_ANCHORS } from './painted-anchors';

interface Case { key: string; fixture: ObstacleFixture; extra: MapRect[]; anchors: Map<string, MapPoint>; spawn: MapPoint }
const rects = (l: readonly MapRect[]) => l;
function cases(): Case[] {
  const out: Case[] = [];
  const { contract } = parseSquareV5Contract(LIVE);
  const L = squareV5Layout(contract!, p => p);
  const G = L.v4!.contract;
  const MAP = readDistrictMap(v4TiledMap(G, ''));
  out.push({ key: 'square', fixture: { mapWidth: contract!.size.width, mapHeight: contract!.size.height, colliders: G.colliders.map(r => ({ kind: 'rect' as const, ...r })) }, extra: [], anchors: new Map(L.stations.map(s => [s.key, { x: s.x, y: s.y }])), spawn: arrivalPoint(L.descriptor, MAP).spawn });
  const N = readDistrictMap(NORTH_MAP as unknown as TiledMapJson);
  out.push({ key: 'north', fixture: { mapWidth: N.widthPx, mapHeight: N.heightPx, colliders: eff(N) }, extra: [...GUILD_GROUNDS_LAMP_LAYOUTS.map(l => l.solid), ...poiSolidRects(GUILD_GROUNDS_POIS, N.anchors)], anchors: N.anchors, spawn: N.anchors.get('spawn') ?? arrivalPoint(NORTH_DESCRIPTOR, N).spawn });
  const S = readDistrictMap(SOUTH_MAP as unknown as TiledMapJson);
  out.push({ key: 'south', fixture: { mapWidth: S.widthPx, mapHeight: S.heightPx, colliders: eff(S) }, extra: [...poiSolidRects(LANDING_POIS, S.anchors)], anchors: S.anchors, spawn: S.anchors.get('spawn') ?? arrivalPoint(SOUTH_DESCRIPTOR, S).spawn });
  for (const camp of CAMPS) {
    const M = readDistrictMap(terrainMapJson(camp.id));
    const door = M.anchors.get('house')!;
    console.log(camp.id, 'spawnAnchor', M.anchors.get('spawn'), 'arrival', arrivalPoint(camp.descriptor, M).spawn, 'door', door);
    out.push({ key: camp.id, fixture: { mapWidth: M.widthPx, mapHeight: M.heightPx, colliders: eff(M) }, extra: campSolidBoxes(camp.id, door), anchors: M.anchors, spawn: M.anchors.get('spawn') ?? arrivalPoint(camp.descriptor, M).spawn });
  }
  for (const slug of FRIEND_AREA_MAP_SLUGS) {
    const M = readDistrictMap(zoneMapJson(slug));
    out.push({ key: `zone-${slug}`, fixture: { mapWidth: M.widthPx, mapHeight: M.heightPx, colliders: eff(M) }, extra: [], anchors: M.anchors, spawn: M.anchors.get('spawn')! });
  }
  return out;
}
it('probe', () => {
  const tile = 16; const c0 = PAINTED_ANCHORS['center']!;
  const fails: string[] = []; const table: Record<string, string[]> = {};
  for (const c of cases()) {
    let reach; try { reach = mapReach(c.fixture, c.spawn, undefined, c.extra); } catch (e) { fails.push(`${c.key}: ${String(e)}`); continue; }
    const ground = stageGround({ width: c.fixture.mapWidth, height: c.fixture.mapHeight, colliders: [...c.fixture.colliders, ...c.extra.map(r => ({ kind: 'rect' as const, ...r }))] as ColliderSpec[], home: c.spawn });
    const names = ['spawn', ...[...c.anchors.keys()].filter(n => n !== 'spawn' && !/_\d+$/.test(n) && n !== 'keep-clear')];
    const pub: string[] = [];
    if (!reach.standable(c.spawn)) fails.push(`${c.key}: spawn ${JSON.stringify(c.spawn)} not standable`);
    for (const n of names) {
      const raw = n === 'spawn' ? c.spawn : c.anchors.get(n)!;
      const at = ground.nearest(raw);
      const d = Math.hypot(at.x - raw.x, at.y - raw.y);
      const ok = reach.standable(at);
      if (!ok || d > 56) fails.push(`${c.key}.${n}: raw ${raw.x},${raw.y} -> ${at.x},${at.y} d=${d.toFixed(0)} standable=${ok}`); else pub.push(n);
    }
    for (const [n, p] of Object.entries(PAINTED_ANCHORS)) {
      const raw = { x: c.spawn.x + (p.x - c0.x) / 20 * tile, y: c.spawn.y + (p.y - c0.y) / 20 * tile };
      const at = ground.nearest(raw);
      if (!reach.standable(at)) fails.push(`${c.key} painted ${n}: -> ${at.x},${at.y} not standable (d=${Math.hypot(at.x-raw.x, at.y-raw.y).toFixed(0)})`);
    }
    table[c.key] = pub;
  }
  console.log(fails.join('\n'));
  console.log(JSON.stringify(table));
});
