# React + Vite App Scaffold (Pellerex Managed App Service)

A client-side React app, built with Vite, served as static assets on **nginx**, and reached through
**ProxyApi** as an anonymous route at `https://app.pellerex.com/proxy/{ProductName}/{env}/`. There is
**no Node runtime in production** — the container is pure nginx + the built bundle.

This is the template for the **Managed App Service** product. It mirrors the platform contract the
.NET/Go API scaffolds use (port `9000` via the `<port-number>` token, `/health/{startup,live,ready}`
health endpoints, runtime config injection), with the differences a static SPA needs.

## What's in here

| Path | Purpose |
|---|---|
| `src/` | React app — routing, a sample API helper, a generic OIDC (PKCE) login helper |
| `index.html` | Loads `env.js` from inside the app, at its address with or without the closing slash, then resolves the runtime base path so assets work under any prefix |
| `public/env.js` | Runtime config for local development (in the container nginx serves the `env.js` that `env.sh` writes instead) |
| `nginx.conf` | `listen <port-number>` (→ 9000), exact-match health endpoints, SPA fallback |
| `Dockerfile` | Multi-stage: `node build` → `nginx:alpine` runtime, plus a `unit-tests` stage the default build skips |
| `docker-entrypoint.d/env.sh` | Writes `env.js` from env vars at container start (build once, run everywhere) |
| `infrastructure/Helm/` | `Deployment` + `Service` (ClusterIP) + per-env values; health probes; no service account token in the pod; a 15 second wait before a pod stops (120 seconds in all); an autoscaler, made when `autoscaling.enabled` is true in the values file; **no Ingress** |
| `infrastructure/azure-containers-pipelines.yml` | CI: unit tests → `npm ci` → build → docker → push |

## Local development

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # -> dist/
npm test         # unit tests (Vitest): the *.test.ts(x) files beside the code
```

Both CI builds (GitHub and Azure DevOps) run the unit tests before they build the image, in the
Dockerfile's `unit-tests` stage, and keep the results and line coverage as the `test-coverage`
artifact that Pellerex shows on the app's Test Coverage tab. A failing test stops the build.

Edit `public/env.js` for local runtime config. In the container nginx never serves this file: it
serves the `env.js` that `docker-entrypoint.d/env.sh` writes from environment variables at start.

## Runtime config (no secrets!)

A static SPA ships everything to the browser, so **no secret may ever reach the web tier** (WA-D9).
Only public values are injected, via `window.__PELLEREX_ENV__` in `env.js`:

| Key | Meaning |
|---|---|
| `apiBaseUrl` | Backend base URL the app calls (in v1/Mode 1 this is the tenant's OWN backend) |
| `oidcIssuer` / `oidcClientId` / `oidcAudience` / `oidcRedirectUri` | Tenant IDP (e.g. Auth0): public client, PKCE, no secret. An empty `oidcRedirectUri` means the app's own `/callback` |
| `environment` | `qualityassurance` / `staging` / `production` |
| `appInsightsConnectionString` | Browser RUM (optional) |
| `basePath` | Usually empty — derived from the URL at runtime |

## Auth (v1 = Mode 1)

The app logs the user into the **tenant's own IDP** (Auth0 or any OIDC provider) via Authorization
Code + PKCE and calls the **tenant's own backend** with that token. Those calls do not traverse
Pellerex; CORS is the backend's concern. (Pellerex-hosted APIs honouring third-party tokens is a
later phase — Mode 2.)

## How it's reached

The pod is a `ClusterIP` `Service` with **no Ingress of its own**. ProxyApi serves it anonymously at
`app.pellerex.com/proxy/{ProductName}/{env}/` and strips that prefix before forwarding to nginx.
nginx does the SPA deep-link fallback (`try_files … /index.html`).
