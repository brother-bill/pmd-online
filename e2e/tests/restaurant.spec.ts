import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '../helpers/fixtures';
import type { Locator, Page } from '@playwright/test';
import { BALANCE } from '@pmd-app/shared/config/balance.config';
import { enterNorth } from '../helpers/boot';
import { foldChatLog, unfoldChatLog } from '../helpers/chat-log-fold';
import {
  playerPos,
  requirePlayerPos,
  waitForPlayerControl,
} from '../helpers/walk';
import {
  type DiagonalRelease,
  diagonalReleaseFacing,
  diagonalTurnFrames,
  installKitchenProbe,
  installVirtualPad,
  keyStartFrames,
  pressPadButton,
  type InputLatency,
  restoreVirtualPad,
  stickReturnFacing,
  stickStartFrames,
  waitChefRested,
} from '../helpers/kitchen-input';
import {
  cellClientPoint,
  chefPace,
  kitchenGrid,
  standChefAwayFrom,
  tap,
  waitChefHolding,
  walkerPace,
} from '../helpers/kitchen-click';
import type { ChefPace } from '../helpers/chef-pace';

/**
 * Spinda's Café, door to door (doc 45 §8.4) — the café's ONE browser test.
 *
 * Everything the machine decides is a unit spec: the golden plays a whole
 * four-chef service (`kitchen-golden.spec.ts`), the sync spec three lossy
 * clients (`restaurant-sync.spec.ts`), `kitchen-input.spec.ts` every binding.
 * What only a browser has is the SEAM, so this asserts exactly that:
 *
 * - the Guild Grounds' door is a real scene transition into the café;
 * - a real `E` through Phaser's window listener becomes an `ia` the machine
 *   applies (one press, at a crate, and the chef is holding an apple);
 * - a service runs on the real clock to `ended` (the crew bot feeding the
 *   last table, since a day now closes on an empty room), the results dialog closes
 *   it, and the chef's table opens the lobby with **Solo** on it;
 * - **Solo** (§12) deals a run whose day card holds the runner until a real
 *   key dismisses it, a real Escape through Phaser's listener opens the solo
 *   pause, and its *Leave* lands the walker on the grounds at
 *   `restaurant-door`, outside the café's own walk-up prompt (the
 *   `stadium-exit` precedent: a landing inside the prompt is a held key away
 *   from walking straight back in).
 *
 * Two services, and neither is waited out twice. The first is Spinda's
 * TUTORIAL shift, and that is not a shortcut: a fresh save is always offered
 * the tutorial first (both walk-ups are Spinda asking for a hand until it is
 * worked, §5.3), so it is the one path every player takes, and it is the
 * only service that fits a test. It runs SHORTENED here, to
 * `TUTORIAL_SECONDS` (`__pmdTestApi.restaurantTutorialSeconds`, 2026-10-18):
 * the same machine on the same clock, but CI run 39088928612 spent 102s on
 * this test, most of it waiting out the full minute after the one press
 * that matters. Ten seconds of it are still `service`, so a customer can
 * come in before last orders. The Solo run's day is
 * four minutes of wall clock (the speed assist only slows it), so it is
 * never served: the pause's *Leave* is what a player presses mid-day, and
 * it leaves through the same `departTo` the door does — the door's own walk
 * is `station-reach.ts`'s, not a browser's.
 *
 * - movement is the square's (owner 2026-11-26, movement parity): Sprint
 *   (a real Shift, and a pad's Ⓑ) runs the walker at the Guild Grounds'
 *   pace in the lobby and the chef at the walker's own ratio on shift; a
 *   real mouse click on the chef's table walks the walker up to it and uses
 *   it; on shift a real click on the steak crate walks the chef there and
 *   takes a steak, and real taps put it on a counter and take it back.
 *
 * Nothing here moves on a timer: the chef is walked by `mv` intents and
 * judged by the machine's own tick (`chefStopped`); the service is waited
 * for by its phase. `test.slow()` because the shift is still forty seconds
 * of the machine's clock after a three-second countdown, and the machine
 * cannot be hurried: its runner reads `performance.now()`, as the game's
 * does, and on a slow runner it drops time rather than catch up.
 */

interface ChefView {
  x: number;
  y: number;
  held: number;
  face: number;
}

interface CafeView {
  phase: string;
  tick: number;
  run: { day: number } | null;
  chefs: ChefView[];
  radioAt: number | null;
  layout: { rows: readonly string[] } | null;
  song: {
    headChef: string;
    isHeadChef: boolean;
    pick: string;
    playing: string | null;
    listOpen: boolean;
  };
}

/**
 * Spinda's shift for this test: thirty seconds of last orders
 * (`BALANCE.restaurant.lastOrdersSeconds`) after ten of service.
 */
