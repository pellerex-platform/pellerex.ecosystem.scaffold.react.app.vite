import { describe, expect, it } from "vitest";
import releaseFile from "../.github/workflows/cd.yaml?raw";
import dockerfile from "../Dockerfile?raw";
import chart from "../infrastructure/Helm/templates/deployment.yaml?raw";
import nginxConfig from "../nginx.conf?raw";

// The image (Dockerfile), nginx's settings (nginx.conf), the chart's pod (deployment.yaml) and the
// release file (cd.yaml) are read as text: nginx does not run in the unit tests. The runtime stage is
// the Dockerfile's last stage, the one the image is.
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

  it("pod that leaves has 120 seconds in all, set once for the whole pod, as the API templates and the platform charts", () => {
    const lines = chart.split("\n");
    const account = lines.find((line) => line.trim().startsWith("serviceAccountName:"));
    const podIndent = account?.slice(0, account.length - account.trimStart().length);
    const stopTimeLines = lines.filter((line) => line.trim().startsWith("terminationGracePeriodSeconds:"));

    expect(account).toBeDefined();
    expect(stopTimeLines).toEqual([`${podIndent}terminationGracePeriodSeconds: 120`]);
  });

  it("waits 15 seconds before nginx is told to stop, so the requests it holds finish first", () => {
    const lines = chart.split("\n");
    const lifecycle = lines.findIndex((line) => line.trim() === "lifecycle:");
    const containerIndent = lines[lifecycle]?.slice(0, lines[lifecycle].length - lines[lifecycle].trimStart().length);
    const containers = lines.findIndex((line) => line.trim() === "containers:");

    expect(lines.filter((line) => line.trim() === "lifecycle:")).toHaveLength(1);
    expect(lifecycle).toBeGreaterThan(containers);
    expect(lines.slice(lifecycle, lifecycle + 4)).toEqual([
      `${containerIndent}lifecycle:`,
      `${containerIndent}  preStop:`,
      `${containerIndent}    sleep:`,
      `${containerIndent}      seconds: 15`,
    ]);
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

  // Kubernetes allows 63 characters in a container's name, and the chart's name holds the app space's
  // name and the app's own.
  it("pod's container name is cut to the 63 characters Kubernetes allows", () => {
    expect(chart.split("\n")).toContain('        - name: {{ .Chart.Name | trunc 63 | trimSuffix "-" }}');
  });

  // The setup fills the mark in with the app's own name, hyphens kept, so no two apps of an app
  // space are installed under one name.
  it("is installed under a name of its own in every environment", () => {
    const installedNames = releaseFile
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("helm_release_name"));

    expect(installedNames).toEqual(Array(3).fill('helm_release_name: "<managed-service-name>-app"'));
  });
});
