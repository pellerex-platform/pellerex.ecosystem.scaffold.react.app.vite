import { describe, expect, it } from "vitest";
import dockerfile from "../Dockerfile?raw";
import chart from "../infrastructure/Helm/templates/deployment.yaml?raw";
import nginxConfig from "../nginx.conf?raw";

// The image (Dockerfile), nginx's settings (nginx.conf) and the chart's pod (deployment.yaml)
// are read as text: nginx does not run in the unit tests. The runtime stage is the Dockerfile's
// last stage, the one the image is.
const runtimeStage = dockerfile.slice(dockerfile.lastIndexOf("\nFROM "));

// The sign-in callback address, as the tenant's identity provider sends the browser back to it
const SIGN_IN_CALLBACK = "/callback?code=abc&state=xyz";

describe("the container", () => {
  it("image runs as nginx's own user, uid 101, when no chart setting names a user", () => {
    const users = [...runtimeStage.matchAll(/^USER (\S+)$/gm)].map(([, user]) => user);

    expect(users).toEqual(["101"]);
  });

  it("pod carries no key to the cluster's API, which nginx never calls", () => {
    const lines = chart.split("\n");
    const account = lines.find((line) => line.trim().startsWith("serviceAccountName:"));
    const podIndent = account?.slice(0, account.length - account.trimStart().length);
    const tokenLines = lines.filter((line) => line.trim().startsWith("automountServiceAccountToken:"));

    expect(account).toBeDefined();
    expect(tokenLines).toEqual([`${podIndent}automountServiceAccountToken: false`]);
  });

  it("access log writes the caller, time, method, path, status, size and browser, but no query string or referrer, when any page is asked", () => {
    const accessLogs = [...nginxConfig.matchAll(/\baccess_log ([^;]+);/g)].map(([, value]) => value);
    const format = /log_format without_query_or_referrer\s+((?:'[^']*'\s*)+);/.exec(nginxConfig)?.[1] ?? "";
    const loggedValues = [...format.matchAll(/\$(\w+)/g)].map(([, name]) => name);

    expect(accessLogs.filter((value) => value !== "off")).toEqual(["/dev/stdout without_query_or_referrer"]);
    expect(loggedValues).toEqual([
      "remote_addr",
      "time_local",
      "request_method",
      "path_without_query",
      "server_protocol",
      "status",
      "body_bytes_sent",
      "http_user_agent",
    ]);
  });

  it("logged path is /callback without the code and state when the sign-in callback is asked", () => {
    const pathRule = /map \$request_uri \$path_without_query \{\s*"~([^"]+)" \$1;\s*\}/.exec(nginxConfig)?.[1];

    expect(pathRule).toBeDefined();
    expect(new RegExp(pathRule!).exec(SIGN_IN_CALLBACK)?.[1]).toBe("/callback");
    expect(new RegExp(pathRule!).exec("/dashboard")?.[1]).toBe("/dashboard");
  });
});