const TUTORIAL_SECONDS = 40;
/** Machine units per cell (`BALANCE.restaurant.cellUnits`). */
const U = 256;
/** The Open Kitchen's apple crate: row 1, column 1 (`blueprints/open.json`, the tutorial's room and menu). */
const APPLE_CRATE = { col: 1, row: 1 };
/** Wire directions (`KitchenDir`): 1 up, 7 left, 0 stop. */
const UP = 1;
const LEFT = 7;
/** `restaurant-door` on `north.json` — where leaving the café lands. */
const CAFE_DOOR = { x: 800, y: 180 };
/** The café's own station anchor (`restaurant` on `north.json`) and `BALANCE.walkUpPromptRadiusPx`. */
const CAFE = { x: 800, y: 122 };
const PROMPT_RADIUS = 56;

const cafe = (page: Page): Promise<CafeView | null> =>
  page.evaluate(() => (window as any).__pmdTestApi.restaurantState());

async function waitForScene(page: Page, key: string): Promise<void> {
  await page.waitForFunction(
    (want: string) => (window as any).__pmdTestApi.currentScene() === want,
    key
  );
}

/** Press Enter through a story box until it stays gone (the hub-cutscene idiom). */
async function readStory(page: Page): Promise<void> {
  const box = page.locator('app-story-text-dialog');
  await expect(box).toBeVisible();
  await expect(async () => {
    if (await box.isVisible()) await page.keyboard.press('Enter');
    await expect(box).toBeHidden({ timeout: 1500 });
  }).toPass({ timeout: 30_000 });
}

/**
 * Hold a direction until the machine stops the chef against a wall or a
 * station: the same position on two different ticks, which a moving chef
 * cannot produce. Then let go.
 */
async function walkChef(page: Page, d: number): Promise<ChefView> {
  const press = (dir: number, at: ChefView) =>
    page.evaluate(
      (i: object) => (window as any).__pmdTestApi.restaurantIntent(i),
      { kind: 'mv', d: dir, x: at.x, y: at.y }
    );
  const start = (await cafe(page))!.chefs[0];
  expect(await press(d, start)).toBe(true);
  let last = { tick: -1, x: NaN, y: NaN };
  await expect
    .poll(
      async () => {
        const view = (await cafe(page))!;
        const chef = view.chefs[0];
        const still =
          view.tick !== last.tick && chef.x === last.x && chef.y === last.y;
        last = { tick: view.tick, x: chef.x, y: chef.y };
        return still;
      },
      {
        message: `the chef never stopped walking in direction ${d}`,
        timeout: 20_000,
        intervals: [50],
      }
    )
    .toBe(true);
  const stopped = (await cafe(page))!.chefs[0];
  await press(0, stopped);
  return stopped;
}

/**
 * How long a released diagonal holds the chef's FACING after one of its two
 * keys goes up: the product's own number, never a copy.
 */
const FACING_WINDOW_MS = BALANCE.restaurant.diagonalFacingWindowMs;
/** Wire facings (`KitchenDir`): 3 right, 4 down-right, 7 left, 8 up-left. */
const RIGHT = 3;
const DOWN_RIGHT = 4;
const UP_LEFT = 8;

/**
 * The kitchen's movement as a player presses it (owner 2026-11-26: "has
 * really high latency"), on day 1 of the Solo run, from the chef's spawn in
 * the Open Kitchen's empty floor. Each trial is undone by the next one (right
 * then left, down-right then up-left), so the chef stays in that floor.
 *
 * - From rest, a key or the stick moves the chef within the machine's next
 *   tick: at most a 50 ms tick and the frame that draws it.
 * - Letting go of one key of a diagonal turns the chef as fast as a press
 *   starts it: the movement is never held back.
 * - Only the FACING waits: two keyups closer than the window leave the chef
 *   facing the diagonal, a key held past it turns them to it. "Held past it"
 *   is judged on what the game read (`releaseFacingWanted`): the keyups'
 *   own stamps, or a frame that read the key still held alone after the
 *   window was up. The gap asked for is only a command; the runner delivers
 *   another one (60 ms asked, 83 ms stamped on run 46713486014).
 * - A stick that comes back to center through a cardinal keeps the diagonal
 *   facing, slowly (the octant's hysteresis) or quickly (the window).
 *
 * The numbers go to the report as an attachment and the log, before any
 * assertion, so a failing run still says what it measured.
 */
