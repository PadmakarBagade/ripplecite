export interface RedactionMatch {
  line: number;
  rule: string;
}

export interface RedactResult {
  content: string;
  redactions: RedactionMatch[];
}

interface SecretRule {
  name: string;
  pattern: RegExp;
  replace: (match: string) => string;
}

const SECRET_RULES: SecretRule[] = [
  {
    name: 'private_key_block',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => '[REDACTED_PRIVATE_KEY]',
  },
  {
    name: 'github_token',
    pattern: /\b(gh[pousr]_[A-Za-z0-9_]{16,255}|github_pat_[A-Za-z0-9_]{16,255})\b/g,
    replace: () => '[REDACTED_SECRET]',
  },
  {
    name: 'aws_access_key',
    pattern: /\b((?:AKIA|ASIA)[0-9A-Z]{16})\b/g,
    replace: () => '[REDACTED_SECRET]',
  },
  {
    name: 'google_api_key',
    pattern: /\b(AIza[0-9A-Za-z_-]{30,})\b/g,
    replace: () => '[REDACTED_SECRET]',
  },
  {
    name: 'openai_or_stripe_key',
    pattern: /\b(sk-(?:live-|test-|proj-)?[A-Za-z0-9_-]{20,})\b/g,
    replace: () => '[REDACTED_SECRET]',
  },
  {
    name: 'slack_token',
    pattern: /\b(xox[baprs]-[0-9A-Za-z-]{10,})\b/g,
    replace: () => '[REDACTED_SECRET]',
  },
  {
    name: 'connection_string_credentials',
    pattern:
      /\b((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqp):\/\/)([^:\s/@]+):([^@\s/]+)@/gi,
    replace: (match) => {
      const idx = match.indexOf('://');
      const scheme = idx >= 0 ? match.slice(0, idx + 3) : '';
      return `${scheme}[REDACTED_USER]:[REDACTED_PASSWORD]@`;
    },
  },
  {
    name: 'generic_secret_assignment',
    pattern:
      /((?:password|passwd|secret|api_?key|access_?token|auth_?token|private_?key)\s*[:=]\s*['"])([^'"\n]{8,})(['"])/gi,
    replace: (match) => {
      const quoteMatch = match.match(/^([^'"]*['"])([\s\S]*)(['"])$/);
      if (!quoteMatch) return '[REDACTED_SECRET]';
      return `${quoteMatch[1]}[REDACTED_SECRET]${quoteMatch[3]}`;
    },
  },
];

function offsetToLine(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/**
 * Scans text for secrets, tokens, private keys, and connection strings.
 * Redacts matched values before storage and returns locations without secret values (SPEC §6).
 */
export function redactSecrets(input: string): RedactResult {
  let content = input;
  const redactions: RedactionMatch[] = [];

  for (const rule of SECRET_RULES) {
    rule.pattern.lastIndex = 0;
    const matches: Array<{ index: number; text: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = rule.pattern.exec(content)) !== null) {
      matches.push({ index: m.index, text: m[0] });
    }
    if (matches.length === 0) continue;

    for (const hit of matches) {
      redactions.push({
        line: offsetToLine(content, hit.index),
        rule: rule.name,
      });
    }

    rule.pattern.lastIndex = 0;
    content = content.replace(rule.pattern, (matched) => rule.replace(matched));
  }

  redactions.sort((a, b) => a.line - b.line);
  return { content, redactions };
}
