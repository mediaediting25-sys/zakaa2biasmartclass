// Server-only: takes AI units before any model call and gives them back when a run produced nothing.
// Plan allowance is used first, then purchased or granted credit. The database does the counting
// (reserve_ai_usage), so two requests sent at the same moment cannot both pass the last unit.
import { encodeAiLimit, type AiKind, type AiLimitInfo } from "@/lib/ai-limit";
import { TEACHER_ACCESS_EXPIRED } from "@/lib/teacher-access";

type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: any; error: { message: string } | null }> };

/** Returns the reservation id (null for accounts with no limit, such as the owner). Throws the limit error. */
export async function reserveAi(admin: unknown, userId: string, kind: AiKind, units: number, ref: string): Promise<string | null> {
  const { data, error } = await (admin as Rpc).rpc("reserve_ai_usage", { _teacher: userId, _kind: kind, _units: units, _ref: ref });
  if (error || !data) throw new Error("تعذر التحقق من رصيد الذكاء الاصطناعي؛ حاول مرة أخرى.");
  if (data.ok) return (data.eventId as string | undefined) ?? null;
  if (data.reason === "no_access") throw new Error(TEACHER_ACCESS_EXPIRED);
  const info: AiLimitInfo = { kind, need: units, planLeft: data.planLeft ?? 0, credits: data.credits ?? 0, plan: data.plan ?? "", cap: data.cap ?? 0 };
  throw new Error(encodeAiLimit(info));
}

/**
 * Gives the units back. It never throws - a failed refund must not hide the real result - but it is never
 * silent either: it returns false and logs the event, so a unit a teacher paid for can be found in
 * ai_usage_events instead of quietly disappearing.
 */
export async function refundAi(admin: unknown, eventId: string | null): Promise<boolean> {
  if (!eventId) return true;
  try {
    const { error } = await (admin as Rpc).rpc("refund_ai_usage", { _event: eventId });
    if (error) {
      console.error("[ai] refund_ai_usage failed", { eventId, error: error.message });
      return false;
    }
    return true;
  } catch (e) {
    console.error("[ai] refund_ai_usage threw", { eventId, error: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

/** Reserve, run, and refund if the run threw or produced nothing. A run that is already going is never cut short. */
export async function withAiReservation<T>(admin: unknown, userId: string, kind: AiKind, units: number, ref: string, run: () => Promise<T>, produced: (result: T) => boolean): Promise<T> {
  const id = await reserveAi(admin, userId, kind, units, ref);
  try {
    const result = await run();
    if (!produced(result)) await refundAi(admin, id);
    return result;
  } catch (e) {
    await refundAi(admin, id);
    throw e;
  }
}