async function measureKitchenMovement(page: Page): Promise<void> {
  await installKitchenProbe(page);
  await waitChefRested(page);
  const keyStart: InputLatency[] = [];
  for (const key of [
    'ArrowRight',
    'ArrowLeft',
    'ArrowRight',
    'ArrowLeft',
    'ArrowRight',
    'ArrowLeft',
  ]) {
    keyStart.push(await keyStartFrames(page, key));
  }
  const turn: InputLatency[] = [];
  for (const [h, v] of [
    ['ArrowRight', 'ArrowDown'],
    ['ArrowLeft', 'ArrowUp'],
    ['ArrowRight', 'ArrowDown'],
    ['ArrowLeft', 'ArrowUp'],
  ]) {
    turn.push(await diagonalTurnFrames(page, h, v));
  }
  const release: (DiagonalRelease & { diagonal: number; held: number })[] = [];
  for (const [gap, h, v, diagonal, held] of [
    [30, 'ArrowRight', 'ArrowDown', DOWN_RIGHT, RIGHT],
    [60, 'ArrowLeft', 'ArrowUp', UP_LEFT, LEFT],
    [120, 'ArrowRight', 'ArrowDown', DOWN_RIGHT, RIGHT],
    [30, 'ArrowLeft', 'ArrowUp', UP_LEFT, LEFT],
    [60, 'ArrowRight', 'ArrowDown', DOWN_RIGHT, RIGHT],
    [120, 'ArrowLeft', 'ArrowUp', UP_LEFT, LEFT],
  ] as const) {
    release.push({
      ...(await diagonalReleaseFacing(page, h, v, gap)),
      diagonal,
      held,
    });
  }
  await installVirtualPad(page);
  let stickStart: InputLatency[] = [];
  let slowReturn = 0;
  let quickReturn = 0;
  try {
    stickStart = [
      await stickStartFrames(page, 1, 0),
      await stickStartFrames(page, -1, 0),
      await stickStartFrames(page, 1, 0),
      await stickStartFrames(page, -1, 0),
    ];
    // Down-right, back to center through 108°: inside the right octant's
    // own 45°, ten frames there — longer than the window.
    slowReturn = await stickReturnFacing(page, 0.7, 0.7, [
      { x: 0.45, y: 0.15, frames: 10 },
    ]);
    // Up-left, a spring's quick return: three frames, the last two in the left octant.
    quickReturn = await stickReturnFacing(page, -0.7, -0.7, [
      { x: -0.55, y: -0.35, frames: 1 },
      { x: -0.45, y: -0.15, frames: 1 },
      { x: -0.25, y: -0.05, frames: 1 },
    ]);
  } finally {
    await restoreVirtualPad(page);
  }
  const report = {
    keyStart,
    turn,
    release,
    stickStart,
    slowReturn,
    quickReturn,
  };
  console.log(`[kitchen-input] ${JSON.stringify(report)}`);
  await test
    .info()
    .attach('kitchen-input.json', {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    });

  // A tick (50 ms, three frames at 60 Hz) and the frame that draws it; one more for a late tick.
  for (const { frames } of [...keyStart, ...stickStart])
    expect
      .soft(frames, 'frames from input to a moved chef')
      .toBeLessThanOrEqual(5);
  for (const { frames } of turn)
    expect
      .soft(frames, 'frames from letting go of a diagonal to the turn')
      .toBeLessThanOrEqual(5);
  expect
    .soft(release.filter(r => releaseFacingWanted(r) !== null).length, 'release trials the rule decides')
    .toBeGreaterThan(0);
  for (const r of release) {
    const want = releaseFacingWanted(r);
    // The window ran out inside the one frame's own work: either is the rule.
    if (want === null) continue;
    const alone = r.aloneMs
      ? `, the key read alone until ${Math.round(r.aloneMs.from)}-${Math.round(r.aloneMs.to)} ms`
      : ', both read on one frame';
    expect
      .soft(
        r.face,
        `keyups ${Math.round(r.measuredGapMs)} ms apart by their stamps (asked ${r.gapMs})${alone}; window ${FACING_WINDOW_MS} ms`,
      )
      .toBe(want === 'held' ? r.held : r.diagonal);
  }
  expect
    .soft(slowReturn, 'a stick back to center through the right octant')
    .toBe(DOWN_RIGHT);
  expect.soft(quickReturn, 'a stick springing back to center').toBe(UP_LEFT);
}

/**
 * The facing a released diagonal leaves, by the product's rule
 * (`steerFacing`): the half held last once it was held alone for the
 * window, the diagonal otherwise. Held alone that long means either the two
 * keyups' stamps are the window apart, or a frame read the second key still
 * down after the window had run out (its keyup not in yet). That frame read
 * its input somewhere inside `aloneMs`; null when the window ended in there
 * and the stamps alone do not decide.
 */
function releaseFacingWanted(r: DiagonalRelease): 'held' | 'diagonal' | null {
  if (r.measuredGapMs >= FACING_WINDOW_MS) return 'held';
  if (!r.aloneMs || r.aloneMs.to < FACING_WINDOW_MS) return 'diagonal';
  return r.aloneMs.from >= FACING_WINDOW_MS ? 'held' : null;
}

interface CafeLight {
  phase: string;
  ambient: number;
  sconces: number[];
  lightMap: { visible: boolean; mode: string };
}

/**
 * The room's light through the day (owner 2026-11-26), on the real renderer:
 * the day's progress pinned at morning, noon, evening and night
 * (`__pmdTestApi.restaurantLight`), a still of each attached to the report,
 * and the town phase, the ambient and the sconces read back. Then the service
 * drives it again. The pin is a still's, not a shortcut: the light's
 * progression on the service clock is `cafe-daylight.spec.ts`'s.
 */
