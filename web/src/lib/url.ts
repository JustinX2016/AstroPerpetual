/**
 * Returns a normalized URL string only when the scheme is strictly `http:` or `https:`.
 * Prevents `javascript:` / `data:` / malformed URL injection from network configs.
 */
export function safeHttpUrl(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return "";
  } catch {
    return "";
  }
}
