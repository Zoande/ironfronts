# Local EliteAuth pilot

The auth service imports the prior `AUTH_DATABASE_PATH` as a read-only SQLite
snapshot. The target uses the same path with the suffix `.eliteauth`. The
import copies credentials and commander profile rows in one target
transaction, keeps the UUID and normalized lookup key, and records completion.
The old session rows stay in the source database. Existing users sign in once
at cutover. Ironfronts retains its configured fixed session duration, SameSite
Lax cookie, and the existing account, assignment, and profile response shapes.
Both campaigns retain their assigned seats. On connect, the auth service
resolves usernames for older two-field seats through the migrated account
store and the game service writes the existing three-field seat format.

Public signup reserves the existing `admin` and `pablo` usernames. Only a
server-configured admin password provisions the admin account. Reapplying the
same password keeps identity, progression and sessions. Changing it updates
the credential and revokes sessions in one transaction. The game's separate
debug deployment gate and authoritative country checks remain in the game.

The public auth route still issues an opaque ticket for a requested campaign.
Each game process uses the campaign ID as its signed ticket audience. It
persists consumed ticket nonces alongside the game save in
`GAME_DATA_PATH.tickets.sqlite`. Set `AUTH_INTERNAL_ORIGIN` when the auth
process cannot be reached at its loopback default. The game checks an
internal session reference using the auth authority. Keep the
`/internal/eliteauth/game-session` route outside the public proxy. Initial
ticket admission has a one-second deadline. For an established connection,
the two-second poll cadence and one-second probe deadline give a three-second
command revocation bound on a responsive event loop. Event-loop stalls and
process shutdown are outside that measured bound.

## Verify locally

Run `npm ci && npm run build` for a public build that generates both
campaign packages. Run `npm run build:frontend` when both maps have already
been generated from the same source.

This migration checkpoint was verified with a privately supplied test archive
for the proposed `@elitedevs-org/auth@0.1.0`. Registry read-back is pending. A clean public install builds the frontend. Run
`npm run build:backend` and `npm run qa:eliteauth` only after the verified
archive is available in an isolated private install. The final registry pin
and integrity will be added after release.

Follow the [private backend install guide](private-backend-install.md)
for the separate npm lock, install, and runtime link.

## Cutover and rollback

Stop legacy writers before importing and retain verified, coordinated backups
of auth and game data. Switch the auth server and both games to the new ticket
format together. Clients fetch new tickets and rejoin their assigned countries.

Before post-cutover account or commander writes, the untouched old source can
support a coordinated rollback with fresh sign-in. Do not reactivate legacy
sessions. Once a user registers, changes a credential or gains progression in
the new database, the old reader does not see those writes. Preserve the new
database and use a compatible reader or forward fix to preserve them. An old
backup alone can lose later state. The live rollback procedure, remote
authority topology and production trigger settings remain unverified.
