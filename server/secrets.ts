/** Server-only credential redaction, shared by adapters, errors, and diagnostics. */
const secrets = new Set<string>();

export function registerSecrets(values: readonly string[]): void {
  for (const value of values) {
    // Very short misconfigured keys would corrupt ordinary log and model text.
    if (value.length >= 8) secrets.add(value);
  }
}

export function redactSecrets(text: string): string {
  // Longest first also covers credentials that share a prefix.
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    text = text.split(secret).join('[REDACTED]');
    const encoded = encodeURIComponent(secret);
    if (encoded !== secret) text = text.split(encoded).join('[REDACTED]');
    const escaped = JSON.stringify(secret).slice(1, -1);
    if (escaped !== secret) text = text.split(escaped).join('[REDACTED]');
  }
  return text;
}