async function captureCafeLight(page: Page): Promise<void> {
  const shots: [string, number][] = [
    ['morning', 0],
    ['day', 0.3],
    ['evening', 0.7],
    ['night', 1],
  ];
  const seen: CafeLight[] = [];
  for (const [name, progress] of shots) {
    const light = (await page.evaluate(
      (p: number) => (window as any).__pmdTestApi.restaurantLight(p),
      progress
    )) as CafeLight;
    // Two frames: the map redraws in the scene's update, the canvas shows it on the next render.
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        )
    );
    // A lamp lights after its own seeded stagger on the scene clock
    // (`igniteDelayMs`), so two frames into the night one sconce can
    // still be dark. Wait on the lamps, not on a number of frames.
    if (name === 'night') {
      await page.waitForFunction(() => {
        const now = (window as any).__pmdTestApi.restaurantLight() as {
          sconces: number[];
        } | null;
        return (
          !!now &&
          now.sconces.length > 0 &&
          now.sconces.every((level) => level > 0)
        );
      });
    }
    const body = await page.screenshot();
    await test
      .info()
      .attach(`cafe-light-${name}.png`, { body, contentType: 'image/png' });
    // The PR's stills: kept on a pass too when asked for.
    if (process.env['PMD_E2E_STILLS_DIR'])
      writeFileSync(
        join(process.env['PMD_E2E_STILLS_DIR'], `cafe-light-${name}.png`),
        body
      );
    seen.push(
      (await page.evaluate(() =>
        (window as any).__pmdTestApi.restaurantLight()
      )) as CafeLight
    );
    expect(light).not.toBeNull();
  }
  console.log(
    `[cafe-light] ${JSON.stringify(
      seen.map((l) => ({
        phase: l.phase,
        ambient: l.ambient.toString(16),
        sconces: l.sconces,
        map: l.lightMap,
      }))
    )}`
  );
  expect(seen.map((l) => l.phase)).toEqual([
    'morning',
    'day',
    'evening',
    'night',
  ]);
  const luma = (c: number) =>
    0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255);
  expect(luma(seen[3].ambient)).toBeLessThan(luma(seen[2].ambient));
  expect(luma(seen[2].ambient)).toBeLessThanOrEqual(luma(seen[1].ambient));
  // The lamps are out by day and lit by night, and the map is drawn at night.
  expect(seen[1].sconces.every((level) => level === 0)).toBe(true);
  expect(seen[3].sconces.every((level) => level > 0)).toBe(true);
  expect(seen[3].lightMap.visible).toBe(true);
  await page.evaluate(() =>
    (window as any).__pmdTestApi.restaurantLight('follow')
  );
}

/** Where on the page the lobby's walk-up `key` stands (`__pmdTestApi.districtStations()`), for a real click. */
async function lobbyStationPoint(
  page: Page,
  key: string
): Promise<[number, number]> {
  const read = () =>
    page.evaluate((want: string) => {
      const api = (window as any).__pmdTestApi;
      const station = api
        .districtStations()
        ?.stations.find((s: { key: string }) => s.key === want);
      return station ? api.worldClientPoint(station.x, station.y) : null;
    }, key);
  // The camera may still be settling on the room when this is asked (seen
  // once locally, 2026-12-01: off the canvas, then in plain view a frame
  // later), so wait for the station to be on it rather than read it once.
  // A station under the chat log waits out the folded log's fade too
  // (`foldChatLog`, `BALANCE.chatIdleFadeMs` of real time).
  await expect
    .poll(async () => (await read())?.onCanvas, {
      message: `the ${key} is on the canvas`,
      timeout: 15_000,
    })
    .toBe(true);
  const point = (await read())!;
  return [point.x, point.y];
}

/**
 * Movement parity on shift (owner 2026-11-26), day 1 of the Solo run.
 *
 * - Sprint: the chef's pace with a real Shift, and with the virtual pad's Ⓑ,
 *   over the machine's own ticks, against its walk: the walker's ratio
 *   (`chefSprintMult`).
 * - Click: a real left click on the steak crate (day 1 cooks steak alone)
 *   walks the chef across the kitchen and takes a steak, as E would there.
 * - Tap: a real tap on a free counter puts it down, and a tap on that
 *   counter takes it back.
 */
