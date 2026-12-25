/** Conservative diagnostic formatting: never inspect arbitrary objects. */
const secrets = new Set<string>();
export function registerLogSecret(value: string): void {
  if (!value) return;
  secrets.add(value);
  for (const part of value.split(';')) {
    const i = part.indexOf('=');
    if (i >= 0 && part.slice(i + 1).trim().length >= 4) secrets.add(part.slice(i + 1).trim());
  }
}
export function safeLog(value: unknown): string {
  if (typeof value !== 'string') {
    if (typeof value === 'number' || typeof value === 'boolean' || value == null) return String(value);
    return '[structured diagnostic omitted]';
  }
  let result = value;
  for (const secret of secrets) {
    result = result.split(secret).join('[REDACTED]');
    try { result = result.split(encodeURIComponent(secret)).join('[REDACTED]'); } catch { /* malformed Unicode */ }
  }
  // Omit entire URLs, including signed path components and fragments.
  result = result.replace(/https?:\/\/[^\s<>"']+/gi, '[URL REDACTED]');
  result = result.replace(/\b(?:cookie|set-cookie|authorization|proxy-authorization)\s*[:=].*/gi, '[HEADER REDACTED]');
  // eslint-disable-next-line no-control-regex -- strip control and bidi formatting characters from logs
  return result.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 8192);
}
