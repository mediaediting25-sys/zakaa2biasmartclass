import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Public: Zeko answers from the knowledge entries the caller's roles allow. No sign-in is needed,
 * so a visitor on the home page gets the same path as a signed-in teacher. The server decides the
 * roles from the session, never from this payload.
 */
export const askZeko = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({
        question: z.string().trim().min(3).max(300),
        screen: z.string().trim().max(200).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { answerZeko } = await import("@/server/assistant/answer.server");
    return answerZeko(data.question, data.screen);
  });