async function sprintAndClickOnShift(page: Page): Promise<void> {
  const pace: Record<string, ChefPace> = {};
  pace['keys walk'] = await chefPace(page, 'keys', false);
  pace['keys sprint'] = await chefPace(page, 'keys', true);
  await installVirtualPad(page);
  try {
    pace['pad walk'] = await chefPace(page, 'stick', false);
    pace['pad sprint'] = await chefPace(page, 'stick', true);
  } finally {
    await restoreVirtualPad(page);
  }
  console.log(`[cafe-sprint] chef units/tick: ${JSON.stringify(pace)}`);

  const grid = await kitchenGrid(page);
  const crate = grid.stations.find(
    (s) => s.kind === 'crate' && s.crate === 'steak'
  );
  expect(crate, "day 1's steak crate").toBeDefined();
  // The trials above leave the chef where the machine's timing put it, and a
  // chef already in reach of the crate is served with no walk (the deploy
  // runner, run 46789465463: moved 0). This click's subject is the walk.
  await standChefAwayFrom(page, grid, crate!.c, 3, 'the steak crate');
  const point = await cellClientPoint(
    page,
    grid,
    [crate!.c],
    'the steak crate'
  );
  const before = (await cafe(page))!.chefs[0];
  expect(before.held).toBe(-1);
  await page.mouse.click(point.x, point.y);
  await waitChefHolding(page, true, 'a click on the steak crate');
  const took = (await cafe(page))!.chefs[0];
  console.log(
    `[cafe-click] click walked the chef from (${before.x},${before.y}) to (${took.x},${took.y}) facing ${took.face}; the click walk: ${JSON.stringify((await kitchenGrid(page)).clickTrace)}`
  );
  expect(
    Math.hypot(took.x - before.x, took.y - before.y),
    'the click walked the chef there'
  ).toBeGreaterThan(U);
  expect(
    Math.max(
      Math.abs(Math.floor(took.x / U) - (crate!.c % grid.w)),
      Math.abs(Math.floor(took.y / U) - Math.floor(crate!.c / grid.w))
    )
  ).toBeLessThanOrEqual(1);

  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setTouchEmulationEnabled', {
      enabled: true,
      maxTouchPoints: 5,
    });
    const free = grid.stations
      .filter((s) => s.kind === 'counter' && s.holds.length === 0)
      .map((s) => s.c);
    const counter = await cellClientPoint(
      page,
      grid,
      free,
      'a free counter',
      true
    );
    await tap(cdp, counter);
    await waitChefHolding(page, false, 'a tap on a free counter');
    expect(
      (await kitchenGrid(page)).stations.find((s) => s.c === counter.cell)!
        .holds
    ).toHaveLength(1);
    await tap(cdp, counter);
    await waitChefHolding(
      page,
      true,
      'a tap on the counter with the steak on it'
    );
    expect(
      (await kitchenGrid(page)).stations.find((s) => s.c === counter.cell)!
        .holds
    ).toHaveLength(0);
  } finally {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await cdp.detach();
  }

  // The walker's ratio, on the machine's integer table (`chefMoveSpeed` × `chefSprintMult`).
  for (const how of ['keys', 'pad']) {
    expect
      .soft(pace[`${how} sprint`].sprinting, `${how}: the machine ran the chef`)
      .toBe(true);
    expect
      .soft(pace[`${how} walk`].sprinting, `${how}: a walk is a walk`)
      .toBe(false);
    expect.soft(pace[`${how} walk`].unitsPerTick, `${how}: the walk`).toBe(128);
    expect
      .soft(pace[`${how} sprint`].unitsPerTick, `${how}: the sprint`)
      .toBe(192);
  }
}

/** Standard-mapping pad buttons (`LibGamepadButton`): A, B, d-pad down. */
const PAD_A = 0;
const PAD_B = 1;
const PAD_DOWN = 13;
/** Bubbles in the café draw under the kitchen's prompts and rings (`stationLabel` 50, prompts at 49). */
const KITCHEN_UI_DEPTH = 49;

interface BubbleView {
  speakerId: string;
  metrics: { depth: number } | null;
}

/** The index of the song-list row that has focus, or -1. */
function focusedRow(list: Locator): Promise<number> {
  return list.evaluate((root) =>
    Array.from(root.querySelectorAll('[role="option"]')).indexOf(
      document.activeElement as Element
    )
  );
}

/**
 * The head chef's song list between services (owner 2026-11-26): alone in
 * the café the player is its head chef, the radio's walk-up opens the list,
 * and real keys, then a virtual pad, move, pick and close it. What the room
 * plays is read off the music service (`restaurantState().song.playing`).
 * Returns the song picked last.
 */
async function songListBetweenServices(page: Page): Promise<string> {
  const before = (await cafe(page))!.song;
  expect(
    before.isHeadChef,
    'alone in the café, the player is its head chef'
  ).toBe(true);
  expect(before.pick).toBe('');
  await page.evaluate(() => {
    void (window as any).__pmdTestApi.openDistrictStation('cafe-radio');
  });
  const list = page.locator('app-song-list-dialog');
  await expect(list).toBeVisible();
  await expect(
    list.getByText("You're the head chef", { exact: false })
  ).toBeVisible();
  const rows = list.getByRole('option');
  // The cursor starts on what plays: the café's own song, and focus is on it, ringed.
  await expect(rows.first()).toBeFocused();
  await expect(rows.first()).toHaveAttribute('aria-selected', 'true');

  // Real keys: two down, Enter.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(2)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(rows.nth(2)).toHaveAttribute('aria-selected', 'true');
  await expect
    .poll(async () => (await cafe(page))!.song.pick, {
      message: 'Enter picked no song',
    })
    .not.toBe('');
  const byKeys = (await cafe(page))!.song.pick;
  await expect
    .poll(async () => (await cafe(page))!.song.playing, {
      message: 'the room never played the pick',
    })
    .toBe(byKeys);
  await expect(list.locator('.notice')).toContainText('Playing for everyone');

  // A virtual pad: the d-pad down, A, then B to close.
  await installVirtualPad(page);
  try {
    const from = await focusedRow(list);
    await pressPadButton(page, PAD_DOWN);
    await expect
      .poll(() => focusedRow(list), {
        message: 'the d-pad did not move the cursor',
      })
      .toBeGreaterThan(from);
    const at = await focusedRow(list);
    await pressPadButton(page, PAD_A);
    await expect(rows.nth(at)).toHaveAttribute('aria-selected', 'true');
    await expect
      .poll(async () => (await cafe(page))!.song.pick, {
        message: 'A picked no new song',
      })
      .not.toBe(byKeys);
    await pressPadButton(page, PAD_B);
    await expect(list).toBeHidden();
  } finally {
    await restoreVirtualPad(page);
  }
  const picked = (await cafe(page))!.song;
  expect(picked.listOpen).toBe(false);
  await expect
    .poll(async () => (await cafe(page))!.song.playing)
    .toBe(picked.pick);

  // A Quick Chat line bubbles over the walker here too.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const api = (window as any).__pmdTestApi;
          if (api.chatReady()) api.sendChat('context.wait');
          return (api.chatBubbles() as BubbleView[]).some(
            (bubble) => bubble.speakerId === 'self'
          );
        }),
      { message: 'no chat bubble over the walker in the café' }
    )
    .toBe(true);
  return picked.pick;
}

