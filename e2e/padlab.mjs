// Drives the built app in Chromium with a simulated pad behind navigator.getGamepads().
// Needs Playwright available; not part of `npm run check`. Usage: npm run build && npm run e2e [screenshot-dir]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build, preview } from 'vite';
import { CLASSIC } from '../src/config/controls-classic.ts';
import { MOVES } from '../src/config/moves.ts';
// Node cannot follow the app's extensionless imports, so bundle this one file in memory
const built = await build({ configFile: false, logLevel: 'error', build: { write: false, minify: false, lib: { entry: 'src/input/script.ts', formats: ['es'] } } });
const { performMove } = await import(`data:text/javascript;base64,${Buffer.from([built].flat()[0].output[0].code).toString('base64')}`);

const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2];
const server = await preview({ preview: { port: 4179 }, logLevel: 'error' });
const browser = await chromium.launch();
const NAMES = ['cross', 'circle', 'square', 'triangle', 'l1', 'r1', 'l2', 'r2', 'share', 'options', 'l3', 'r3', 'up', 'down', 'left', 'right', 'ps', 'touch'];
const errors = [];

async function open(mapping = 'standard', saved = null) {
  const page = await browser.newPage({ viewport: { width: 1536, height: 730 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(({ mapping, saved }) => {
    if (saved !== null && !window.sessionStorage.seeded) { window.localStorage.setItem('dojo.settings', saved); window.sessionStorage.seeded = '1'; }
    const pad = { id: 'Wireless Controller (Vendor: 054c Product: 09cc)', index: 0, connected: true, mapping, axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ value: 0, pressed: false })), rumbles: 0 };
    pad.vibrationActuator = { playEffect: async () => { pad.rumbles++; } };
    // The DualShock's motion sensors, which must be ignored.
    const motion = { id: 'Motion Sensors', index: 1, connected: true, mapping: '', axes: [0, 1, 0, 0, 0, 0], buttons: [] };
    window.testPad = pad; window.testOn = false;
    navigator.getGamepads = () => (window.testOn ? [pad, motion] : [null, null]);
  }, { mapping, saved });
  await page.goto('http://localhost:4179/');
  const set = (down = [], axes = [0, 0, 0, 0]) => page.evaluate(({ down, axes, NAMES }) => {
    window.testPad.buttons = NAMES.map((n) => ({ value: down.includes(n) ? 1 : 0, pressed: down.includes(n) }));
    window.testPad.axes = axes;
  }, { down, axes, NAMES });
  const tap = async (b, ms = 50) => { await set(Array.isArray(b) ? b : [b]); await page.waitForTimeout(ms); await set(); await page.waitForTimeout(50); };
  const connect = (on) => page.evaluate((v) => { window.testOn = v; }, on);
  const see = (t) => page.getByText(t, { exact: false }).first().waitFor({ timeout: 3000 });
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };
  return { page, set, tap, connect, see, shot };
}

