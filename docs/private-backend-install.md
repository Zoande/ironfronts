# Private backend dependency install

Use the root lockfile for the public frontend. Its install does not need
GitHub Packages access.

```sh
npm ci
npm run build:frontend
```

Follow the [game integration guide](eliteauth-local.md) for the backend
build and startup commands.

## Install the locked backend dependency

`backend-auth/package.json` and `backend-auth/package-lock.json` pin
`@elitedevs-org/auth@0.1.0` from GitHub Packages. The lock records the
registry URL and published integrity. Keep the root lockfile for the
existing public dependency graph and workspaces.

Start from a fresh checkout after the public `npm ci`. Use a new private
install directory outside the checkout. The authorized npm configuration,
also kept outside the checkout, maps `@elitedevs-org` to GitHub Packages.
Set `APPROVED_AUTH_SRI` from the approved private release receipt.

```sh
mkdir -p "$BACKEND_ROOT"
cp backend-auth/package.json backend-auth/package-lock.json "$BACKEND_ROOT/"
export ELITEAUTH_INTEGRITY="$APPROVED_AUTH_SRI"
node scripts/backend-auth.mjs check "$BACKEND_ROOT"
NPM_CONFIG_USERCONFIG="$PRIVATE_NPM_CONFIG"   npm ci --prefix "$BACKEND_ROOT" --ignore-scripts --no-audit --no-fund
node scripts/backend-auth.mjs attach "$BACKEND_ROOT"
```

Keep the install root available to the Node process. The attach command
checks the lock and links the installed package into the game's ignored
root `node_modules`. A subsequent public `npm ci` recreates that directory,
so repeat the attach step afterward. Use separate checkouts when the two
builds write replacement output to the same directory.

For an isolated rehearsal, a fresh npm cache seeded from the exact
approved archive can satisfy this same lock with `npm ci --offline` and
the ordinary `attach` command. Verify the archive against the approved
digests before seeding the cache. This checks the pinned bytes and install
layout. Authorized online registry access is verified separately. Keep
private package bytes, npm caches and registry configuration off public
CI, previews and Git.
