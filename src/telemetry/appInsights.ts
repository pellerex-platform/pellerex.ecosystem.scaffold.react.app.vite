// Browser RUM via Azure Application Insights (WA-D9: the connection string is public
// runtime config, injected through env.js — it is NOT a secret).
//
// Initialised once at startup IF the platform populated appInsightsConnectionString;
// tenants that opt out of monitoring simply leave it empty and this module is a no-op.
// enableAutoRouteTracking records SPA route changes as page views, so the portal's
// monitoring views get request/page telemetry without per-page instrumentation.
import { ApplicationInsights } from "@microsoft/applicationinsights-web";

import { env } from "../config/env";

let appInsights: ApplicationInsights | undefined;

export function initTelemetry(): void {
  if (!env.appInsightsConnectionString || appInsights) {
    return;
  }

  appInsights = new ApplicationInsights({
    config: {
      connectionString: env.appInsightsConnectionString,
      enableAutoRouteTracking: true,
    },
  });

  appInsights.loadAppInsights();

  // Stamp every telemetry item with the product identity + environment so the
  // portal can slice by role/environment (the browser analogue of the API
  // scaffolds' service.name / Environment log enrichment).
  appInsights.addTelemetryInitializer((item) => {
    item.tags = item.tags ?? {};
    item.tags["ai.cloud.role"] = "RepoUniqueNormalisedIdentifier";
    item.data = item.data ?? {};
    item.data["Environment"] = env.environment;

    // A page view and its load timing carry the page address in baseData.uri, and a page view
    // the address it came from in baseData.refUri. No other item fills either field. The
    // sign-in callback address holds the sign-in code and state in its query string, so both
    // addresses are kept without it.
    if (typeof item.baseData?.uri === "string") {
      item.baseData.uri = withoutQueryString(item.baseData.uri);
    }

    if (typeof item.baseData?.refUri === "string") {
      item.baseData.refUri = withoutQueryString(item.baseData.refUri);
    }
  });

  appInsights.trackPageView();
}

/** The address up to its query string, so nothing in the query string is ever recorded. */
function withoutQueryString(address: string): string {
  return address.split("?", 1)[0];
}

/** The live client, for manual trackEvent/trackException calls (undefined when RUM is off). */
export function getAppInsights(): ApplicationInsights | undefined {
  return appInsights;
}
