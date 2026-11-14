# Unblock: "Your tutorial skip could not finish" on every Play

For a player whose main-menu Play shows *"Your tutorial skip could not
finish. Your saved progress is kept. Please try again before continuing."*
every time, on a build without the convergent recovery (before #4004 deploys).

## What is stuck, and why clearing it loses nothing server-side

A tutorial skip writes ONE local-only row first, the settlement
(`pmdRunState` id `tutorial-skip`, `DatabaseService.beginTutorialSkipSettlement`),
and then replays it step by step: the run's money, the members' XP, the run's
items, the starter plot, the two act-1 beats, the completion stamp. Play
replays it again every time (`TutorialSkipService.recoverPending`), and on the
old build one step that cannot finish blocks Play forever.

That row is **never in the cloud save**. `buildSaveBlob` leaves it out and
`importBlob` deletes it. So deleting it changes nothing on api-time: the
`pmd/save` snapshot, the Guild Register, the vault and the market are all
left as they are.

What deleting it costs, on this device only: whichever steps had **not** run
yet. At most that is the tutorial run's own haul (its money, its XP and the
items picked up on the floor) and the skip's story stamps. If the stamps were
not written, Play sends the player back into the tutorial, where they can
skip again or play it through (about five minutes). Step 1 below shows which
steps already ran before anything is deleted.

## The steps (Chrome or Edge DevTools, on the game's own site)

Close every other pmd-online tab first. Open the console on the main menu.
Each collection lives in its own IndexedDB database named
`rxdb-dexie-pmd_online_db--<schema version>--<collection>`, and the snippets
pick the newest version, which is the one the running build opened.

**1. Read only: print what is pending.** Paste this and keep the output. It
names the step that blocked, which the fix's report needs.

```js
(async () => {
  const open = n => new Promise((ok, no) => { const r = indexedDB.open(n); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const get = (db, id) => new Promise((ok, no) => { const r = db.transaction('docs').objectStore('docs').get(id); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const names = (await indexedDB.databases()).map(d => d.name);
  const find = c => names.map(n => [n, new RegExp(`^rxdb-dexie-pmd_online_db--(\\d+)--${c}$`, 'i').exec(n)]).filter(([, m]) => m)
    .sort((a, b) => b[1][1] - a[1][1])[0]?.[0];
  const runDb = await open(find('pmdRunState')), row = await get(runDb, 'tutorial-skip'); runDb.close();
  const s = row && row._deleted !== '1' ? row.tutorialSkipSettlement : null;
  if (!s) return console.log('No pending tutorial skip: this is not the blocker.');
  const profDb = await open(find('pmdProfile')), profile = await get(profDb, 'main'); profDb.close();
  const rosDb = await open(find('pmdRoster'));
  const members = await Promise.all(s.members.map(async m => ({ id: m.id, inRoster: !!(await get(rosDb, m.id)) }))); rosDb.close();
  const homeDb = await open(find('pmdHome')), home = await get(homeDb, 'main'); homeDb.close();
  const flags = Object.fromEntries(Object.entries(profile?.storyFlags ?? {}).filter(([k]) => k.startsWith('tutorial') || k.startsWith('act1') || k === 'square-plot'));
  console.log(JSON.stringify({ settlement: s, members, homeTier: home?.tier ?? null, flags }, null, 2));
})();
```

**2. Delete the pending row.** Only after step 1 printed a settlement.

```js
(async () => {
  const name = (await indexedDB.databases()).map(d => [d.name, /^rxdb-dexie-pmd_online_db--(\d+)--pmdRunState$/i.exec(d.name)])
    .filter(([, m]) => m).sort((a, b) => b[1][1] - a[1][1])[0]?.[0];
  if (!name) return console.log('No run-state database found.');
  const db = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  await new Promise((ok, no) => { const t = db.transaction('docs', 'readwrite'); t.objectStore('docs').delete('tutorial-skip'); t.oncomplete = ok; t.onerror = () => no(t.error); });
  db.close(); console.log('Cleared. Reload the page (F5).');
})();
```

**3. Reload the page** (F5, not Back). The tab's database cache still holds
the row until the page reloads. Then press Play.

Step 1 only reads. Step 2 deletes that one row and nothing else, the same
delete RxDB's own cleanup performs. Neither step touches the network.

## After the fix deploys

None of this is needed then. A Play that cannot finish the skip says so once.
The second Play finishes the skip with whatever was already credited and
reports the step that failed (Sentry, `tutorial-skip/recovery`), so nothing
can block Play forever.