const normalPad = async () => { // Normal pad, corrupt save
  const { page, set, tap, connect, see, shot } = await open('standard', '{"deadzone":"lots","checked":7');
  await see('Press any button');
  await shot('1-gate');
  await set(['cross']); await connect(true); await page.waitForTimeout(60); await set(); await page.waitForTimeout(60);
  await page.locator('[data-tab=live]').click(); await see('Do something');
  await set(['r1']); await page.waitForTimeout(60);
  await set(['r1', 'circle', 'r2'], [0.8, -0.5, 0, 0]); await page.waitForTimeout(450);
  assert.equal(await page.locator('.side .big').textContent(), 'Finesse shot');
  const box = await page.evaluate(() => [document.documentElement.scrollHeight, window.innerHeight]);
  assert.ok(box[0] <= box[1], `live screen scrolls: ${box}`);
  await shot('2-live');
  await set(); await page.waitForTimeout(80);
  await set(['circle']); await page.waitForTimeout(40); await set(['circle', 'r1']); await page.waitForTimeout(40); await set(); await page.waitForTimeout(40);
  await see('Almost Finesse shot: the modifier came');
  // Menus entirely from the pad: Checklist, then Reactions
  await tap('options', 750); await see('close the menus');
  await tap('right'); await tap('cross'); await see('working');
  await shot('3-checklist');
  await tap('right'); await tap('cross'); await see('How fast are your hands');
  await tap('down'); await tap('cross'); await see('Rep 1 of 12');
  assert.equal(await page.evaluate(() => document.body.classList.contains('menus')), false);
  for (let i = 0; i < 12; i++) {
    const name = await page.locator('.ask > .glyph').getAttribute('aria-label', { timeout: 5000 });
    await page.waitForTimeout(180);
    if (i === 3) await shot('4-reaction');
    await tap(i === 5 ? (name === 'Cross' ? 'circle' : 'cross') : name.toLowerCase());
  }
  await see('11 of 12 correct');
  await shot('5-results');
  await tap('options', 750); await tap('up'); 
  await page.locator('[data-tab=settings]').focus(); await tap('cross'); await see('Deadzone');
  await page.getByLabel('Deadzone').focus(); await tap('right'); await tap('right');
  assert.equal(await page.locator('#dz + output').textContent(), '0.14');
  await page.getByText('Test rumble').focus(); await tap('cross');
  assert.equal(await page.evaluate(() => window.testPad.rumbles), 1);
  await set([], [0.07, 0, 0.02, 0]);
  await page.getByText('Measure drift').click(); await see('Wandered 7%');
  assert.equal(await page.locator('#dz + output').textContent(), '0.10');
  await shot('6-settings');
  await page.setInputFiles('input[type=file]', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"v":1}') });
  await page.locator('.toast:visible').waitFor();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  await page.setInputFiles('input[type=file]', await dl.path().then(async (p) => ({ name: 'copy.json', mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(p) })));
  await see('Now using FC 27 Classic copy');
  await set(['l2']); await connect(false); await see('Paused. Reconnect'); await set(); await connect(true);
  await page.locator('.gate').waitFor({ state: 'hidden' });
  // Refresh keeps settings
  await page.reload(); await connect(true); await page.locator('[data-tab=settings]').click();
  assert.equal(await page.locator('#dz + output').textContent(), '0.10');
  assert.equal(await page.locator('#preset').inputValue(), 'fc27-classic-copy');
  await page.close();
};

const unknownPad = async () => { // Unknown pad goes through the wizard, buttons shuffled by one
  const { page, set, connect, see, shot } = await open('');
  await connect(true); await see('1 of 20');
  await page.waitForTimeout(250);
  await shot('7-wizard');
  for (let i = 0; i < 20; i++) {
    const axes = [0, 0, 0, 0];
    if (i >= 16) axes[i - 16] = 1;
    await set(i < 16 ? [NAMES[(i + 1) % 16]] : [], axes); await page.waitForTimeout(80);
    await set(); await page.waitForTimeout(450);
  }
  await see('Every button is set');
  await page.locator('[data-tab=live]').click();
  await set(['square']); await page.waitForTimeout(60); await set(); // physical slot 2 was taught as Circle
  await see('Shoot');
  await page.close();
};

const fakeTour = async (c, wait, expected) => { // Fake pad runs every scripted input for both control sets; keyboard fallback works
  const { page, shot } = await open();
  await page.goto('http://localhost:4179/?pad=fake');
  await page.locator('[data-tab=live]').click(); await page.locator(`[data-context=${c}]`).click();
  await page.locator('[data-tab=settings]').click(); await page.getByText('Play every input').click();
  await page.locator('[data-tab=checklist]').click(); await page.waitForTimeout(wait);
  // Not in the tour: buttons no action uses, half-pressed triggers, a full left-stick sweep.
  const missing = await page.locator('.groups li:not(.done) > span:nth-child(2)').allTextContents();
  assert.deepEqual(missing, expected);
  const box = await page.evaluate(() => [document.documentElement.scrollHeight, window.innerHeight]);
  assert.ok(box[0] <= box[1], `checklist scrolls: ${box}`);
  await shot(`8-checklist-${c}`);
  await page.close();
};

