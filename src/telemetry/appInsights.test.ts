import type { ITelemetryItem } from "@microsoft/applicationinsights-web";
import { afterEach, describe, expect, it, vi } from "vitest";

// Application Insights' browser library stands in with a recorder: a client is made, and
// nothing is sent.
const { ApplicationInsights } = vi.hoisted(() => ({
  ApplicationInsights: vi.fn(function () {
    return { loadAppInsights: vi.fn(), addTelemetryInitializer: vi.fn(), trackPageView: vi.fn() };
  }),
}));
vi.mock("@microsoft/applicationinsights-web", () => ({ ApplicationInsights }));

const ENVIRONMENT = "staging";
const CONNECTION_STRING = "InstrumentationKey=00000000-0000-0000-0000-000000000000";

// The app's own address, and the sign-in page of the tenant's identity provider it comes back from
const APP_ADDRESS = "https://app.example.com";
const SIGN_IN_ADDRESS = "https://sign-in.example.com/";

// The sign-in callback address as the identity provider sends the browser back to it, and the
// same address without its query string
const SIGN_IN_CALLBACK_ADDRESS = `${APP_ADDRESS}/callback?code=abc&state=xyz`;
const CALLBACK_ADDRESS = `${APP_ADDRESS}/callback`;

// Loads the telemetry afresh with an env.js for the environment that names the given
// connection string, and starts it, as the app does once when it starts.
async function startTelemetryWith(appInsightsConnectionString: string) {
  vi.resetModules();
  vi.doMock("../config/env", () => ({
    env: { appInsightsConnectionString, environment: ENVIRONMENT },
  }));
  const telemetry = await import("./appInsights");
  telemetry.initTelemetry();
  return telemetry;
}

// Starts the telemetry and returns the step it adds to every item before the item is sent.
async function startTelemetryAndGetInitializer() {
  const client = (await startTelemetryWith(CONNECTION_STRING)).getAppInsights();
  return vi.mocked(client!.addTelemetryInitializer).mock.calls[0][0];
}

// The connection string is public browser settings, written by the SetupMonitoring
// provisioning step. An app that opted out of monitoring has none, and then sends nothing.
describe("browser telemetry", () => {
  afterEach(() => {
    ApplicationInsights.mockClear();
  });

  it("starts nothing when env.js names no connection string", async () => {
    const telemetry = await startTelemetryWith("");

    expect(ApplicationInsights).not.toHaveBeenCalled();
    expect(telemetry.getAppInsights()).toBeUndefined();
  });

  it("records page views, each tagged with the app's name and environment, when env.js names one", async () => {
    const client = (await startTelemetryWith(CONNECTION_STRING)).getAppInsights();

    expect(ApplicationInsights).toHaveBeenCalledWith({
      config: { connectionString: CONNECTION_STRING, enableAutoRouteTracking: true },
    });
    expect(client?.loadAppInsights).toHaveBeenCalled();
    expect(client?.trackPageView).toHaveBeenCalled();

    const tagItem = vi.mocked(client!.addTelemetryInitializer).mock.calls[0][0];
    const item: ITelemetryItem = { name: "page view" };
    tagItem(item);
    expect(item.tags).toEqual({ "ai.cloud.role": "RepoUniqueNormalisedIdentifier" });
    expect(item.data).toEqual({ Environment: ENVIRONMENT });
  });

  // The identity provider sends the browser back to /callback?code=...&state=..., the first
  // page view records that address, and the next page view records it as where it came from.
  // The sign-in code and state must never reach the telemetry.
  it("page view is recorded as /callback without the code and state when the sign-in callback opens", async () => {
    const pageView: ITelemetryItem = {
      name: "page view",
      baseType: "PageviewData",
      baseData: { uri: SIGN_IN_CALLBACK_ADDRESS, refUri: SIGN_IN_ADDRESS },
    };

    (await startTelemetryAndGetInitializer())(pageView);

    expect(pageView.baseData).toEqual({ uri: CALLBACK_ADDRESS, refUri: SIGN_IN_ADDRESS });
  });

  it("load timing is recorded as /callback without the code and state when the sign-in callback opens", async () => {
    const loadTiming: ITelemetryItem = {
      name: "page load timing",
      baseType: "PageviewPerformanceData",
      baseData: { uri: SIGN_IN_CALLBACK_ADDRESS, perfTotal: "00:00:00.120" },
    };

    (await startTelemetryAndGetInitializer())(loadTiming);

    expect(loadTiming.baseData).toEqual({ uri: CALLBACK_ADDRESS, perfTotal: "00:00:00.120" });
  });

  it("previous address is recorded as /callback without the code and state when the app moves on after sign-in", async () => {
    const pageView: ITelemetryItem = {
      name: "page view",
      baseType: "PageviewData",
      baseData: { uri: `${APP_ADDRESS}/`, refUri: SIGN_IN_CALLBACK_ADDRESS },
    };

    (await startTelemetryAndGetInitializer())(pageView);

    expect(pageView.baseData).toEqual({ uri: `${APP_ADDRESS}/`, refUri: CALLBACK_ADDRESS });
  });

  it("page view keeps its path when its address has no query string", async () => {
    const pageView: ITelemetryItem = {
      name: "page view",
      baseType: "PageviewData",
      baseData: { uri: `${APP_ADDRESS}/dashboard`, refUri: `${APP_ADDRESS}/` },
    };

    (await startTelemetryAndGetInitializer())(pageView);

    expect(pageView.baseData).toEqual({ uri: `${APP_ADDRESS}/dashboard`, refUri: `${APP_ADDRESS}/` });
  });
});