/**
 * The song list during the Solo run's first day: the run took the pick the
 * café had onto its dial, the chef's press on the radio opens the list
 * (`ia` on the radio's cell, the intent E sends there), and real keys pick
 * the next stop, which plays at once, and close it with the day still
 * running. A chat line then bubbles over the chef, under the kitchen's marks.
 */
async function songListInService(page: Page, lobbyPick: string): Promise<void> {
  await expect
    .poll(async () => (await cafe(page))!.song.playing, {
      message: "the run did not carry the café's pick",
    })
    .toBe(lobbyPick);
  const view = (await cafe(page))!;
  const carried = view.radioAt!;
  expect(carried, 'the dial stands on the carried pick').toBeGreaterThan(0);
  const rows = view.layout!.rows;
  const y = rows.findIndex((row) => row.includes('M'));
  const radioCell = y * rows[0].length + rows[y].indexOf('M');
  expect(
    await page.evaluate(
      (c: number) =>
        (window as any).__pmdTestApi.restaurantIntent({ kind: 'ia', c }),
      radioCell
    )
  ).toBe(true);
  const list = page.locator('app-song-list-dialog');
  await expect(list).toBeVisible();
  const options = list.getByRole('option');
  await expect(options.nth(carried)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => (await cafe(page))!.radioAt, {
      message: 'Enter did not turn the dial',
    })
    .toBe(carried + 1);
  await expect
    .poll(async () => (await cafe(page))!.song.playing)
    .not.toBe(lobbyPick);
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(page.locator('app-restaurant-pause')).toBeHidden();
  expect((await cafe(page))!.phase).toMatch(/^(service|lastOrders)$/);

  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const api = (window as any).__pmdTestApi;
          if (api.chatReady()) api.sendChat('context.wait');
          return (
            (api.chatBubbles() as BubbleView[]).find(
              (bubble) => bubble.speakerId === 'self'
            )?.metrics?.depth ?? null
          );
        }),
      { message: 'no chat bubble over the chef during the service' }
    )
    .not.toBeNull();
  const depth = await page.evaluate(
    () =>
      ((window as any).__pmdTestApi.chatBubbles() as BubbleView[]).find(
        (bubble) => bubble.speakerId === 'self'
      )?.metrics?.depth ?? null
  );
  expect(depth!, 'the bubble draws over the prompts and rings').toBeLessThan(
    KITCHEN_UI_DEPTH
  );
}

async function click(button: Locator): Promise<void> {
  await expect(button).toBeVisible();
  await button.click();
}

/**
 * The Recipes page (Discord 2026-12-24) from the pause: today's menu first,
 * scrolled by a real arrow key and by the pad's d-pad, and closed by Escape
 * and by Ⓑ, each back to the pause and not to the kitchen.
 */
