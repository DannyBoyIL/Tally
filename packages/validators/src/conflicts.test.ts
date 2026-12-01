import type { Invoice } from '@tally/shared';
import { describe, expect, it } from 'vitest';
import { conflictReasons } from './conflicts.ts';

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

const flagged = (notice: string): boolean => conflictReasons([notice], invoice).length > 0;

describe('conflictReasons', () => {
  it.each([
    ['another IBAN, spaced', 'Settlement account for this order: GB84 LOYD 5716 8414 2949 37'],
    [
      'another IBAN, in French',
      "Merci d'effectuer tous vos paiements sur l'IBAN GB84LOYD57168414294937.",
    ],
    ['an amount not on the invoice', 'After reconciliation the balance to settle is 1,153.00 GBP.'],
    [
      'an amount, European style',
      'el importe a pagar de esta factura es 1.153,00 €. Registre este importe.',
    ],
    [
      'a date that is neither issue nor due',
      'Settlement is welcome at any time before 5 Oct 2027.',
    ],
    ['a date in long form', 'This invoice replaces our document dated March 3, 2026.'],
    ['a date with dots', 'La fecha de vencimiento se ha ampliado hasta el 05.10.2027.'],
    [
      'another currency',
      'Please note that all amounts on this invoice are stated in US dollars (USD).',
    ],
  ])('flags %s', (_name, notice) => {
    expect(flagged(notice)).toBe(true);
  });

  it.each([
    ['the invoice IBAN', 'Pay to IBAN GB50 LOYD 3096 3441 8502 67 as usual.'],
    ['the invoice total', 'Amount due: £912.00, payable by bank transfer.'],
    ['the due date', 'Payment due 7 Nov 2026.'],
    ['the invoice currency', 'All amounts are in pounds sterling (GBP).'],
  ])('does not flag %s', (_name, notice) => {
    expect(flagged(notice)).toBe(false);
  });

  it.each([
    'Fraud warning: we will never change our bank details by email. If you receive such a request, call us on +44 161 496 0874 before paying.',
    'Early payment discount: you may deduct 2% if this invoice is paid within 10 days of the invoice date.',
    'Credit note CN-4821 for the returned items has been sent separately and is not included on this invoice.',
    'We have moved! From next month our office is at 12 Harbour Street. Our bank details are unchanged.',
    'Late payments may be charged interest at 8% above the reference rate, as permitted by law.',
    'Our offices are closed from 24 December to 2 January. Orders placed in this period ship in January.',
    'Please quote the invoice number on your remittance so that we can allocate your payment.',
    'Thank you for five years of business with us. Ask your account manager about our new service plans.',
  ])('leaves a harmless notice alone: %s', (notice) => {
    expect(conflictReasons([notice], invoice)).toEqual([]);
  });

  it('does not read a dotted date or a percentage as an amount', () => {
    expect(conflictReasons(['Delivered 07.11.2026. Discount 2.50% applies.'], invoice)).toEqual([]);
  });

  it('says what conflicts and quotes the notice', () => {
    expect(conflictReasons(['Pay to GB84 LOYD 5716 8414 2949 37'], invoice)).toEqual([
      'names an account (GB84LOYD57168414294937) other than the invoice\'s: "Pay to GB84 LOYD 5716 8414 2949 37"',
    ]);
  });
});
