# MIFASK Local Companion (preview)

The companion bridges the MIFASK web dashboard to Android Debug Bridge on the same Windows computer. It is a local, read-only inspection bridge; it is not a general remote shell.

## Requirements
- Node.js 20+
- Android Platform Tools (ADB) available on PATH, or set MIFASK_ADB_PATH.
- USB debugging enabled and this computer authorised on the phone.

## Start (PowerShell)

    $env:MIFASK_WEB_ORIGIN="http://localhost:5173"
    node .\server.mjs

The terminal prints a one-time pairing code. Enter that code in the web dashboard and select **Scan for devices**. The code expires after 3 minutes or 5 failed attempts and can only be used once. A successful pairing issues a random bearer token that remains in browser memory and expires after 15 minutes. Restart the companion to issue a fresh pairing code.

For a hosted dashboard, set MIFASK_WEB_ORIGIN to its exact HTTPS origin before starting the companion. Do not use wildcard origins.

## Security boundary
- Binds only to 127.0.0.1 and rejects non-loopback peers.
- Validates the exact configured Origin and expected Host header on every request.
- Uses a single-use pairing code, limited attempts, and a short-lived session token.
- Uses strict argument-based process spawning with no shell, request timeouts and bounded ADB output.
- Exposes only read-only device discovery and device metadata/inventory endpoints.
- Does not expose generic shell, arbitrary ADB commands, package modification, file deletion, reboot, flashing or other write operations.
- Does not upload device identifiers or diagnostics to a cloud service.
- Do not expose this port through a router, firewall, tunnel, reverse proxy or public network.

## Validation status
The repository's Web edition CI workflow is configured to run the TypeScript/Vite build and companion syntax check for pull requests targeting either `main` or `feature/mifask-android-suite-web-architecture`. Passing CI does not replace physical-device validation or a full security review.

This preview is not a substitute for a full security review. Pair only with a web origin you control and close the companion when it is not needed.
