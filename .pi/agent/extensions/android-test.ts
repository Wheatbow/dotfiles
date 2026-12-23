/**
 * Gated Android testing.
 *
 * Tests that take the device are not run until the user invokes `/test`
 * (optionally with instructions, e.g. `/test only the quick tests`), which
 * arms test mode and starts a run. While unarmed, device/UI test invocations
 * are blocked in `tool_call` and the model is told to only prepare tests.
 * When the armed run settles, `handback.sh` returns the device to Termux and
 * test mode disarms again.
 */
import os from "node:os";
import path from "node:path";
import { type ExtensionAPI, isToolCallEventType } from "@earendil-works/pi-coding-agent";

const HANDBACK = path.join(os.homedir(), ".pi/agent/skills/termux-android-dev/scripts/handback.sh");

// Heuristic: commands that execute tests against the device.
const TEST_RUN =
  /\bconnected(?:[A-Z]\w*)?Test\b|\bconnectedCheck\b|\bam\s+instrument\b|\buiautomator\b|\bmonkey\b/;

// Heuristic: commands that can leave an app on screen (for package collection).
const UI_DRIVE =
  /\badb\b[^\n]*(?:\b(?:input|monkey|uiautomator|screencap)\b|\bam\s+(?:start|start-activity|instrument)\b)|\bconnected(?:Android|Debug|Release)?Test\b|\bconnectedCheck\b|\bam\s+instrument\b/;

// Package names from `am start -n pkg/.Activity`, component strings, `monkey -p pkg`.
const PKG_PATTERNS = [
  /\bmonkey\b[^\n]*?(?:-p|--pkg)\s+([A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+)/g,
  /\b(?:-n|--component)\s+([A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+)\//g,
  /\b([A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+)\/[A-Za-z0-9_.$]+/g,
];

function packagesIn(cmd: string): string[] {
  const found = new Set<string>();
  for (const re of PKG_PATTERNS) {
    for (const m of cmd.matchAll(re)) found.add(m[1]);
  }
  return [...found];
}

export default function androidTest(pi: ExtensionAPI) {
  let armed = false;
  let packages = new Set<string>();

  pi.on("session_start", async (_event, ctx) => {
    armed = false;
    for (const entry of ctx.sessionManager.getEntries()) {
      if (entry.type === "custom" && entry.customType === "android-test") {
        const data = entry.data as { armed?: unknown } | undefined;
        if (typeof data?.armed === "boolean") armed = data.armed;
      }
    }
    packages.clear();
  });

  pi.on("before_agent_start", (event) => {
    if (armed) return;
    event.systemPromptOptions.sections["android-test"] =
      "Device test execution is gated. Do not run UI/instrumented tests (Gradle connected*Test or connectedCheck, `adb shell am instrument`, uiautomator, monkey) unless the user invokes /test. Write and build the tests, then stop and report that they are ready.";
  });

  pi.registerCommand("test", {
    description: "Arm and start a device test run: /test [instructions]",
    handler: async (args, ctx) => {
      await ctx.waitForIdle();
      armed = true;
      packages.clear();
      pi.appendEntry("android-test", { armed: true });
      const extra = (args ?? "").trim();
      const msg = extra
        ? `Test mode is armed. Run the prepared tests now, following these instructions: ${extra}`
        : "Test mode is armed. Run the prepared tests now.";
      pi.sendUserMessage(msg);
    },
  });

  pi.on("tool_call", async (event) => {
    if (!isToolCallEventType("bash", event)) return;
    const cmd = event.input.command;
    if (!armed) {
      if (TEST_RUN.test(cmd)) {
        return {
          block: true,
          reason:
            "Device test execution is gated. Prepare/build the tests and stop; the user arms a run with /test when the device is free.",
        };
      }
      return;
    }
    if (UI_DRIVE.test(cmd)) {
      for (const pkg of packagesIn(cmd)) packages.add(pkg);
    }
  });

  pi.on("agent_settled", async (_event, ctx) => {
    if (!armed) return;
    armed = false;
    pi.appendEntry("android-test", { armed: false });
    const args = [...packages];
    packages.clear();
    try {
      const res = await pi.exec(HANDBACK, args, { timeout: 45_000 });
      if (res.code === 0) {
        ctx.ui.notify(
          args.length ? `android test: handed device back (force-stopped ${args.join(", ")})` : "android test: returned to Termux",
          "info",
        );
      } else {
        ctx.ui.notify(`android handback failed (${res.code}): ${(res.stderr || res.stdout).trim()}`, "error");
      }
    } catch (err) {
      ctx.ui.notify(`android handback failed: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
  });
}
