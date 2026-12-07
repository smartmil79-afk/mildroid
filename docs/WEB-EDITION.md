# MIFASK Android Suite — Web companion

## Current topology
- Web dashboard (`apps/web`): responsive React/Vite interface for device overview, local companion connection, device list, read-only inspection, safety status and theme selection.
- Local companion (`apps/agent`): Windows-side Node service that invokes the installed ADB binary and exposes a narrow loopback API.
- Desktop edition (`src` and `src-tauri`): existing Tauri client remains the local desktop application.

## Pairing and trust boundary
A hosted browser cannot directly access arbitrary USB/ADB interfaces. The user runs the local companion on the same PC as the phone. The companion binds to IPv4 loopback only and validates the exact configured Origin and Host headers. Pairing uses a one-time code displayed in the companion terminal; it expires after three minutes or five failed attempts. A successful pairing creates an in-memory bearer session that expires after fifteen minutes. Restarting the companion invalidates the session and creates a new pairing code.

The API uses bounded requests, output limits, timeouts and argument-based process spawning without a shell. The browser cannot send arbitrary ADB commands. The bridge is read-only and does not expose package modification, file deletion, reboot, bootloader, firmware or partition operations. Device identifiers and diagnostics stay local.

## Run the web preview
1. In PowerShell, open `apps/agent`, set `$env:MIFASK_WEB_ORIGIN="http://localhost:5173"`, then run `node .\server.mjs`.
2. Copy the one-time pairing code printed by the companion.
3. In another terminal, open `apps/web`, run `npm install`, then `npm run dev`.
4. Open `http://localhost:5173`, enter the pairing code and select **Scan for devices**.

For a hosted web deployment, configure the exact production HTTPS origin in `MIFASK_WEB_ORIGIN`. Never use wildcard origins or expose the local companion port through a router, tunnel or public network.

## Current scope
Read-only ADB discovery and device inspection, including metadata, battery/storage summaries and installed-package inventory. The desktop app may contain additional local features, but those are not automatically available through this browser bridge. Any future state-changing bridge capability requires a separate threat review, explicit local approval, compatibility validation and dedicated tests.
