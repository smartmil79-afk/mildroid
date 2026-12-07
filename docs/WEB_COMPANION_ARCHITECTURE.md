# MIFASK Android Suite — Web Companion Architecture

## 1. Product scope

MIFASK Android Suite has two coordinated surfaces:

- **MIFASK Desktop:** the existing Tauri v2, React, TypeScript and Rust application. It owns all local device connectivity and operations.
- **MIFASK Web:** a hosted React, TypeScript and Vite dashboard for account preferences, device overview, firmware metadata, compatibility information, release notes, guides and (when explicitly enabled) cloud-synced session history.

The web application does not directly access USB, ADB, Fastboot or the user's filesystem. Device access is mediated by the desktop companion.

## 2. System boundaries

- Desktop is the trust boundary and sole authority for local device access.
- Web-to-desktop communication uses a versioned, typed protocol over a desktop-owned loopback service.
- Supabase may store accounts, preferences, public firmware catalogue metadata and documentation references. Device identifiers, diagnostics and logs remain local by default.
- Firmware binaries should be linked from trusted upstream sources. Catalogue entries must include device codename/model, region, Android/build version, source, file size and SHA-256 where available. The desktop must verify hashes before any future supported use.

## 3. Local companion security requirements

The companion service must:

1. Bind only to loopback addresses (127.0.0.1 and/or ::1); never expose a LAN listener.
2. Reject non-loopback peers and validate Host and Origin on every request to mitigate DNS rebinding.
3. Allow only explicitly configured web origins; do not use wildcard CORS.
4. Require explicit user pairing initiated in both web and desktop surfaces.
5. Use a short-lived, single-use pairing challenge and short-lived in-memory session token. Never put long-lived credentials in URLs, local storage or logs.
6. Use a versioned protocol with strict schemas, bounded payload sizes, timeouts and rate limits.
7. Expose typed allow-listed operations only. Never expose a generic shell, arbitrary command execution, arbitrary paths or unrestricted process spawning.
8. Show a visible desktop approval prompt identifying the requested action and target device before any state-changing operation.
9. Keep a timestamped local audit trail with sensitive values redacted.
10. Provide an obvious disconnect/revoke control and expire sessions automatically.

Pairing and authorization failures must fail closed. The web app must not silently reconnect or execute queued operations after a session expires.

## 4. First release: read-only bridge

The initial companion release is strictly read-only. Allowed capabilities:

- Desktop companion availability and version.
- ADB availability and Platform Tools version.
- Connected-device list and connection state.
- Basic device metadata: manufacturer, model/codename, Android version, security patch level and battery level/status.
- Bounded, explicitly requested diagnostics and storage summaries already supported by the desktop application.

The protocol must not expose bootloader unlocking, firmware or partition writing, data wiping, package removal, cache cleanup, arbitrary ADB/Fastboot commands or other destructive functions. Do not proxy existing destructive desktop features into the browser.

Any later state-changing capability requires a separate security review, explicit local confirmation, device/firmware compatibility checks, a documented recovery plan and dedicated tests. It is not implied by this architecture approval.

## 5. Suggested repository structure

This is a target structure; do not move existing files until the current desktop build and tests are understood.

```
apps/
  desktop/       # Existing Tauri application (future extraction only if justified)
  web/           # Hosted dashboard
packages/
  protocol/      # Shared versioned request/response schemas
  ui/            # Shared presentational components where appropriate
services/
  companion/     # Loopback service, preferably owned by desktop runtime
docs/
  WEB_COMPANION_ARCHITECTURE.md
```

Avoid a disruptive monorepo migration in the first implementation step. The existing desktop application should remain buildable while web capabilities are added incrementally.

## 6. Technology choices

- **Desktop:** retain Tauri v2, Rust and the current React/TypeScript UI.
- **Web:** React + TypeScript + Vite; deploy through Vercel.
- **Backend:** Supabase for authentication, user preferences, public firmware metadata and optional opt-in cloud sync.
- **Local bridge:** Rust-owned loopback service integrated with the desktop lifecycle. Prefer a narrow HTTP API with strict JSON schemas; use WebSocket only if a concrete streaming need is demonstrated.

## 7. Delivery plan

1. Stabilize the desktop baseline and complete review of the existing Phase 9 maintenance-planner PR.
2. Define protocol schemas, versioning, threat model and security tests.
3. Implement the loopback listener, pairing, origin/Host validation, token expiry and read-only device discovery.
4. Build the web dashboard with explicit connect/disconnect and clear desktop approval state.
5. Add bounded read-only health and storage diagnostics.
6. Add firmware catalogue and compatibility metadata with provenance and checksum display.
7. Add automated protocol/security tests, Windows packaging checks and physical-device validation.

## 8. Acceptance criteria

- The desktop app remains usable when the web app is offline.
- The companion is unreachable from other devices on the LAN.
- Unapproved origins, malformed requests, expired tokens, replayed pairing challenges and oversized payloads are rejected.
- No browser endpoint can invoke a shell or arbitrary ADB/Fastboot command.
- The first release exposes read-only data only.
- Device identifiers and diagnostic output are not uploaded without a separate, explicit opt-in.
- Pairing, disconnect, session expiry and authorization failures are covered by automated tests.
- Windows packaging and real-device smoke tests pass before release.

## 9. Open implementation decisions

Before implementation, inspect the current Tauri command/event architecture and choose the narrowest integration point for the loopback service. Confirm the production web origin(s), decide whether authentication is required for read-only dashboard pages, and define the minimum device metadata contract. Do not invent a firmware compatibility claim when authoritative source metadata is unavailable.
