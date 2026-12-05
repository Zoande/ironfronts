import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const repo = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const expected = json(join(repo, 'backend-auth', 'package.json'));
const [[name, version]] = Object.entries(expected.dependencies);
const [mode, directory, ...extra] = process.argv.slice(2);
const approved = process.env.ELITEAUTH_INTEGRITY;

try {
  assert(
    directory && !extra.length && ['check', 'attach', 'attach-staged'].includes(mode),
    'Usage: node scripts/backend-auth.mjs check|attach|attach-staged PRIVATE_ROOT',
  );
  assert(
    /^sha512-[A-Za-z0-9+/]{86}==$/.test(approved ?? ''),
    'Use the SRI from the approved private receipt.',
  );
  const root = realpathSync(directory);
  assert(
    root !== repo && !root.startsWith(repo + sep),
    'Keep the private install root outside the game checkout.',
  );

  const staged = mode === 'attach-staged';
  const manifest = json(join(root, 'package.json'));
  const spec = staged ? manifest.dependencies?.[name] : version;
  assert(
    isDeepStrictEqual(manifest, { ...expected, dependencies: { [name]: spec } }),
    'The private manifest must match the tracked backend manifest.',
  );
  const authService = join(repo, 'apps', 'auth-server', 'package.json');
  const servicePin = existsSync(authService) ? json(authService).dependencies?.[name] : undefined;
  assert(
    servicePin === undefined || servicePin === version,
    'The auth service and backend manifest pins must match.',
  );

  const lock = json(join(root, 'package-lock.json'));
  const entryName = 'node_modules/' + name;
  const entry = lock.packages?.[entryName];
  assert(
    lock.lockfileVersion === 3 &&
      lock.name === expected.name &&
      isDeepStrictEqual(lock.packages?.['']?.dependencies, manifest.dependencies) &&
      Object.keys(lock.packages).length === 2 &&
      entry?.version === version &&
      entry.integrity === approved,
    'The private lock must match the manifest, approved version and integrity.',
  );
  if (staged) {
    assert(
      spec?.startsWith('file:') && entry.resolved?.startsWith('file:'),
      'attach-staged requires an npm-generated local archive lock.',
    );
  } else {
    const resolved = new URL(entry.resolved);
    assert(
      resolved.origin === 'https://npm.pkg.github.com' &&
        !resolved.username &&
        !resolved.password &&
        !resolved.search &&
        !resolved.hash,
      'The backend lock must resolve the package from GitHub Packages.',
    );
  }

  if (mode !== 'check') {
    const modules = join(repo, 'node_modules');
    assert(
      existsSync(modules) && modules === realpathSync(modules),
      'Run the public npm ci in a clean checkout first.',
    );
    const target = join(root, entryName);
    const installed = json(join(target, 'package.json'));
    assert(
      realpathSync(target) === target && installed.name === name && installed.version === version,
      'The private install must contain the requested package.',
    );
    const slot = join(modules, name);
    mkdirSync(dirname(slot), { recursive: true });
    assert(
      realpathSync(dirname(slot)) === dirname(slot),
      'The game install scope must be a local directory.',
    );
    if (!existsSync(slot)) symlinkSync(target, slot, 'junction');
    assert(
      lstatSync(slot).isSymbolicLink() && realpathSync(slot) === target,
      'Another auth install occupies the game checkout. Run the public npm ci in a clean checkout.',
    );
    for (const location of ['.', 'apps/auth-server', 'apps/game-server', 'apps/server', 'server', 'dist']) {
      const resolved = createRequire(join(repo, location, 'package.json')).resolve(name);
      assert(resolved.startsWith(target + sep), 'A backend entry resolves a different auth package.');
    }
  }

  console.log(
    staged
      ? 'Attached the staged test package. This lock is for local rehearsal.'
      : mode === 'check'
        ? 'Verified the private registry lock.'
        : 'Attached the approved private backend package.',
  );
} catch (error) {
  console.error(
    error.code === 'ERR_ASSERTION'
      ? error.message
      : 'Backend setup failed. Check the private manifest, lock and install directory.',
  );
  process.exitCode = 1;
}