const keyboard = async () => {
  const { page, see } = await open();
  await page.locator('nav').waitFor();
  await page.keyboard.down('k'); await page.waitForTimeout(60); await page.keyboard.up('k'); await page.waitForTimeout(60);
  await page.locator('[data-tab=live]').click();
  await page.keyboard.down('q'); await page.waitForTimeout(40); await page.keyboard.down('l'); await page.waitForTimeout(80); await page.keyboard.up('l'); await page.keyboard.up('q');
  await see('Chip shot');
  await page.close();
};

const pitch = async () => {
  const { page, set, tap, connect, see, shot } = await open();
  const call = () => page.locator('.call').textContent();
  await connect(true); await page.locator('.gate').waitFor({ state: 'hidden' }); await page.locator('[data-tab=pitch]').click(); await page.waitForTimeout(400);
  await shot('9-pitch');
  // Run on goal and shoot
  await set(['r2'], [1, 0, 0, 0]); await page.waitForTimeout(900);
  await set(['r2', 'circle'], [1, 0, 0, 0]); await page.waitForTimeout(380);
  await shot('10-charging');
  await set([], [1, 0, 0, 0]); await page.waitForTimeout(420); await shot('11-shot');
  await page.waitForTimeout(500); await set();
  await see('1 goal from 1 shot'); await shot('12-goal');
  // A fake must not kick
  await page.waitForTimeout(1600);
  await tap('down', 60); await page.waitForTimeout(300);
  await set(['circle'], [0, 1, 0, 0]); await page.waitForTimeout(150); await set([], [0, 1, 0, 0]); await page.waitForTimeout(40);
  await set(['cross'], [0, 1, 0, 0]); await page.waitForTimeout(60); await set([], [0, 1, 0, 0]); await page.waitForTimeout(400); await set();
  assert.equal(await call(), 'Fake');
  assert.equal(await page.locator('.tally').textContent(), '');
  // Tuning from the pad only
  await tap('options', 750); await see('close the menus');
  await tap('down'); await tap('cross'); await see('Running');
  await page.locator('#tune-jogSpeed').focus();
  await set(['right']); await page.waitForTimeout(700); await set(); await page.waitForTimeout(60);
  const jog = Number(await page.locator('#tune-jogSpeed').inputValue());
  assert.ok(jog > 5.2, `holding right should keep moving the slider: ${jog}`);
  await tap('down'); assert.equal(await page.evaluate(() => document.activeElement.id), 'tune-controlledSpeed');
  await shot('13-tuning');
  await page.setInputFiles('.panel input[type=file]', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('nope') }); await see('not a DOJO tuning file');
  await page.reload(); await connect(true); await page.locator('.gate').waitFor({ state: 'hidden' });
  await page.locator('[data-tab=pitch]').click(); await page.getByText('Tune the feel').click();
  assert.equal(Number(await page.locator('#tune-jogSpeed').inputValue()), jog);
  await page.getByRole('button', { name: 'Reset' }).click();
  assert.equal(await page.locator('#tune-jogSpeed').inputValue(), '5');
  // Menus opened mid-sprint, then a dropout: nothing may stay held
  await set(['r2'], [1, 0, 0, 0]); await page.waitForTimeout(200); await connect(false); await see('Paused. Reconnect'); await set(); await connect(true);
  await page.locator('.gate').waitFor({ state: 'hidden' });
  // Cost of a frame, script and canvas calls only
  const ms = await page.evaluate(async () => {
    const real = window.requestAnimationFrame; const costs = [];
    window.requestAnimationFrame = (f) => real((t) => { const a = performance.now(); f(t); costs.push(performance.now() - a); });
    await new Promise((r) => setTimeout(r, 2000));
    window.requestAnimationFrame = real;
    return costs.sort((a, b) => a - b)[Math.floor(costs.length * 0.95)];
  });
  console.log(`Pitch frame, 95th percentile: ${ms.toFixed(1)} ms`);
  await page.close();
};

