/** Extract a useful message without turning plain error objects into "[object Object]". */
export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (error !== null && typeof error === "object") {
    const details = error as Record<string, unknown>;
    for (const key of ["message", "error"]) {
      const value = details[key];
      if (typeof value === "string" && value.trim()) return value;
    }
    try {
      return JSON.stringify(error) ?? "تعذر عرض تفاصيل الخطأ.";
    } catch {
      return "تعذر عرض تفاصيل الخطأ.";
    }
  }
  return error == null ? "" : String(error);
}

/** الصياغة العربية الصحيحة للعدد مع «مرة». */
export function attemptsLabel(count: number): string {
  if (count === 1) return "مرة واحدة";
  if (count === 2) return "مرتين";
  if (count >= 3 && count <= 10) return `${count} مرات`;
  return `${count} مرة`;
}