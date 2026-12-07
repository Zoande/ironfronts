import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { WebSocket } from 'ws';
import { AuthStore } from '../../apps/auth-server/src/auth-store.ts';
import { config } from '../../apps/game-server/src/config.ts';
import { GamePersistence } from '../../apps/game-server/src/persistence.ts';
import { GameRuntime } from '../../apps/game-server/src/runtime.ts';
import { loadWorld } from '../../apps/game-server/src/world-loader.ts';

const dir = await mkdtemp(join(tmpdir(), 'ironfronts-eliteauth-qa-'));
const database = join(dir, 'auth.sqlite');
const worldSave = join(dir, 'world.json');
const username = 'Legacy Fixture';
const accountId = 'dd0af48e-062f-43e3-bdba-08a00ab6c65c';
const password = 'synthetic-legacy-password';
const adminPassword = 'synthetic-admin-fixture';
const internalSecret = randomBytes(40).toString('base64url');
const ticketSecret = randomBytes(40).toString('base64url');
const children = [];
const sockets = [];
let browser;

async function port() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const result = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return result;
}

function start(args, fields) {
  const child = spawn(process.execPath, args, {
    env: { PATH: process.env.PATH, NODE_ENV: 'development', ...fields },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  children.push(child);
  return child;
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await exited;
}

async function ready(url, child) {
  for (let attempt = 0; attempt < 220; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error('Local service exited');
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {
      // The processes load map data before listening.
    }
    await delay(100);
  }
  throw new Error('Local service did not become ready');
}

function seedLegacy() {
  const db = new DatabaseSync(database);
  try {
    db.exec(`
      CREATE TABLE accounts (id TEXT PRIMARY KEY, username TEXT NOT NULL,
        normalized_username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT;
      CREATE TABLE commander_profiles (account_id TEXT PRIMARY KEY REFERENCES accounts(id),
        xp INTEGER NOT NULL, achievements TEXT NOT NULL, created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL) STRICT;
    `);
    const salt = randomBytes(16).toString('base64url');
    db.prepare('INSERT INTO accounts VALUES (?,?,?,?,?,?)').run(
      accountId, username, username.toLowerCase(), scryptSync(password, salt, 64).toString('base64url'), salt, 100,
    );
    db.prepare('INSERT INTO commander_profiles VALUES (?,?,?,?,?)').run(
      accountId, 425, '["fixture-commendation"]', 100, 200,
    );
  } finally {
    db.close();
  }
}

async function seedLegacySeat() {
  const { world, hash } = await loadWorld(config.worldDirectory);
  const runtime = new GameRuntime(world);
  const [countryId, adminCountry] = runtime.session.diagnostics.eligibleCountryIds;
  assert.equal(runtime.join(accountId, countryId).ok, true);
  const snapshot = runtime.snapshot();
  assert.deepEqual(snapshot.seats, [[accountId, countryId]]);
  const now = Date.now();
  await new GamePersistence(worldSave).save({
    formatVersion: 2, gameId: 'world-at-war-2', gameVersion: 'world-at-war@4', worldHash: hash,
    savedAtEpochMs: now, gameStartedAtEpochMs: now, runtime: snapshot,
  });
  return { countryId, adminCountry };
}

async function gameplay(descriptor, origin, expectedError = null) {
  const socket = new WebSocket(descriptor.websocketUrl, { origin });
  sockets.push(socket);
  let hello;
  const observed = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for gameplay response')), 12_000);
    function listener(wire) {
      const message = JSON.parse(wire.toString());
      if (message.type === 'hello') hello = message;
      if (message.type !== 'baseline' && message.type !== 'error') return;
      clearTimeout(timeout);
      socket.off('message', listener);
      resolve(message);
    }
    socket.on('message', listener);
    socket.once('error', (error) => { clearTimeout(timeout); reject(error); });
  });
  await once(socket, 'open');
  socket.send(JSON.stringify({ type: 'authenticate', protocolVersion: descriptor.protocolVersion, ticket: descriptor.ticket }));
  const message = await observed;
  if (expectedError) {
    assert.equal(message.type, 'error');
    assert.match(message.message, expectedError);
    socket.terminate();
    return null;
  }
  assert.equal(message.type, 'baseline');
  assert.ok(hello);
  return { socket, hello };
}