const bot = (page, set) => async (b) => {
  const go = [1, 0, 0, 0];
  if (b.type === 'press') { if (b.mods.length) { await set(b.mods); await page.waitForTimeout(40); } await set([...b.mods, b.button]); await page.waitForTimeout(50); }
  if (b.type === 'sequence') { const l = b.needsDirection ? go : undefined; await set([b.first], l); await page.waitForTimeout(40); await set([], l); await page.waitForTimeout(40); await set([b.then], l); await page.waitForTimeout(40); }
  if (b.type === 'state') { await set(b.hold, b.stick === 'moved' ? go : undefined); await page.waitForTimeout(b.minHoldMs + 80); }
  if (b.type === 'tap') { await set(b.and ? [b.button, b.and] : [b.button]); await page.waitForTimeout(60); }
  if (b.type === 'rightStick') { await set([], [0, 0, 1, 0]); await page.waitForTimeout(60); }
  await set();
};

const overload = async () => {
  const { page, set, connect, see, shot } = await open();
  await connect(true); await page.locator('.gate').waitFor({ state: 'hidden' });
  // A player who already knows three defending moves
  const attempts = ['standing-tackle', 'slide-tackle', 'switch-player'].flatMap((id, k) => Array.from({ length: 12 }, (_, i) => ({
    v: 1, id: `${id}${i}`, sessionId: 'old', at: Date.now() - 1e6 + k * 100 + i, drillId: 'combo-forge', area: 'defending', requestedActionId: id, performedActionId: id,
    result: 'hit', responseMs: 600, power: null, targetPower: null, hinted: false, nearMiss: null, inputs: [],
  })));
  await page.locator('[data-tab=settings]').click();
  await page.setInputFiles('[aria-label="Backup file"]', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ dojo: 1, attempts })) });
  await see('36 new reps');
  await page.locator('[data-tab=train]').click();
  await page.getByRole('button', { name: 'Attacking', exact: true }).click(); assert.ok(await page.getByRole('button', { name: /^Chains/ }).isDisabled());
  await page.getByRole('button', { name: 'Defending', exact: true }).click(); await see('aim 582');
  const does = bot(page, set);
  const move = (name) => CLASSIC.actions.find((x) => x.name === name && x.context === 'defend').binding;
  await page.getByRole('button', { name: /^Chains/ }).click();
  for (let i = 0; i < 3; i++) {
    await page.getByText(`${i + 1} of 12`, { exact: true }).waitFor({ timeout: 6000 }); await page.waitForTimeout(60);
    const names = await page.locator('.ask span:not(.then)').allTextContents();
    assert.equal(names.length, 2);
    if (i === 0) await shot('19-chain');
    for (const n of names) { await does(move(n)); await page.waitForTimeout(30); }
    await page.locator('[data-result=good], [data-result=slow]').waitFor();
  }
  await page.getByRole('button', { name: 'Stop' }).click();
  // Survive five, then stand still until it is over
  await page.getByRole('button', { name: /^Pressure/ }).click();
  for (let i = 0; i < 5; i++) {
    await page.locator('.ask').filter({ hasNotText: 'Hands ready' }).waitFor();
    await page.locator('.react[data-result=""]').getByText(`${i} survived. 3 lives`).waitFor({ timeout: 4000 });
    await page.waitForTimeout(40);
    if (i === 2) await shot('20-pressure');
    await does(move(await page.locator('.ask').textContent()));
  }
  await page.getByText('Last life').waitFor({ timeout: 8000 });
  await page.getByText('That is your first score to beat.').waitFor({ timeout: 8000 });
  assert.equal(await page.locator('.big').textContent(), '5 survived'); await shot('21-pressure-over');
  await page.getByRole('button', { name: 'Back' }).click(); await see('Pressure, best 5'); await shot('22-train');
  await page.close();
};

