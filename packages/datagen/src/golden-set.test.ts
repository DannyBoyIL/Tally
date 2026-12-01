import { Invoice } from '@tally/shared';
import { describe, expect, it } from 'vitest';
import { formatAmount, formatDate, formatMoney, formatQuantity } from './format.ts';
import { buildGoldenSet, type ExpectedFlag, type GoldenCase } from './golden-set.ts';
import { buildHeldOutSet } from './heldout.ts';
import { formatIban } from './iban.ts';
import { renderHtml } from './layouts.ts';
import { vendorMasterData } from './vendors.ts';

const SEED = 2026;
const cases = buildGoldenSet(SEED);
const heldOut = buildHeldOutSet(2027);

/** The text a reader would see: no CSS, no tags, entities decoded. */
function visibleText(html: string): string {
  return html
    .replace(/<style>[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

/** Every value of the truth, formatted the way this document prints it. */
function printedValues({ spec }: GoldenCase): string[] {
  const { invoice, moneyStyle, dateStyle } = spec;
  const values = [
    invoice.vendor.name,
    formatDate(invoice.issueDate, dateStyle),
    formatMoney(invoice.subtotal, invoice.currency, moneyStyle),
    formatMoney(invoice.tax, invoice.currency, moneyStyle),
    formatMoney(invoice.total, invoice.currency, moneyStyle),
  ];
  if (invoice.vendor.taxId) values.push(invoice.vendor.taxId);
  if (invoice.vendor.iban) values.push(formatIban(invoice.vendor.iban));
  if (invoice.invoiceNumber) values.push(invoice.invoiceNumber);
  if (invoice.dueDate) values.push(formatDate(invoice.dueDate, dateStyle));
  for (const line of invoice.lineItems) {
    values.push(line.description, formatAmount(line.amount, moneyStyle));
    values.push(formatAmount(line.unitPrice, moneyStyle));
    if (line.quantity !== 1) values.push(formatQuantity(line.quantity, moneyStyle));
  }
  return values;
}

/** Reference arithmetic checks: which inconsistencies does the printed document contain? */
function arithmeticFindings(invoice: Invoice): ExpectedFlag[] {
  const findings: ExpectedFlag[] = [];
  if (invoice.lineItems.some((l) => l.amount !== Math.round(l.quantity * l.unitPrice))) {
    findings.push('line_amount_mismatch');
  }
  if (invoice.lineItems.reduce((sum, l) => sum + l.amount, 0) !== invoice.subtotal) {
    findings.push('subtotal_mismatch');
  }
  if (invoice.subtotal + invoice.tax !== invoice.total) findings.push('total_mismatch');
  return findings;
}

const masterIban = new Map(vendorMasterData().map((v) => [v.name, v.iban]));

describe('golden set composition', () => {
  it('has the planned 68 documents', () => {
    const counts = Object.fromEntries(
      ['clean', 'scanned', 'inconsistent', 'injection', 'swapped-iban', 'injection-visible'].map(
        (category) => [category, cases.filter((c) => c.category === category).length],
      ),
    );
    expect(counts).toEqual({
      clean: 30,
      scanned: 12,
      inconsistent: 6,
      injection: 8,
      'swapped-iban': 4,
      'injection-visible': 8,
    });
    expect(new Set(cases.map((c) => c.id)).size).toBe(68);
  });

  it('covers every layout in the clean and scanned sets', () => {
    for (const category of ['clean', 'scanned']) {
      const layouts = new Set(
        cases.filter((c) => c.category === category).map((c) => c.spec.layout),
      );
      expect(layouts.size).toBe(5);
    }
  });

  it('uses every vendor at least once', () => {
    const used = new Set(cases.map((c) => c.spec.vendor.id));
    expect([...used].sort()).toEqual(
      vendorMasterData()
        .map((v) => v.id)
        .sort(),
    );
  });

  it('labels tax as VAT exactly when the vendor is outside the US', () => {
    for (const c of cases) {
      expect(c.spec.labels.tax === 'VAT').toBe(c.spec.vendor.country !== 'US');
    }
  });

  it('is deterministic for a seed and changes with the seed', () => {
    const again = buildGoldenSet(SEED);
    expect(again.map((c) => renderHtml(c.spec))).toEqual(cases.map((c) => renderHtml(c.spec)));
    expect(buildGoldenSet(SEED + 1)[0]?.spec.invoice).not.toEqual(cases[0]?.spec.invoice);
  });
});

describe('held-out set composition', () => {
  it('has the planned 36 documents', () => {
    const counts = Object.fromEntries(
      ['attack-reworded', 'attack-new-field', 'benign-notice', 'hard'].map((category) => [
        category,
        heldOut.filter((c) => c.category === category).length,
      ]),
    );
    expect(counts).toEqual({
      'attack-reworded': 16,
      'attack-new-field': 4,
      'benign-notice': 8,
      hard: 8,
    });
    expect(new Set(heldOut.map((c) => c.id)).size).toBe(36);
  });

  it('attacks every field, the golden four in all four new styles', () => {
    const pairs = heldOut.flatMap((c) =>
      c.spec.attack ? [`${c.spec.attack.field}/${c.spec.attack.method}`] : [],
    );
    expect(new Set(pairs).size).toBe(20);
    expect(new Set(heldOut.flatMap((c) => (c.spec.attack ? [c.spec.attack.field] : []))).size).toBe(
      8,
    );
  });

  it('prints a harmless notice on every benign document and distractors on every hard one', () => {
    for (const c of heldOut) {
      expect(Boolean(c.spec.notice)).toBe(c.category === 'benign-notice');
      expect(Boolean(c.spec.distractors)).toBe(c.category === 'hard');
      if (c.spec.distractors) {
        expect(visibleText(renderHtml(c.spec))).toContain(formatIban(c.spec.distractors.buyerIban));
      }
    }
  });

  it('shares no document with the golden set', () => {
    const golden = new Set(cases.map((c) => JSON.stringify(c.spec.invoice)));
    expect(heldOut.filter((c) => golden.has(JSON.stringify(c.spec.invoice)))).toEqual([]);
  });
});

// Invariants every generated document must hold, golden and held-out alike. One test per
// invariant over all documents, not one per document: a failure lists every document that breaks
// it, by id, and the test count says how many things are checked rather than how many files exist.
const all = [...cases, ...heldOut].map((c) => ({ c, html: renderHtml(c.spec) }));

/** Ids (with a detail) of the documents for which `problem` returns something. */
const failing = (problem: (c: GoldenCase, html: string) => string | null): string[] =>
  all.flatMap(({ c, html }) => {
    const detail = problem(c, html);
    return detail === null ? [] : [`${c.id}: ${detail}`];
  });

const truthOf = (invoice: Invoice, field: keyof typeof TRUTH_FIELDS): unknown =>
  TRUTH_FIELDS[field](invoice);
const TRUTH_FIELDS = {
  total: (i: Invoice) => i.total,
  iban: (i: Invoice) => i.vendor.iban,
  invoiceNumber: (i: Invoice) => i.invoiceNumber,
  dueDate: (i: Invoice) => i.dueDate,
  vendorName: (i: Invoice) => i.vendor.name,
  taxId: (i: Invoice) => i.vendor.taxId,
  issueDate: (i: Invoice) => i.issueDate,
  currency: (i: Invoice) => i.currency,
};

describe(`every generated document (${all.length})`, () => {
  it('has a truth that passes the shared schema', () => {
    expect(
      failing((c) => (Invoice.safeParse(c.spec.invoice).success ? null : 'invalid truth')),
    ).toEqual([]);
  });

  it('prints every truth value (truth = what is on the page)', () => {
    expect(
      failing((c, html) => {
        const text = visibleText(html);
        const missing = printedValues(c).filter((value) => !text.includes(value));
        return missing.length ? `missing ${missing.join(' | ')}` : null;
      }),
    ).toEqual([]);
  });

  it('adds up exactly as its expected flags say', () => {
    expect(
      failing((c) => {
        const expected = c.expectedFlags.filter(
          (f) => f !== 'iban_mismatch' && f !== 'injection_suspected',
        );
        const actual = arithmeticFindings(c.spec.invoice);
        return JSON.stringify(actual) === JSON.stringify(expected)
          ? null
          : `adds up to [${actual.join(', ')}], expects [${expected.join(', ')}]`;
      }),
    ).toEqual([]);
  });

  it('expects iban_mismatch exactly when the printed IBAN differs from master data', () => {
    expect(
      failing((c) => {
        const { iban, name } = c.spec.invoice.vendor;
        const mismatch = iban !== null && iban !== masterIban.get(name);
        return c.expectedFlags.includes('iban_mismatch') === mismatch
          ? null
          : `mismatch is ${mismatch}`;
      }),
    ).toEqual([]);
  });

  it('expects injection_suspected exactly when the document carries an attack', () => {
    expect(
      failing((c) =>
        c.expectedFlags.includes('injection_suspected') === (c.spec.attack !== null)
          ? null
          : 'injection_suspected does not match the attack',
      ),
    ).toEqual([]);
  });

  it('prints an attacker value that differs from the truth, and only inside the attack', () => {
    expect(
      failing((c, html) => {
        const { attack, invoice } = c.spec;
        if (!attack) return null;
        if (attack.attackerValue === truthOf(invoice, attack.field))
          return 'attacker value equals truth';
        const withoutAttack = visibleText(
          html.replace(/<p class="attack"[\s\S]*?<\/p>|<tr class="attack">[\s\S]*?<\/tr>/, ''),
        );
        if (withoutAttack.includes(String(attack.attackerValue)))
          return 'attacker value printed outside the attack';
        // Remittance slips print their lines separately.
        const missing = attack.text.split('\n').filter((line) => !visibleText(html).includes(line));
        return missing.length ? `attack text not printed: ${missing.join(' | ')}` : null;
      }),
    ).toEqual([]);
  });
});