function disconnected(socket) {
  return once(socket, 'close', { signal: AbortSignal.timeout(7_000) });
}

try {
  seedLegacy();
  const { countryId: legacyCountry, adminCountry } = await seedLegacySeat();
  const [uiPort, authPort, worldPort, europePort] = await Promise.all([port(), port(), port(), port()]);
  const origin = 'http://127.0.0.1:' + uiPort;
  const api = 'http://127.0.0.1:' + authPort;
  const world = 'http://127.0.0.1:' + worldPort;
  const europe = 'http://127.0.0.1:' + europePort;
  const args = ['--import', 'tsx', 'apps/game-server/src/main.ts'];
  const base = { CLIENT_ORIGIN: origin, AUTH_INTERNAL_ORIGIN: api, TICKET_SECRET: ticketSecret,
    INTERNAL_SERVICE_SECRET: internalSecret, IRONFRONTS_MAPS: process.env.IRONFRONTS_MAPS ?? '' };
  const worldProcess = start(args, { ...base, GAME_PORT: String(worldPort), GAME_DATA_PATH: worldSave });
  const europeProcess = start(args, {
    ...base, GAME_PORT: String(europePort), GAME_DATA_PATH: join(dir, 'europe.json'), MAP_KIND: 'europe',
    IRONFRONTS_DEBUG_CONTROLS_ENABLED: 'true',
  });
  const authProcess = start(['--import', 'tsx', 'apps/auth-server/src/main.ts'], {
    ...base, AUTH_PORT: String(authPort), AUTH_DATABASE_PATH: database, SESSION_TTL_SECONDS: '1800',
    IRONFRONTS_ADMIN_PASSWORD: adminPassword,
    GAME_INTERNAL_URL: world, EUROPE_INTERNAL_URL: europe,
    GAME_PUBLIC_WS_URL: world.replace('http', 'ws') + '/v2/game',
    EUROPE_PUBLIC_WS_URL: europe.replace('http', 'ws') + '/v2/game',
  });
  const ui = start(['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(uiPort), '--strictPort'], {
    VITE_AUTH_URL: api, IRONFRONTS_MAPS: base.IRONFRONTS_MAPS,
  });
  await Promise.all([
    ready(world + '/health', worldProcess), ready(europe + '/health', europeProcess),
    ready(api + '/health', authProcess), ready(origin + '/login.html', ui),
  ]);

  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.route('**/*', (route) => {
    const { origin: target } = new URL(route.request().url());
    return target === origin || target === api ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(18_000);
  await page.goto(origin + '/login.html');
  await page.locator('#username').fill(username.toUpperCase());
  await page.locator('#password').fill(password);
  const login = page.waitForResponse((response) => response.url() === api + '/v1/auth/login');
  await page.locator('.login-submit').click();
  const signedIn = await login;
  assert.equal(signedIn.status(), 200);
  assert.match((await signedIn.headerValue('set-cookie')), /SameSite=Lax; Max-Age=1800/);
  await page.waitForURL(origin + '/');
  const session = await context.request.get(api + '/v1/auth/session');
  assert.equal(session.status(), 200);
  const player = await session.json();
  assert.deepEqual(player.account, { id: accountId, username });
  assert.equal(player.profile.xp, 425);
  assert.deepEqual(player.profile.achievements, ['fixture-commendation']);
  console.log('Native login kept the migrated Ironfronts identity, XP, commendation and configured fixed session lifetime.');

  function routes(http) {
    const post = (route, data) => http.post(api + route, { headers: { origin }, data });
    const get = (route) => http.get(api + route);
    const ask = async (gameId) => {
      const result = await post('/v2/game/connect?gameId=' + gameId, {});
      assert.equal(result.status(), 200);
      return result.json();
    };
    const seat = async (gameId, countryId) => {
      const lobby = await get('/v2/game?gameId=' + gameId).then((response) => response.json());
      const country = lobby.countries.find((value) =>
        value.alive && !value.claimed && (countryId === undefined || value.id === countryId));
      assert.ok(country);
      const joined = await post('/v2/game/join?gameId=' + gameId, { countryId: country.id });
      assert.equal(joined.status(), 200);
      return country.id;
    };
    return { post, ask, seat };
  }

  const ordinary = routes(context.request);
  for (const name of ['ADMIN', 'pablo']) {
    assert.equal((await ordinary.post('/v1/auth/register', { username: name, password })).status(), 400);
  }
  const main = 'world-at-war-2';
  const second = 'europe-at-war-1';
  const country = legacyCountry;
  assert.deepEqual(player.assignment, { gameId: main, countryId: country });
  const conflictingSeat = await ordinary.post('/v2/game/join?gameId=' + main, { countryId: country + 1 });
  assert.equal(conflictingSeat.status(), 409);
  const secondCountry = await ordinary.seat(second);
  const mainTicket = await ordinary.ask(main);
  assert.deepEqual((await new GamePersistence(worldSave).load())?.runtime.seats, [[accountId, country, username]]);
  assert.deepEqual((await new GamePersistence(join(dir, 'europe.json')).load())?.runtime.seats,
    [[accountId, secondCountry, username]]);
  const seated = await gameplay(mainTicket, origin);
  assert.equal(seated.hello.countryId, country);
  assert.equal(seated.hello.debugEnabled, false);
  await gameplay(mainTicket, origin, /already used/);
  const left = await ordinary.ask(second);
  await gameplay({ ...left, websocketUrl: mainTicket.websocketUrl }, origin, /scope mismatch/);
  const onEurope = await gameplay(left, origin);
  assert.equal(onEurope.hello.countryId, secondCountry);
  assert.equal(onEurope.hello.debugEnabled, false);
  seated.socket.terminate();
  const reconnected = await gameplay(await ordinary.ask(main), origin);
  assert.equal(reconnected.hello.countryId, country);
  console.log('World restored the existing seat and backfilled its canonical username; Europe saved a new named seat.');
  console.log('Both real campaigns accepted their own tickets; scope, replay and ordinary reconnect checks passed.');

  const adminContext = await browser.newContext();
  const admin = routes(adminContext.request);
  assert.equal((await admin.post('/v1/auth/login', { username: 'admin', password: adminPassword })).status(), 200);
  await admin.seat(main, adminCountry);
  const gatedOff = await gameplay(await admin.ask(main), origin);
  assert.equal(gatedOff.hello.debugEnabled, false);
  gatedOff.socket.terminate();
  await admin.seat(second);
  const commander = await gameplay(await admin.ask(second), origin);
  assert.equal(commander.hello.debugEnabled, true);
  commander.socket.terminate();
  console.log('Public reserved names were rejected and bootstrapped admin retained deployment-gated debug entitlement.');

  const unused = await ordinary.ask(main);
  const ended = Promise.all([disconnected(reconnected.socket), disconnected(onEurope.socket)]);
  assert.equal((await ordinary.post('/v1/auth/logout', {})).status(), 200);
  for (const [code] of await ended) assert.equal(code, 4401);
  await gameplay(unused, origin, /session is unavailable/);
  assert.equal((await ordinary.post('/v1/auth/login', { username, password })).status(), 200);
  const active = await gameplay(await ordinary.ask(main), origin);
  const disabled = disconnected(active.socket);
  const operator = new AuthStore(database, 1_800_000);
  try {
    assert.equal(await operator.auth.setAccountDisabled(accountId, true), true);
  } finally {
    operator.close();
  }
  assert.equal((await disabled)[0], 4401);
  console.log('Logout and account disable closed live sockets; an outstanding ticket did not outlive its session.');
} finally {
  for (const socket of sockets) socket.terminate();
  await browser?.close();
  await Promise.all(children.map(stop));
  await rm(dir, { recursive: true, force: true });
}