async function readRecipes(page: Page, pause: Locator): Promise<void> {
  const recipes = page.locator('app-restaurant-recipes');
  const scrolled = () =>
    recipes
      .locator('[data-pmd-scroll-region]')
      .first()
      .evaluate((el) => el.scrollTop);
  const open = async () => {
    await click(pause.getByRole('button', { name: 'Recipes', exact: true }));
    await expect(
      recipes.getByRole('heading', { name: "On today's menu" })
    ).toBeVisible();
    expect(await scrolled()).toBe(0);
  };
  await open();
  // From the title, one press takes the scroll bar and the next one scrolls:
  // `DialogService`'s walk, as on every dialog that is only read.
  await page.keyboard.press('ArrowDown');
  await expect(recipes.getByRole('scrollbar')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect.poll(scrolled).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(recipes).toBeHidden();
  await expect(pause).toBeVisible();

  await installVirtualPad(page);
  try {
    await open();
    await pressPadButton(page, PAD_DOWN);
    await expect(recipes.getByRole('scrollbar')).toBeFocused();
    await pressPadButton(page, PAD_DOWN);
    await expect.poll(scrolled).toBeGreaterThan(0);
    await pressPadButton(page, PAD_B);
    await expect(recipes).toBeHidden();
    await expect(pause).toBeVisible();
  } finally {
    await restoreVirtualPad(page);
  }
}

test.describe.configure({ mode: 'serial' });
test.describe("Spinda's Café, door to door (doc 45 §8.4)", () => {
  test.afterEach(({ game }, testInfo) => unfoldChatLog(game.page, testInfo));

  test('walk in, work the shift with a real E at a crate, then Solo, the pause, and Leave onto the grounds', async ({
    game,
  }) => {
    test.slow(); // A forty-second service on the machine's real clock — see the header.
    const { page } = game;
    await game.skipWithoutAssets(['feature/district/north.png']);

    // The door is open (the feature's beat); the kitchen is not (the
    // tutorial is unworked) — a fresh save's first visit.
    await page.evaluate(() =>
      (window as any).__pmdTestApi.markStoryBeat('act1.awakening')
    );
    await page.evaluate(() =>
      (window as any).__pmdTestApi.markStoryBeat('square.restaurant')
    );
    await enterNorth(page);
    await waitForPlayerControl(page, 30_000);
    // The Guild Grounds' walk and sprint: the pace the café must match.
    // A key held before the walker exists is never seen down: stand first.
    await requirePlayerPos(page, 'the Guild Grounds');
    await waitForPlayerControl(page, 30_000);
    const grounds = {
      walk: await walkerPace(page, 'ArrowLeft', false),
      sprint: await walkerPace(page, 'ArrowRight', true),
    };

    // ── in through the door ──
    // Not awaited: the handler resolves after the transition it starts.
    await page.evaluate(() => {
      void (window as any).__pmdTestApi.openDistrictStation('restaurant');
    });
    await waitForScene(page, 'RestaurantScene');
    await requirePlayerPos(page, 'the café floor');
    expect((await cafe(page))?.phase).toBe('lobby');
    // Walking in is the title card (§16.5), and a player looks around first.
    // The card owns input from the moment it opens, which can be before the
    // walker's first free frame (the records read that opens it raced the
    // scene's first frames at four workers), so the walker's control is
    // asserted once the card is closed, not before it opens.
    const title = page.locator('app-restaurant-title');
    await click(
      title.getByRole('button', { name: 'Look around', exact: true })
    );
    await expect(title).toBeHidden();
    await waitForPlayerControl(page, 30_000);

    // ── the lobby moves like the grounds: the same walk and sprint, in body widths ──
    const room = {
      walk: await walkerPace(page, 'ArrowRight', false),
      sprint: await walkerPace(page, 'ArrowLeft', true),
    };
    console.log(
      `[cafe-sprint] walker: grounds ${JSON.stringify(
        grounds
      )}; café lobby ${JSON.stringify(room)}`
    );
    expect(room.sprint.bodyWidthsPerSecond).toBeCloseTo(
      grounds.sprint.bodyWidthsPerSecond,
      6
    );
    expect(room.walk.bodyWidthsPerSecond).toBeCloseTo(
      grounds.walk.bodyWidthsPerSecond,
      6
    );
    expect(room.sprint.pxPerSecond / room.walk.pxPerSecond).toBeCloseTo(
      grounds.sprint.pxPerSecond / grounds.walk.pxPerSecond,
      6
    );

    // ── Spinda's shift ──
    expect(
      await page.evaluate(
        (seconds: number) =>
          (window as any).__pmdTestApi.restaurantTutorialSeconds(seconds),
        TUTORIAL_SECONDS
      )
    ).toBe(true);
    // A real click on the chef's table: the walker walks up to it, and it
    // does what [E] does there (Spinda asks for a hand). The table is in
    // the bottom-left, under the docked chat log, which stays expanded at
    // rest since #6941: folded, it fades to its footer and leaves the table
    // clear, as a player folds it to click there (unfolded in afterEach).
    await foldChatLog(page);
    await page.mouse.click(...(await lobbyStationPoint(page, 'chef-table')));
    await readStory(page);
    await click(page.getByRole('button', { name: "Let's cook" }));
    // The doors are open: serving, or already on last orders on a slow box.
    await expect
      .poll(async () => (await cafe(page))?.phase, { timeout: 30_000 })
      .toMatch(/^(service|lastOrders)$/);

    // To the apple crate: left along the chef floor to the wall, then up
    // against the crate row — which leaves the chef FACING the crate.
    await walkChef(page, LEFT);
    const atCrate = await walkChef(page, UP);
    expect(
      Math.floor(atCrate.x / U),
      'the chef stopped short of the crate column'
    ).toBe(APPLE_CRATE.col);
    expect(
      Math.floor(atCrate.y / U),
      'the chef is not on the row below the crates'
    ).toBe(APPLE_CRATE.row + 1);
    expect(atCrate.face).toBe(UP);
    expect(atCrate.held).toBe(-1);

    // THE seam: a real key, through Phaser's window listener, to an `ia`.
    await page.keyboard.press('e');
    await expect
      .poll(async () => (await cafe(page))!.chefs[0].held, {
        message: "E at the apple crate put nothing in the chef's hands",
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(0);

    // The doors close on the machine's clock, and the day closes once the
    // room is empty (owner playtest 2026-11-15). The shift runs relaxed
    // patience, so a customer nobody feeds would hold it open for the
    // whole `closingMaxSeconds` cap: the crew bot cooks for whoever came
    // in. The seam above was the subject; it is off again once the day is.
    // The bound covers the shift, the whole cap and the walk out even if
    // the bot leaves a table unfed: 40 s + 90 s + a margin.
    expect(
      await page.evaluate(() =>
        (window as any).__pmdTestApi.restaurantBot(true)
      )
    ).toBe(true);
    await expect
      .poll(async () => (await cafe(page))?.phase, {
        timeout: 180_000,
        intervals: [500],
      })
      .toBe('ended');
    expect(
      await page.evaluate(() =>
        (window as any).__pmdTestApi.restaurantBot(false)
      )
    ).toBe(true);
    await click(page.getByRole('button', { name: 'Thanks, Spinda!' }));
    await readStory(page);
    await waitForPlayerControl(page, 30_000);

    // ── the head chef's song, between services (owner 2026-11-26) ──
    const lobbyPick = await songListBetweenServices(page);

    // ── Solo (§12): the kitchen is open now, and the chef's table is the lobby ──
    await page.evaluate(() => {
      void (window as any).__pmdTestApi.openDistrictStation('chef-table');
    });
    const lobby = page.locator('app-restaurant-lobby-dialog');
    await click(lobby.getByRole('button', { name: 'Solo', exact: true }));
    await expect(lobby).toBeHidden();

    // Day 1's card holds a solo runner until the player has read it: the
    // machine stands at its first tick while the card is up.
    const card = page.locator('app-restaurant-day-card');
    await expect(card).toBeVisible();
    const held = (await cafe(page))!;
    expect(held.run?.day).toBe(1);
    expect(held.phase).toBe('countdown');
    // Any key starts the day — after the card's own grace, so press until it goes.
    await expect(async () => {
      if (await card.isVisible()) await page.keyboard.press('Space');
      await expect(card).toBeHidden({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await expect
      .poll(async () => (await cafe(page))!.tick, {
        message: 'the day card let go and the day never started',
      })
      .toBeGreaterThan(held.tick);

    // ── moving the chef with real keys and a pad (owner 2026-11-26) ──
    await expect
      .poll(async () => (await cafe(page))?.phase, { timeout: 15_000 })
      .toBe('service');
    // The day's ribbon and badge stand in the clock's row, never under it
    // over the counters' pictures (Discord 2026-12-24).
    const under = await page.evaluate(() => {
      const bottom = (part: string) =>
        document
          .querySelector(`app-restaurant-hud ${part}`)!
          .getBoundingClientRect().bottom;
      return Math.max(bottom('.ribbon'), bottom('.badge')) - bottom('.clock');
    });
    expect(under).toBeLessThanOrEqual(1);
    await measureKitchenMovement(page);
    await sprintAndClickOnShift(page);
    await captureCafeLight(page);
    await songListInService(page, lobbyPick);

    // A real Escape, through Phaser's listener, is the solo pause (the
    // scene ignores the Escape that closed a dialog, so press until it opens).
    const pause = page.locator('app-restaurant-pause');
    await expect(async () => {
      if (await pause.isVisible()) return;
      // JustDown is sampled by the scene frame. A zero-duration press
      // can release (and clear it) before Phaser samples the key.
      await page.keyboard.down('Escape');
      try {
        await expect(pause).toBeVisible({ timeout: 1500 });
      } finally {
        await page.keyboard.up('Escape');
      }
    }).toPass({ timeout: 15_000 });
    // Paused is a runner flag: no tick passes while the menu is up.
    const paused = (await cafe(page))!.tick;
    await expect(
      pause.getByRole('button', { name: 'Resume', exact: true })
    ).toBeVisible();
    expect((await cafe(page))!.tick).toBe(paused);

    await readRecipes(page, pause);
    expect((await cafe(page))!.tick).toBe(paused);

    // ── out, from the pause: Leave, and yes (day 1 has no checkpoint to keep) ──
    await click(pause.getByRole('button', { name: 'Leave', exact: true }));
    const ask = page.getByRole('alertdialog', { name: 'Leave the café?' });
    await click(ask.getByRole('button', { name: 'Leave', exact: true }));
    await waitForScene(page, 'DistrictNorthScene');
    const out = await requirePlayerPos(page, 'the Guild Grounds');
    expect(
      Math.hypot(out.x - CAFE_DOOR.x, out.y - CAFE_DOOR.y),
      `landed at (${out.x},${out.y}), not by the café's door`
    ).toBeLessThan(48);
    expect(
      Math.hypot(out.x - CAFE.x, out.y - CAFE.y),
      'landed inside the café door prompt, where a held press re-enters'
    ).toBeGreaterThanOrEqual(PROMPT_RADIUS);
    await waitForPlayerControl(page, 30_000);
    expect(await playerPos(page)).not.toBeNull();
    expect(
      await page.evaluate(() => (window as any).__pmdTestApi.currentScene())
    ).toBe('DistrictNorthScene');
  });
});