const training = async () => {
  const { page, set, tap, connect, see, shot } = await open();
  await connect(true); await page.locator('.gate').waitFor({ state: 'hidden' });
  await see('Not enough data');
  await shot('14-train-new');
  // Start a set from the pad alone
  await tap('options', 750); await see('close the menus');
  assert.ok(await page.getByRole('button', { name: /^Pressure/ }).isDisabled());
  await page.getByRole('button', { name: 'Combos', exact: true }).focus(); await tap('cross');
  const does = bot(page, set);
  let rep = 0;
  for (; rep < 20; rep++) {
    await page.getByText(`${rep + 1} of 20`, { exact: true }).waitFor({ timeout: 6000 });
    await page.waitForTimeout(80);
    const name = await page.locator('.ask').textContent();
    const a = CLASSIC.actions.find((x) => x.name === name && x.context === 'attack');
    if (rep === 0) assert.equal(await page.locator('.how .prompt').count(), 1, 'a new skill shows its hint');
    // Every seventh answer is deliberately wrong
    if (rep % 7 === 3) { await does({ type: 'press', mods: [], button: a.binding.button === 'cross' ? 'circle' : 'cross' }); await see('That was'); if (rep === 3) await shot('15-forge-wrong'); } else await does(a.binding);
  }
  await see('17 of 20'); await shot('16-forge-done');
  await page.getByRole('button', { name: 'Back' }).click(); await see('Work on this'); await shot('17-train-after');
  await page.reload(); await connect(true);
  await page.locator('[data-tab=settings]').click(); await see('20 reps saved');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Back up' }).click()]);
  const file = (await import('node:fs')).readFileSync(await dl.path());
  await page.evaluate(() => new Promise((r) => { const q = window.indexedDB.deleteDatabase('dojo'); q.onsuccess = q.onerror = q.onblocked = r; }));
  await page.reload(); await connect(true); await page.locator('[data-tab=settings]').click(); await see('0 reps saved');
  await page.setInputFiles('[aria-label="Backup file"]', { name: 'b.json', mimeType: 'application/json', buffer: file });
  await see('20 new reps'); await see('20 reps saved');
  // Power by feel
  await page.locator('[data-tab=train]').click(); await page.getByText('Power by feel').click();
  for (let i = 0; i < 3; i++) {
    await page.getByText(`${i + 1} of 15`, { exact: true }).waitFor({ timeout: 6000 });
    const [, name, pct] = /^(.*) at (\d+)%$/.exec(await page.locator('.ask').textContent());
    await set([CLASSIC.actions.find((x) => x.name === name).binding.button]); await page.waitForTimeout(Number(pct) * 10 - 15); await set();
    await page.locator('.verdict:not(:empty)').waitFor();
    if (i === 0) await shot('18-power');
  }
  assert.match(await page.locator('.verdict').textContent(), /%/);
  await connect(false); await see('Paused. Reconnect');
  await page.close();
};

