import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  signOffTag,
  verificationRpcContract,
} from "../../shared/inbox-verification.js";
import { registerVerification } from "./index.js";

afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const host = createFakePluginHost({ pluginId: "inbox" });
  registerVerification(host.bb);
  return host;
}

describe("later", () => {
  it("stores a Later, read back through the keyed RPC, and refreshes the thread's reads", async () => {
    const { harness } = await setup();
    vi.setSystemTime(7_000);
    await expect(
      harness.behavior.callRpc("later", { threadId: "thr_1", client: "Mac" }),
    ).resolves.toEqual({ threadId: "thr_1", laterAt: 7_000, client: "Mac" });
    await expect(
      harness.behavior.callRpc("laters", { keys: ["thr_1", "thr_2"] }),
    ).resolves.toEqual({
      thr_1: { threadId: "thr_1", laterAt: 7_000, client: "Mac" },
      thr_2: null,
    });
    expect(harness.inspection.experimental_rpcInvalidations).toEqual([
      [signOffTag("thr_1")],
    ]);
  });

  it("is taken back by unlater, which refreshes the thread's reads too", async () => {
    const { harness } = await setup();
    await harness.behavior.callRpc("later", { threadId: "thr_1", client: "Mac" });
    await harness.behavior.callRpc("unlater", { threadId: "thr_1" });
    await expect(
      harness.behavior.callRpc("laters", { keys: ["thr_1"] }),
    ).resolves.toEqual({ thr_1: null });
    expect(harness.inspection.experimental_rpcInvalidations).toEqual([
      [signOffTag("thr_1")],
      [signOffTag("thr_1")],
    ]);
  });
});

describe("keyed reads", () => {
  it("tag each thread's row with the tag its writes invalidate", () => {
    expect(verificationRpcContract.laters.keyTags?.("thr_1", null)).toEqual([signOffTag("thr_1")]);
  });
});

describe("inboxStart (ADR 0010)", () => {
  it("is recorded on the first run and kept by every later run", async () => {
    vi.setSystemTime(1_000);
    const first = createFakePluginHost({ pluginId: "inbox" });
    registerVerification(first.bb);
    await expect(
      first.harness.behavior.callRpc("inboxStart", null),
    ).resolves.toEqual({ startedAt: 1_000 });

    vi.setSystemTime(9_000);
    const second = await first.harness.lifecycle.reload(registerVerification);
    await expect(
      second.harness.behavior.callRpc("inboxStart", null),
    ).resolves.toEqual({ startedAt: 1_000 });
  });
});
