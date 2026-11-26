# OneTruck

Field management software for one- and two-truck trade shops, presented by Leonlink.
A working demo runs entirely in the browser on sample data: clients and jobs, estimates,
invoices with a Stripe / PayPal / ACH payment gate, a three-way item list, custom forms,
role-based seats, reports, import/export and a customer portal.

## Run

```sh
bun install
bun run dev        # http://localhost:3000
```

The launch page is at `/`, the shop demo at `/#/demo`. Every route under `/#/demo/...`
is a section of the app (dashboard, customers, estimates, invoices, catalog, forms,
reports, team, settings, portal).

For the Workers runtime:

```sh
bun run build
bun run preview    # wrangler dev on :8796
```

## What is in here

- `src/client/views/marketing.ts` — launch page, including a playable estimate widget.
- `src/client/views/*.ts` — one module per app section.
- `src/client/store.ts` — single demo store, persisted to `localStorage`.
- `src/client/types.ts` / `seed.ts` — domain model and the sample chimney shop.
- `public/sw.js`, `public/manifest.webmanifest` — installable, offline shell.
- `deploy.json` — Freebuff Sites deployment manifest.

## Demo limits

All data is local to the browser and resets from Settings. Payments are simulated:
no card is charged and no merchant keys are present. A signed `.apk` is not built here —
the installable web app is the phone build; wrapping it in a native shell is the next step.

## Verify

```sh
bun run typecheck
bun run build
```
