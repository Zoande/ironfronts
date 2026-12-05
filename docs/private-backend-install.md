# Private backend dependency install

Use the root lockfile for the public frontend. Its install never needs
GitHub Packages access.

```sh
npm ci
npm run build:frontend
```

For Ironfronts, generate both campaign asset sets before the frontend-only
command, or use its documented default public build to generate them.
Follow the [game integration guide](eliteauth-local.md) for the backend
build and startup commands.

## Prepare the private backend lock

`backend-auth/package.json` pins only the proposed private auth dependency.
The root package and any workspaces continue to use their existing public
lockfile. Generate the backend lock after registry publication, access and
the version's integrity have been verified. Use a new private install
directory outside the checkout and an authorized npm configuration stored
outside the repository. That configuration maps `@elitedevs-org` to
GitHub Packages.

```sh
mkdir -p "$BACKEND_ROOT"
cp backend-auth/package.json "$BACKEND_ROOT/package.json"
NPM_CONFIG_USERCONFIG="$PRIVATE_NPM_CONFIG" \
  npm install --prefix "$BACKEND_ROOT" --package-lock-only --ignore-scripts --no-audit --no-fund
ELITEAUTH_INTEGRITY="$APPROVED_AUTH_SRI" node scripts/backend-auth.mjs check "$BACKEND_ROOT"
```

Keep the generated manifest and lock together in the authorized private
install context. The integrity comes from the approved private release
receipt. The public repository carries the manifest and validator.
The final registry lock and clean authorized install are pending.

## Install from the verified private lock

Start from a fresh game checkout after its public `npm ci`. Restore the
verified backend manifest and lock into the same outside directory.

```sh
export ELITEAUTH_INTEGRITY="$APPROVED_AUTH_SRI"
node scripts/backend-auth.mjs check "$BACKEND_ROOT"
NPM_CONFIG_USERCONFIG="$PRIVATE_NPM_CONFIG" \
  npm ci --prefix "$BACKEND_ROOT" --ignore-scripts --no-audit --no-fund
node scripts/backend-auth.mjs attach "$BACKEND_ROOT"
```

The attach command verifies the private lock and links the installed auth
package into the game's ignored root `node_modules`. The install root must
stay available while the Node process runs. A subsequent public `npm ci`
recreates `node_modules` and requires repeating the attach step. Use a
separate private backend checkout when running both builds.

## Local archive rehearsal

An authorized synthetic test may install the verified archive into a fresh
private directory using the tracked manifest. Run the private `npm ci`
offline against the lock produced by that local install. Use
`node scripts/backend-auth.mjs attach-staged "$BACKEND_ROOT"` with the
approved SRI to exercise runtime resolution. Keep this lock in the
disposable test directory. The registry check requires a registry-resolved
package.
