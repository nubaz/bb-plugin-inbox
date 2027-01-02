// Laters (CONTEXT.md): the RPC contract between the
// plugin's server, which stores them (ADR 0007), and the Inbox tab.
import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

/** Out of sight until the thread has something new. */
export const laterSchema = z
  .object({
    threadId: z.string().min(1),
    laterAt: z.number(),
    client: z.string(),
  })
  .strict();
export type Later = z.infer<typeof laterSchema>;

const keysInput = z.object({ keys: z.array(z.string().min(1)) }).strict();
const markInput = z
  .object({ threadId: z.string().min(1), client: z.string().max(200) })
  .strict();

/** The tag a thread's Later reads refresh on. */
export function signOffTag(threadId: string): string {
  return `sign-off:${threadId}`;
}

export const verificationRpcContract = defineRpcContract({
  laters: {
    input: keysInput,
    output: z.record(z.string(), laterSchema.nullable()),
    keyTags: (key) => [signOffTag(key)],
  },
  /** When the Inbox started (ADR 0010); recorded once, on first run. */
  inboxStart: {
    input: z.null(),
    output: z.object({ startedAt: z.number() }).strict(),
  },
  later: { input: markInput, output: laterSchema },
  /** Takes the thread out of Later, back to where its own state puts it. */
  unlater: {
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: z.null(),
  },
});
