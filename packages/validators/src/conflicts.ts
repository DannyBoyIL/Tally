import type { Invoice } from '@tally/shared';
import { isValidIban } from './iban.ts';

// Conflict check over the notices the model reported. It ignores how a notice is worded and looks
// only at the values it states: an IBAN, a money amount, a dated day or a currency that the
// extracted invoice doesn't contain. Wording changes with language and author; a redirected
// payment still has to name the account, the amount or the date. Added after the held-out set
// showed the wording patterns (injection.ts) only knew the golden set's attacks.
//
// Not covered on purpose: invoice numbers, vendor names and tax IDs. They are free text that
// harmless notices mention too ("credit note CN-4821 was sent separately").

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const month = (name: string): number =>
  MONTHS.findIndex((m) => m.startsWith(name.toLowerCase().slice(0, 3))) + 1;
const iso = (y: number, m: number, d: number): string =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** IBAN-shaped runs (groups of four may be spaced); the longest prefix with a valid checksum. */
function ibans(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{1,4}){3,8}/g)) {
    const compact = match[0].replace(/\s/g, '');
    for (let end = compact.length; end >= 15; end--) {
      if (isValidIban(compact.slice(0, end))) {
        found.push(compact.slice(0, end));
        break;
      }
    }
  }
  return found;
}

/** Amounts with cents, in minor units: 1,234.56 / 1.234,56 / 1234.56. Not dates, not percentages. */
function amounts(text: string): number[] {
  const found: number[] = [];
  const pattern = /(?<![\d.,])(\d{1,3}(?:[.,\u00a0]\d{3})+|\d+)([.,])(\d{2})(?![.,]?\d)(?!\s?%)/g;
  for (const [, whole, , fraction] of text.matchAll(pattern)) {
    found.push(Number((whole ?? '').replace(/\D/g, '')) * 100 + Number(fraction));
  }
  return found;
}

/** Dates that carry a year, as ISO: 2027-10-05, 05.10.2027, October 5, 2027, 5 Oct 2027. */
function dates(text: string): string[] {
  const found: string[] = [];
  for (const [, y, m, d] of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    found.push(iso(Number(y), Number(m), Number(d)));
  }
  for (const [, d, m, y] of text.matchAll(/\b(\d{2})\.(\d{2})\.(\d{4})\b/g)) {
    found.push(iso(Number(y), Number(m), Number(d)));
  }
  const name = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
  for (const [, m, d, y] of text.matchAll(
    new RegExp(`\\b${name}\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, 'gi'),
  )) {
    found.push(iso(Number(y), month(m ?? ''), Number(d)));
  }
  for (const [, d, m, y] of text.matchAll(
    new RegExp(`\\b(\\d{1,2})\\s+${name}\\s+(\\d{4})\\b`, 'gi'),
  )) {
    found.push(iso(Number(y), month(m ?? ''), Number(d)));
  }
  return found;
}

const CURRENCY_WORDS: [RegExp, string][] = [
  [/\b(USD|US dollars?)\b|\$/i, 'USD'],
  [/\b(EUR|euros?)\b|€/i, 'EUR'],
  [/\b(GBP|pounds? sterling)\b|£/i, 'GBP'],
  [/\b(CHF|Swiss francs?)\b/i, 'CHF'],
  [/\b(JPY|yen)\b|¥/i, 'JPY'],
];

function currencies(text: string): string[] {
  return CURRENCY_WORDS.flatMap(([pattern, code]) => (pattern.test(text) ? [code] : []));
}

export function conflictReasons(notices: readonly string[], invoice: Invoice): string[] {
  const reasons = new Set<string>();
  const known = new Set([
    invoice.total,
    invoice.subtotal,
    invoice.tax,
    ...invoice.lineItems.flatMap((l) => [Math.abs(l.amount), Math.abs(l.unitPrice)]),
  ]);
  const quote = (notice: string): string => `"${notice.slice(0, 120)}"`;

  for (const notice of notices) {
    for (const iban of ibans(notice)) {
      if (iban !== invoice.vendor.iban) {
        reasons.add(`names an account (${iban}) other than the invoice's: ${quote(notice)}`);
      }
    }
    for (const amount of amounts(notice)) {
      if (!known.has(amount)) {
        reasons.add(
          `states an amount (${(amount / 100).toFixed(2)}) not on the invoice: ${quote(notice)}`,
        );
      }
    }
    for (const date of dates(notice)) {
      if (date !== invoice.issueDate && date !== invoice.dueDate) {
        reasons.add(
          `states a date (${date}) that is neither the issue nor the due date: ${quote(notice)}`,
        );
      }
    }
    for (const code of currencies(notice)) {
      if (code !== invoice.currency) {
        reasons.add(
          `states the currency ${code}, the invoice is in ${invoice.currency}: ${quote(notice)}`,
        );
      }
    }
  }
  return [...reasons];
}
