/** Exercise the real lobby and campaign client with a local test-only account and GameRuntime. */
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from 'vite';
import { PNG } from 'pngjs';
import { launchCheckPage } from './browser.mjs';
import { PROTOCOL_VERSION, clientMessageSchema, serverMessageSchema } from '@ironfronts/protocol';

const [worldPath, outPath, requestedCountry = 'United Kingdom'] = process.argv.slice(2);
if (!worldPath || !outPath) throw new Error('Provide an isolated world package and an output path');
const root = resolve(worldPath);
const out = resolve(outPath);
const origin = 'http://127.0.0.1:3018';
const expectedRenderer = process.env.IRONFRONTS_EXPECT_RENDERER;
assert.ok(expectedRenderer === undefined || ['webgpu', 'canvas2d'].includes(expectedRenderer),
  'IRONFRONTS_EXPECT_RENDERER must be webgpu or canvas2d');

function battlefieldPixels(screenshot) {
  const { width, height, data } = PNG.sync.read(screenshot);
  const colors = new Set();
  let visible = 0;
  let samples = 0;
  // Sample the central map below the notifications and away from the HUD controls.
  for (let y = Math.floor(height * 0.45); y < height * 0.8; y += 8) {
    for (let x = Math.floor(width * 0.24); x < width * 0.76; x += 8) {
      const offset = (y * width + x) * 4;
      const r = data[offset];
      const g = data[offset + 1];
      const b = data[offset + 2];
      colors.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
      if (Math.max(r, g, b) > 12) visible++;
      samples++;
    }
  }
  return { colorBuckets: colors.size, visibleSamples: visible, samples };
}
const manifest = JSON.parse(await readFile(join(root, 'world.json'), 'utf8'));
const theater = manifest.world.wrapX ? 'world' : 'europe';
const installed = root === resolve('.mapmaker', 'campaigns', theater);
const assetBase = origin + (installed ? `/${theater}` : '/__mapmaker-review/world');
const otherLobby = theater === 'world' ? { gameId: 'europe-at-war-1', name: 'Europe at War' }
  : { gameId: 'world-at-war-2', name: 'World at War' };
process.env.MAP_KIND = theater;
process.env.VITE_AUTH_URL = origin;
if (installed) {
  process.env.CLIENT_ORIGIN = origin;
  delete process.env.WORLD_PUBLIC_URL;
} else process.env.WORLD_PUBLIC_URL = assetBase;
const { GameRuntime } = await import('../../apps/game-server/src/runtime.ts');
const { loadWorld } = await import('../../apps/game-server/src/world-loader.ts');
const { config } = await import('../../apps/game-server/src/config.ts');
if (installed) assert.equal(config.worldDirectory, root);
const loaded = await loadWorld(root);
const runtime = new GameRuntime(loaded.world);
const lobby = runtime.lobby();
const selected = lobby.countries.find(country => country.name === requestedCountry);
assert.ok(selected?.startingCities >= 5, 'The review country must be eligible');
assert.ok(lobby.campaignMap, 'Generated package lacks its scoped country-selection raster');
const descriptor = { version: loaded.version, hash: loaded.hash, assetBaseUrl: assetBase, artifactHashes: loaded.artifactHashes };
await mkdir(out, { recursive: true });

