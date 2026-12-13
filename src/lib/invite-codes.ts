/** Shared by the signup screens and by the server functions: phone identity and code formatting. */

export const PHONE_EMAIL_DOMAIN = "phone.zakaa2bia.app";

/** Egyptian and international numbers are stored as digits; a leading +20/0020 becomes 0. */
export function normalizePhone(value: string): string {
  let digits = (value ?? "").replace(/[^0-9]/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("20") && digits.length === 12) digits = `0${digits.slice(2)}`;
  if (digits.length === 10 && digits.startsWith("1")) digits = `0${digits}`;
  return digits;
}

export function isValidPhone(value: string): boolean {
  const digits = normalizePhone(value);
  return digits.length >= 8 && digits.length <= 15;
}

/** Supabase signs in with an email, so a phone account gets a deterministic address nobody reads. */
export function phoneToEmail(value: string): string {
  return `${normalizePhone(value)}@${PHONE_EMAIL_DOMAIN}`;
}

/** One field on the login screen takes either a phone number or an email. */
export function loginEmail(identifier: string): string {
  const value = (identifier ?? "").trim();
  return value.includes("@") ? value : phoneToEmail(value);
}

/** Codes are typed by hand: drop the dashes, ignore case, keep the letters and digits. */
export function normalizeCode(value: string): string {
  return (value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

export function formatCode(value: string): string {
  const code = normalizeCode(value);
  return code.length > 5 ? `${code.slice(0, 5)}-${code.slice(5)}` : code;
}

/** Every failure a person can hit while redeeming a code, in his own words. */
export function codeErrorMessage(message: string): string {
  const text = message ?? "";
  if (/already used/i.test(text)) return "الكود ده اتستخدم قبل كده. اطلب كود جديد من اللي أداهولك.";
  if (/revoked/i.test(text)) return "الكود ده ملغي. اطلب كود جديد.";
  if (/expired/i.test(text)) return "الكود ده انتهت صلاحيته. اطلب كود جديد.";
  if (/first registration/i.test(text)) return "كود المعلم بيتستخدم مرة واحدة عند أول تسجيل. لو عندك حساب، جدّد الباقة من صفحة الأسعار.";
  if (/for students only/i.test(text)) return "الكود ده كود طالب، مش لحسابك.";
  if (/for parents only/i.test(text)) return "الكود ده كود ولي أمر، مش لحسابك.";
  if (/already registered|already chosen/i.test(text)) return "عندك حساب بالفعل. سجّل الدخول عادي.";
  if (/invalid code/i.test(text)) return "الكود مش صحيح. راجع الحروف والأرقام.";
  if (/blocked/i.test(text)) return "الحساب ده محظور.";
  if (/parent code limit/i.test(text)) return "وصلت لحد أكواد ولي الأمر المسموح. لو محتاج كود زيادة، اطلب من الإدارة.";
  // حدود الباقة (مقررات وطلاب) بتيجي من قاعدة البيانات بالعربي وجاهزة للعرض زي ما هي.
  if (/الحد الأقصى/.test(text)) return text;
  return "تعذّر استخدام الكود. حاول تاني أو اطلب كود جديد.";
}
