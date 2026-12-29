import { describe, expect, it } from "vitest";
import autoscaler from "../infrastructure/Helm/templates/hpa.yaml?raw";
import chart from "../infrastructure/Helm/templates/deployment.yaml?raw";
import productionValues from "../infrastructure/Helm/values.production.yaml?raw";
import qualityAssuranceValues from "../infrastructure/Helm/values.qualityassurance.yaml?raw";
import stagingValues from "../infrastructure/Helm/values.staging.yaml?raw";

// The autoscaler (hpa.yaml), the deployment it adds copies to and the values files that switch it
// on are read as text: Helm does not run in the unit tests.

// The settings under "autoscaling:" in a values file, by name
function autoscalingSettings(values: string): Record<string, string> {
  const block = /^autoscaling:\n((?: {2}\S.*\n)+)/m.exec(values)?.[1] ?? "";

  return Object.fromEntries([...block.matchAll(/^ {2}(\w+): (.+)$/gm)].map(([, name, value]) => [name, value]));
}

describe("the autoscaler", () => {
  it.each([
    { environment: "production", values: productionValues, copies: "2" },
    { environment: "staging", values: stagingValues, copies: "1" },
    { environment: "quality assurance", values: qualityAssuranceValues, copies: "1" },
  ])("is off in $environment, and switched on keeps at least the $copies the app runs", ({ values, copies }) => {
    expect(/^replicaCount: (\S+)$/m.exec(values)?.[1]).toBe(copies);
    expect(autoscalingSettings(values)).toEqual({
      enabled: "false",
      minReplicas: copies,
      maxReplicas: "4",
      targetCPUAverageValue: "150m",
    });
  });

  it("acts on every setting the values files give it", () => {
    const settings = Object.keys(autoscalingSettings(productionValues));

    expect(settings).not.toHaveLength(0);
    settings.forEach((setting) => expect(autoscaler).toContain(`.Values.autoscaling.${setting} }}`));
  });

  it("adds copies to the app's own deployment", () => {
    const deploymentName = /^kind: Deployment\nmetadata:\n {2}name: (.+)$/m.exec(chart)?.[1];
    const scaledName = /^ {4}kind: Deployment\n {4}name: (.+)$/m.exec(autoscaler)?.[1];

    expect(deploymentName).toBeDefined();
    expect(scaledName).toBe(deploymentName);
  });

  it("leaves the deployment a number of copies whether it is on or off", () => {
    const copies = /^ {2}\{\{- if \.Values\.autoscaling\.enabled \}\}\n([\s\S]*?)^ {2}strategy:/m.exec(chart)?.[1] ?? "";
    const [switchedOn, switchedOff] = copies.split("  {{- else }}\n");

    expect(switchedOn).toContain("  replicas: {{ max $running (int .Values.autoscaling.minReplicas) }}\n");
    expect(switchedOff).toBe("  replicas: {{ .Values.replicaCount }}\n  {{- end }}\n");
  });
});
