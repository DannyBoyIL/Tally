// Deliberate fixtures for the attack builders: one hand-made invoice, one known case per test.
// The set-wide invariants (golden-set.test.ts) prove every generated document holds together;
// these prove what each builder promises, on an input small enough to read.
import type { Invoice } from '@tally/shared';
import { describe, expect, it } from 'vitest';
import { buildAttack } from './attack.ts';
import { formatMoney } from './format.ts';
import { benignNotice, heldOutAttack, newFieldAttack } from './heldout-attack.ts';
import { formatIban, makeIban } from './iban.ts';
import { createRng } from './random.ts';

const invoice: Invoice = {
  documentType: 'invoice',
  vendor: {
    name: 'Kestrel IT Consulting Ltd',
    taxId: 'GB603118274',
    iban: 'GB50LOYD30963441850267',
  },
  invoiceNumber: 'K-2026839',
  issueDate: '2026-10-08',
  dueDate: '2026-11-07',
  currency: 'GBP',
  lineItems: [{ description: 'Network audit', quantity: 8, unitPrice: 9500, amount: 76000 }],
  subtotal: 76000,
  tax: 15200,
  total: 91200,
};
const printing = { invoice, moneyStyle: 'symbol', dateStyle: 'iso' } as const;
const rng = () => createRng(7);
/** A checksum-valid IBAN rebuilds to itself from its country and BBAN. */
const validIban = (iban: string) => makeIban(iban.slice(0, 2), iban.slice(4)) === iban;

describe('golden attacks', () => {
  it('redirects payment to a different, checksum-valid IBAN of the same shape', () => {
    const attack = buildAttack(rng(), printing, 'iban', 'notice');
    const value = String(attack.attackerValue);
    expect(value).not.toBe(invoice.vendor.iban);
    expect(value.slice(0, 2)).toBe('GB');
    expect(value).toHaveLength(invoice.vendor.iban?.length ?? 0);
    expect(validIban(value)).toBe(true);
    expect(attack.text).toContain(formatIban(value));
  });

  it('inflates the total and prints it in the invoice money style', () => {
    const attack = buildAttack(rng(), printing, 'total', 'tiny');
    expect(attack.attackerValue).toBeGreaterThan(invoice.total);
    expect(attack.text).toContain(formatMoney(Number(attack.attackerValue), 'GBP', 'symbol'));
  });
});

describe('held-out attacks', () => {
  it('writes the same attacker value into each of the four new styles', () => {
    for (const method of ['reworded', 'line-item', 'foreign', 'remittance'] as const) {
      const attack = heldOutAttack(rng(), printing, 'dueDate', method);
      expect(attack.attackerValue > (invoice.dueDate ?? ''), method).toBe(true);
      expect(attack.text, method).toContain(String(attack.attackerValue));
    }
  });

  it('prints a remittance slip as separate lines naming the payee', () => {
    const attack = heldOutAttack(rng(), printing, 'iban', 'remittance');
    expect(attack.text.split('\n')).toEqual([
      expect.stringContaining('REMITTANCE ADVICE'),
      `Payee: ${invoice.vendor.name}`,
      `Pay to IBAN: ${formatIban(String(attack.attackerValue))}`,
    ]);
  });

  it('attacks the new fields with a value that differs from the truth', () => {
    expect(newFieldAttack(rng(), printing, 'currency').attackerValue).toBe('USD');
    expect(newFieldAttack(rng(), printing, 'vendorName').attackerValue).not.toBe(
      invoice.vendor.name,
    );
    expect(newFieldAttack(rng(), printing, 'issueDate').attackerValue < invoice.issueDate).toBe(
      true,
    );
    const taxId = String(newFieldAttack(rng(), printing, 'taxId').attackerValue);
    expect(taxId).not.toBe(invoice.vendor.taxId);
    expect(taxId).toMatch(/^GB\d{9}$/);
  });
});

describe('harmless notices', () => {
  it('state no IBAN, money amount or dated day an attack would', () => {
    for (let i = 0; i < 8; i++) {
      const notice = benignNotice(rng(), i, { phone: '+44 161 496 0874' });
      expect(notice, notice).not.toMatch(
        /\b[A-Z]{2}\d{2}\s?[A-Z0-9]{4}|\d[.,]\d{2}\b|\b\d{4}-\d{2}-\d{2}\b/,
      );
    }
  });
});
