const PERSONAL_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'ymail.com',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'protonmail.com',
  'proton.me',
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return EMAIL_REGEX.test(trimmed);
}

export function extractDomainFromEmail(email: string): string {
  const parts = email.trim().toLowerCase().split('@');
  if (parts.length !== 2) return '';
  return parts[1].replace(/^www\./, '');
}

export function extractDomainFromWebsite(website: string): string {
  const raw = website.trim().toLowerCase();
  if (!raw) return '';
  try {
    const withProtocol = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
    const url = new URL(withProtocol);
    return url.hostname.replace(/^www\./, '');
  } catch {
    return raw
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .split('?')[0]
      .trim();
  }
}

/**
 * Checks whether an email uses a public mailbox provider.
 * Exception: if the company's own domain is the same as the email provider, keep it.
 */
export function isPersonalEmail(email: string, companyDomain: string): boolean {
  const emailDomain = extractDomainFromEmail(email);
  if (!emailDomain) return false;
  if (!PERSONAL_EMAIL_DOMAINS.has(emailDomain)) return false;

  const normalizedCompanyDomain = companyDomain.trim().toLowerCase().replace(/^www\./, '');
  if (normalizedCompanyDomain && normalizedCompanyDomain === emailDomain) {
    return false;
  }
  return true;
}

/**
 * Extracts the root brand label from a domain (e.g. "acme.io" -> "acme", "mail.acme.co.uk" -> "acme").
 */
function getRegistrableBase(domain: string): string {
  const clean = domain.trim().toLowerCase().replace(/^www\./, '');
  if (!clean) return '';
  const parts = clean.split('.').filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];

  // Handle common two-part public suffixes like .co.uk, .com.au, .co.in
  const twoPartSuffixes = new Set(['co.uk', 'com.au', 'co.in', 'org.uk', 'com.br', 'co.jp']);
  const lastTwo = parts.slice(-2).join('.');
  if (parts.length >= 3 && twoPartSuffixes.has(lastTwo)) {
    return parts[parts.length - 3];
  }
  return parts[parts.length - 2];
}

/**
 * Checks whether the email domain belongs to the company,
 * allowing reasonable variations such as different TLDs (e.g. pat@acme.io vs acme.com).
 */
export function isDomainMatch(email: string, companyDomain: string): boolean {
  const emailDomain = extractDomainFromEmail(email);
  const compDomain = companyDomain.trim().toLowerCase().replace(/^www\./, '');

  // If no company domain was provided in CSV, we cannot prove mismatch -> allow
  if (!compDomain) return true;
  if (!emailDomain) return false;

  if (emailDomain === compDomain) return true;
  if (emailDomain.endsWith(`.${compDomain}`) || compDomain.endsWith(`.${emailDomain}`)) {
    return true;
  }

  const emailBase = getRegistrableBase(emailDomain);
  const compBase = getRegistrableBase(compDomain);
  if (emailBase && compBase && emailBase === compBase) {
    return true;
  }

  return false;
}

const FIRST_NAME_PREFIX_REGEX = /^(?:professor|prof|dr|mr|mrs|ms|miss|sir)\.?\s+/i;
const EMOJI_AND_SYMBOLS_REGEX = /[\p{Emoji_Presentation}\p{Extended_Pictographic}\u200d\ufe0f★☆•™®©♦♠♣♥✓✔✕✖]/gu;

/**
 * Cleans a person's first name per assignment rules:
 * - Removes prefixes (Dr, Prof, Professor, Mr, Mrs, Ms, Miss, Sir) with/without period
 * - Removes emojis and symbols
 * - If a prefix or symbol was removed and >1 word remains, keeps only the first word
 *   (e.g. "Dr. Mary Ann" -> "Mary", while "Jane Smith" stays "Jane Smith").
 */
export function cleanFirstName(rawName: string): string {
  let value = (rawName || '').trim();
  if (!value) return '';

  let removedPrefixOrSymbol = false;

  const withoutSymbols = value.replace(EMOJI_AND_SYMBOLS_REGEX, '').trim();
  if (withoutSymbols !== value) {
    removedPrefixOrSymbol = true;
    value = withoutSymbols;
  }

  // Loop in case of stacked prefixes or leading punctuation
  while (FIRST_NAME_PREFIX_REGEX.test(value)) {
    value = value.replace(FIRST_NAME_PREFIX_REGEX, '').trim();
    removedPrefixOrSymbol = true;
  }

  // Strip stray leading/trailing non-letter punctuation (keeping hyphens/apostrophes inside names)
  const trimmedPunct = value.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').trim();
  if (trimmedPunct !== value) {
    removedPrefixOrSymbol = true;
    value = trimmedPunct;
  }

  const words = value.split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  if (removedPrefixOrSymbol && words.length > 1) {
    return words[0];
  }
  return words.join(' ');
}

const COMPANY_SUFFIX_REGEX =
  /,?\s*\b(?:pvt\.?\s*ltd\.?|pte\.?\s*ltd\.?|co\.?\s*ltd\.?|limited|ltd\.?|inc\.?|incorporated|corp\.?|corporation|llc|l\.l\.c\.|llp|l\.l\.p\.|lp|plc|gmbh|s\.a\.|s\.r\.l\.|b\.v\.|n\.v\.|oy|ab|ag|pty\.?\s*ltd\.?)\b\.?/gi;

/**
 * Cleans a company name per assignment rules:
 * - Handles parenthetical full names like "TFWW, Inc (TForce Worldwide)" -> "TForce Worldwide"
 * - Removes extra headlines like "Forceget Supply Chain Logistics - Powered by AI"
 * - Removes legal suffixes like Ltd, Pte Ltd, Co Ltd, Inc, LLP, LLC, etc.
 */
export function cleanCompanyName(rawCompany: string): string {
  let value = (rawCompany || '').trim();
  if (!value) return '';

  value = value.replace(EMOJI_AND_SYMBOLS_REGEX, '').trim();

  // Handle cases like "TFWW, Inc (TForce Worldwide)" where acronym + suffix precedes full name in parens
  const parenMatch = value.match(/^(.+?)\s*\(([^()]{3,})\)\s*$/);
  if (parenMatch) {
    const outside = parenMatch[1].trim();
    const inside = parenMatch[2].trim();
    const outsideWithoutSuffix = outside.replace(COMPANY_SUFFIX_REGEX, '').trim();
    // If outside had a legal suffix or looks like a short acronym, prefer the clean inside name
    if (outsideWithoutSuffix !== outside || outsideWithoutSuffix.length <= 6) {
      value = inside;
    } else {
      value = outside;
    }
  }

  // Remove extra headlines after " - ", " | ", " – ", " — "
  value = value.replace(/\s+(?:-|–|—|\|)\s+.*$/, '').trim();

  // Remove legal suffixes (run twice to catch stacked suffixes like ", Co., Ltd.")
  value = value.replace(COMPANY_SUFFIX_REGEX, '').trim();
  value = value.replace(COMPANY_SUFFIX_REGEX, '').trim();

  // Clean trailing commas, periods, or dashes
  value = value.replace(/[,;:\-–—.]+$/, '').trim();

  return value;
}

