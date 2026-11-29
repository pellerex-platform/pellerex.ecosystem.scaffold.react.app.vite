// Runtime config for local development (npm run dev and npm run preview).
//
// The build copies this file into the image, but in the container nginx never serves it: every
// env.js request gets /runtime-config/env.js instead, which docker-entrypoint.d/env.sh writes
// from environment variables when the container starts, before nginx (WA-D7). The keys stay the
// same as in env.sh and src/config/env.ts. ONLY public values may ever appear here: no secret
// reaches the browser (WA-D9 / WA-R2).
window.__PELLEREX_ENV__ = {
  apiBaseUrl: "",
  oidcIssuer: "",
  oidcClientId: "",
  oidcAudience: "",
  oidcRedirectUri: "",
  environment: "development",
  appInsightsConnectionString: "",
  basePath: "",
};