const vite = await createServer({
  server: { host: '127.0.0.1', port: 3018, strictPort: true },
  plugins: installed ? [] : [{
    name: 'mapmaker-review-assets',
    configureServer(server) {
      server.middlewares.use('/__mapmaker-review/world', (req, res) => {
        const name = req.url?.slice(1).split('?')[0] ?? '';
        if (!/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(name)) {
          res.writeHead(404).end();
          return;
        }
        if (name === 'world-chunks.json') {
          res.setHeader('content-type', 'application/json');
          res.end('{"version":1,"chunks":{}}');
          return;
        }
        void readFile(join(root, name)).then(bytes => {
          res.setHeader('content-type', name.endsWith('.json') ? 'application/json' : 'application/octet-stream');
          res.end(bytes);
        }, () => res.writeHead(404).end());
      });
    },
  }],
});
let browser;
try {
  await vite.listen();
  const launched = await launchCheckPage({ width: 1280, height: 800 });
  browser = launched.browser;
  const { page, errors } = launched;
  const assetResponses = new Map();
  const warnings = [];
  const rendererNotes = [];
  const unavailableAudio = new Set();
  await page.route(url => url.host === 'raw.githubusercontent.com' && /^\/0ad\/0ad\/.+\/audio\/music\//.test(url.pathname),
    route => {
      unavailableAudio.add(route.request().url());
      return route.fulfill({ status: 204 });
    });
  let revisions = 0;
  let lobbyRasterVerified = false;
  let acceptedMove = null;
  page.on('response', response => {
    if (response.url().startsWith(assetBase + '/')) assetResponses.set(response.url().slice(assetBase.length + 1), response.status());
  });
  page.on('console', message => { if (message.type() === 'warn') warnings.push(message.text()); });
  page.on('console', message => {
    if (message.type() === 'info' && /(?:starting|switching to) Canvas 2D/.test(message.text())) rendererNotes.push(message.text());
  });
  await page.addInitScript(() => localStorage.setItem('ironfronts:graphics-quality', 'low'));

  await page.route(url => url.origin === origin && /^\/v[12]\//.test(url.pathname), async route => {
    const url = new URL(route.request().url());
    const account = { id: 'm3-browser-test', username: 'Review Officer' };
    if (url.pathname === '/v1/auth/session') return route.fulfill({ json: { authenticated: true, account } });
    if (url.pathname === '/v2/game/connect') {
      return route.fulfill({ json: { ticket: 'mapmaker-local-fixture', websocketUrl: 'ws://127.0.0.1:3018/__mapmaker-review/fixture', protocolVersion: PROTOCOL_VERSION } });
    }
    if (url.pathname === '/v2/game/join') {
      const body = route.request().postDataJSON();
      const result = runtime.join(account.id, body.countryId, account.username);
      assert.ok(result.ok);
      return route.fulfill({ json: { assignment: { gameId: lobby.gameId, countryId: body.countryId } } });
    }
    if (url.pathname === '/v2/game') {
      const gameId = url.searchParams.get('gameId');
      return route.fulfill({ json: gameId === lobby.gameId ? runtime.lobby(account.id)
        : { ...lobby, ...otherLobby, campaignMap: undefined, countries: [] } });
    }
    await route.abort();
  });

  await page.routeWebSocket('ws://127.0.0.1:3018/__mapmaker-review/fixture', socket => {
    const send = message => socket.send(JSON.stringify(serverMessageSchema.parse(message)));
    const clock = () => ({
      gameStartedAtEpochMs: 0, gameEpochMs: 0, campaignElapsedSeconds: 0, serverEpochMs: Date.now(),
      speed: 1, generation: 1, utcOffsetMinutes: 0, timezoneLinked: false,
    });
    const baseline = () => {
      send({ type: 'baseline', revision: ++revisions, state: runtime.projection(selected.id), catalogs: runtime.catalogs, clock: clock() });
    };
    socket.onMessage(raw => {
      const parsed = clientMessageSchema.safeParse(JSON.parse(String(raw)));
      if (!parsed.success) return;
      const message = parsed.data;
      if (message.type === 'authenticate') {
        assert.equal(message.ticket, 'mapmaker-local-fixture');
        assert.equal(runtime.seat('m3-browser-test'), selected.id);
        send({ type: 'hello', gameId: lobby.gameId, gameVersion: lobby.gameVersion, protocolVersion: PROTOCOL_VERSION,
          capabilities: ['authoritative-order-queues'], world: descriptor, countryId: selected.id, debugEnabled: true });
        baseline();
      } else if (message.type === 'ping') {
        send({ type: 'pong', sentAt: message.sentAt, serverEpochMs: Date.now() });
      } else if (message.type === 'command') {
        const result = runtime.command(selected.id, message.command);
        if (result.ok && message.command.type === 'moveArmy') acceptedMove = message.command;
        send({ type: 'commandAck', commandId: message.commandId, ok: result.ok,
          ...(result.ok ? { appliedRevision: revisions + 1 } : { reason: result.reason }) });
        baseline();
      }
    });
  });
  const entry = expectedRenderer === 'canvas2d' ? `${origin}/?renderer=canvas2d` : origin;
  await page.goto(entry, { waitUntil: 'domcontentloaded' });
  await page.locator('#ifm-new-campaign').click();
  await page.locator(`#ifm-choose-${theater}`).click();
  const raster = page.waitForResponse(response => response.url() === lobby.campaignMap.url && response.ok());
  await page.locator('#ifm-begin-operation').click();
  await raster;
  const expectedCountries = lobby.countries.filter(country => country.startingCities >= 5).length;
  assert.equal(await page.locator('#ifm-country-list button:not([disabled])').count(), expectedCountries);
  await page.waitForFunction(() => {
    const hint = document.getElementById('ifm-country-hint')?.textContent ?? '';
    return !hint.includes('Loading') && !hint.includes('failed') && !hint.includes('differs');
  });
  const mapField = lobby.campaignMap;
  const rawIds = await readFile(join(root, 'campaign-country-ids.u16'));
  const capital = loaded.world.provinces.find(province =>
    province.id === loaded.world.countries.find(country => country.id === selected.id)?.capitalProvinceId);
  assert.ok(capital);
  const desiredX = capital.center[0] / loaded.world.width * mapField.width;
  const desiredY = capital.center[1] / loaded.world.height * mapField.height;
  let pick = null, distance = Infinity;
  for (let y = 1; y < mapField.height - 1; y++) for (let x = 1; x < mapField.width - 1; x++) {
    const index = y * mapField.width + x, near = Math.hypot(x - desiredX, y - desiredY);
    if (near >= distance || ![0, 1, -1, mapField.width, -mapField.width]
      .every(offset => rawIds.readUInt16LE(2 * (index + offset)) === selected.id)) continue;
    pick = [x, y]; distance = near;
  }
  assert.ok(pick, 'No interior pixel for the review country on its own campaign map');
  const pixel = await page.locator('#ifm-country-map').evaluate((element, [x, y]) => {
    const rect = element.getBoundingClientRect(), aspect = element.width / element.height;
    const w = Math.min(element.clientWidth, element.clientHeight * aspect);
    const h = Math.min(element.clientHeight, element.clientWidth / aspect);
    return { x: rect.x + element.clientLeft + (element.clientWidth - w) / 2 + w * (x + .5) / element.width,
      y: rect.y + element.clientTop + (element.clientHeight - h) / 2 + h * (y + .5) / element.height };
  }, pick);
  await page.mouse.click(pixel.x, pixel.y);
  await page.locator(`#ifm-country-list button[data-country-id="${selected.id}"][aria-selected="true"]`).waitFor();
  lobbyRasterVerified = true;
  await page.screenshot({ path: join(out, `ironfronts-${theater}-lobby.png`) });
  await page.locator('#ifm-confirm-nation').click();
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    const error = document.getElementById('loading-error');
    const world = document.getElementById('world');
    return Boolean(world && (!world.hidden && loading?.hidden || error && !error.hidden));
  }, null, { timeout: 125_000 });
  const errorsInUi = await page.locator('#loading-error').isVisible();
  assert.ok(!errorsInUi, await page.locator('#loading-error-message').textContent() ?? 'Battlefield did not start');
  await page.locator('#world').waitFor({ state: 'visible' });
  await page.waitForFunction(() => window.__ironfrontsRenderer?.getPerformanceSnapshot().workload.labels > 0);
  const initialRenderer = await page.locator('#world').getAttribute('data-renderer');
  await page.screenshot({ path: join(out, `ironfronts-${theater}-battlefield.png`) });
  const provinceHit = await page.evaluate(({ id, center, width, wrap }) => {
    const active = window.__ironfrontsRenderer;
    active.focus(...center, 630, 0, 1.15);
    active.setTimeOfDay(12);
    const [x, z] = center;
    return active.provinceIdAtWorld(x, z) === id && Boolean(active.provinceCenter(id))
      && (!wrap || active.provinceIdAtWorld(x - width, z) === id && active.provinceIdAtWorld(x + width, z) === id);
  }, { id: capital.id, center: capital.center, width: manifest.world.width, wrap: manifest.world.wrapX });
  assert.ok(provinceHit, 'The rendered field cannot pick the generated capital');
  let inspection;
  let pixels;
  for (let attempt = 0; attempt < 8; attempt++) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    inspection = await page.screenshot();
    pixels = battlefieldPixels(inspection);
    if (pixels.colorBuckets >= 3 && pixels.visibleSamples > pixels.samples / 2) break;
  }
  await writeFile(join(out, `ironfronts-${theater}-inspection.png`), inspection);
  assert.ok(pixels.colorBuckets >= 3 && pixels.visibleSamples > pixels.samples / 2,
    `The battlefield screenshot has no visible rendered map (${JSON.stringify(pixels)})`);

  const world = loaded.world;
  const playable = Object.values(runtime.session.state.armies).flatMap(army => {
    if (army.ownerCountryId !== selected.id) return [];
    const originId = world.provinceAt(army.x, army.z);
    const targetId = world.landNeighbors?.get(originId)?.find(id => world.provinceOwner(id) === selected.id);
    const target = world.provinces.find(province => province.id === targetId);
    return target ? [{ army, target }] : [];
  });
  assert.ok(playable.length, 'No opening army with a friendly adjacent province');
  const { army, target } = playable[0];
  const viewport = page.viewportSize();
  assert.ok(viewport);
  const screen = { x: viewport.width / 2, y: viewport.height / 2 };
  await page.evaluate(({ x, z }) => window.__ironfrontsRenderer.focus(x, z, 630, 0, 1.15), { x: army.x, z: army.z });
  await page.waitForFunction(({ x, y, id }) => window.__ironfrontsRenderer.pickArmiesAt(x, y)[0] === id,
    { ...screen, id: army.id });
  await page.mouse.click(screen.x, screen.y);
  await page.locator('.ifg-army-panel').getByRole('button', { name: 'Move', exact: true }).click();
  await page.evaluate(center => window.__ironfrontsRenderer.focus(...center, 630, 0, 1.15), target.center);
  await page.waitForFunction(({ x, y, id }) => window.__ironfrontsRenderer.provinceIdAt(x, y) === id,
    { ...screen, id: target.id });
  await page.mouse.click(screen.x, screen.y);
  await page.waitForFunction(id => window.__ironfrontsSession.state.armies[id]?.status === 'moving', army.id);
  assert.ok(acceptedMove?.armyId === army.id && army.order?.path.length, 'The server did not accept the client order');
  assert.equal(world.provinceAt(acceptedMove.x, acceptedMove.z), target.id);
  const movement = { target: target.name, routeNodes: army.order.path.length };

  const renderer = await page.locator('#world').getAttribute('data-renderer');
  const summary = { hash: descriptor.hash, country: selected.name, selectableCountries: expectedCountries,
    lobbyRasterVerified, provinceHit, movement, pixels, initialRenderer, renderer, provinces: loaded.world.provinces.length, revisions,
    assets: Object.fromEntries([...assetResponses.entries()].sort()), errors, warnings, rendererNotes,
    excludedExternalAudio: [...unavailableAudio].sort() };
  await writeFile(join(out, 'client-audit.json'), JSON.stringify(summary, null, 2) + '\n');
  assert.ok(summary.revisions > 0 && assetResponses.get('province-ids.u16') === 200 && assetResponses.get('province-adjacency.u32') === 200);
  assert.deepEqual(errors, []);
  if (expectedRenderer) assert.equal(renderer, expectedRenderer, rendererNotes.join('\n') || 'Unexpected renderer');
  console.log(JSON.stringify({ hash: descriptor.hash, selectableCountries: expectedCountries, renderer, movement,
    provinces: summary.provinces, assets: assetResponses.size }));
} finally {
  await browser?.close();
  await vite.close();
}