const skills = async () => {
  const { page, set, connect, see, shot } = await open();
  await connect(true); await page.locator('.gate').waitFor({ state: 'hidden' });
  // Already good at two moves, so those come running in any direction
  const attempts = ['sk-ball-roll-left', 'sk-body-feint-left'].flatMap((id, k) => Array.from({ length: 12 }, (_, i) => ({ v: 1, id: `d${k}${i}`, sessionId: 'old', at: Date.now() - 1e6 + i, drillId: 'combo-forge', area: 'dribbling', requestedActionId: id, performedActionId: id,
    result: 'hit', responseMs: 1500, power: null, targetPower: null, hinted: false, nearMiss: null, inputs: [] })));
  await page.locator('[data-tab=settings]').click();
  await page.setInputFiles('[aria-label="Backup file"]', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ dojo: 1, attempts })) });
  await see('24 new reps');
  await page.locator('[data-tab=train]').click(); await page.getByRole('button', { name: 'Skills', exact: true }).click();
  await see('Essentials: 0 of 12 solid'); await see('Spicy: 0 of 10 solid'); await shot('23-skills');
  const doMove = async (wrong = false) => {
    const name = await page.locator('.ask').evaluate((el) => (el.querySelector('span') ?? el).textContent);
    const way = /up|right|left/.exec(await page.locator('.facing').textContent())[0];
    const m = MOVES.find((x) => x.name === name);
    // The page plays the whole gesture itself: driving 12 ms steps from out here would be too jerky
    await page.evaluate(({ segments, NAMES }) => new Promise((done) => {
      const t0 = performance.now(); const pad = window.testPad;
      const timer = window.setInterval(() => {
        let left = performance.now() - t0; const s = segments.find((x) => (left -= x.ms) < 0);
        pad.buttons = NAMES.map((n) => ({ value: s?.down?.includes(n) ? 1 : 0, pressed: Boolean(s?.down?.includes(n)) }));
        pad.axes = [s?.left?.x ?? 0, s?.left?.y ?? 0, s?.right?.x ?? 0, s?.right?.y ?? 0];
        if (!s) { window.clearInterval(timer); done(); }
      }, 2);
    }), { NAMES, segments: wrong ? performMove({ mods: [], code: 'D,D,D' }, way) : performMove(m, way) });
  };
  await page.getByRole('button', { name: 'Essentials', exact: true }).click();
  for (let i = 0; i < 20; i++) {
    await page.getByText(`${i + 1} of 20`, { exact: true }).waitFor({ timeout: 6000 }); await page.waitForTimeout(60);
    if (i === 1) {
      const box = await page.evaluate(() => [document.documentElement.scrollHeight, window.innerHeight]);
      assert.ok(box[0] <= box[1], `skill drill scrolls: ${box}`); await shot('24-skill-ask');
    }
    await doMove(i === 2);
    if (i === 2) { await see('The stick went back, then back'); await shot('25-skill-wrong'); }
  }
  await see('19 of 20');
  await page.getByRole('button', { name: 'Back' }).click(); await page.getByRole('button', { name: 'Feeling spicy' }).click();
  await page.getByText('1 of 20', { exact: true }).waitFor({ timeout: 6000 }); await page.waitForTimeout(60); await shot('26-spicy');
  await doMove(); await page.locator('[data-result=good], [data-result=slow]').waitFor();
  await page.getByRole('button', { name: 'Stop' }).click(); await page.getByRole('button', { name: /^Skill, then finish/ }).click();
  for (let i = 0; i < 3; i++) {
    await page.getByText(`${i + 1} of 12`, { exact: true }).waitFor({ timeout: 6000 }); await page.waitForTimeout(60);
    const then = await page.locator('.ask span').last().textContent();
    if (i === 0) await shot('27-finish');
    await doMove(); await bot(page, set)(CLASSIC.actions.find((x) => x.name === then && x.context === 'attack').binding);
    await page.locator('[data-result=good], [data-result=slow]').waitFor();
  }
  await page.close();
};

const DPAD = ['D-pad up', 'D-pad down', 'D-pad left', 'D-pad right'];
const REST = ['L2 half, then full', 'R2 half, then full', 'Left stick, all 8 directions'];
await Promise.all([
  normalPad(), unknownPad(), keyboard(), pitch(), training(), overload(), skills(),
  fakeTour('attack', 29_000, ['Share', 'Options', 'L3', 'R3', ...DPAD, ...REST]),
  fakeTour('defend', 13_000, ['Share', 'Options', 'L3', ...DPAD, ...REST, 'Double tap any button']),
]);
assert.deepEqual(errors, []);
await browser.close(); await server.close();
console.log('End-to-end passed.');
process.exit(0);
