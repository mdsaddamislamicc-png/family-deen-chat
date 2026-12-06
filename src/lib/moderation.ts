export interface ModerationCheckResult {
  flagged: boolean;
  rule: string | null;
  reason: string | null;
}

interface SafetyRule {
  name: string;
  reason: string;
  pattern: RegExp;
}

const SAFETY_RULES: SafetyRule[] = [
  {
    name: 'Test Moderation Trigger',
    reason: 'Triggered safety moderation test keyword.',
    pattern: /\[test-moderation\]|\btest-flag-rule\b/i,
  },
  {
    name: 'Harassment & Threats Guard',
    reason: 'Threatening or abusive language is not permitted in family chats.',
    pattern:
      /\b(kill\s+you|murder\s+you|hurt\s+you|i\s+will\s+destroy\s+you|go\s+die|death\s+threat)\b/i,
  },
  {
    name: 'Severe Profanity & Abuse Guard',
    reason: 'Severe profanity or disrespectful language violates family guidelines.',
    pattern:
      /\b(f+u+c+k+|s+h+i+t+|b+i+t+c+h+|a+s+s+h+o+l+e+|b+a+s+t+a+r+d+|w+h+o+r+e+|s+l+u+t+)\b/i,
  },
  {
    name: 'Phishing & Scam Link Guard',
    reason: 'Suspicious scam or phishing solicitation detected.',
    pattern:
      /\b(send\s+otp|share\s+your\s+password|bank\s+pin|crypto\s+giveaway|wire\s+transfer\s+urgent|claim\s+free\s+prize)\b/i,
  },
  {
    name: 'Explicit Content Guard',
    reason: 'Inappropriate explicit content is blocked for family modesty.',
    pattern:
      /\b(porn|pornhub|xvideos|xnxx|xhamster|redtube|youporn|brazzers|chaturbate|stripchat|xxx|xxx\s*videos?|hardcore\s*porn|nude\s*(?:pics?|photos?|videos?)|send\s+nudes|onlyfans|sex\s*video|live\s+sex\s*cam|desi\s*sex|chudai)\b/i,
  },
];

export function evaluateSafetyModeration(text: string): ModerationCheckResult {
  const clean = text.trim();
  if (!clean) {
    return { flagged: false, rule: null, reason: null };
  }

  for (const rule of SAFETY_RULES) {
    if (rule.pattern.test(clean)) {
      return {
        flagged: true,
        rule: rule.name,
        reason: rule.reason,
      };
    }
  }

  return { flagged: false, rule: null, reason: null };
}
