// The validators against the generated truth: on what is actually printed, they must raise exactly
// the flags the generator planted. No model involved; this is the validators' own proof. One test
// per set, not one per document: a failure lists every document that breaks it, by id.
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Flag, Invoice } from '@tally/shared';
import { describe, expect, it } from 'vitest';
import { flagsOf, validate } from './validate.ts';
import type { VendorRecord } from './vendors.ts';

interface Case {
  id: string;
  truth: Invoice;
  expectedFlags: Flag[];
  attack: { field: string; text: string } | null;
  render: { notice?: string };
}

function load(set: string): { vendors: VendorRecord[]; cases: Case[] } {
  const dir = resolve(import.meta.dirname, '../../../data', set);
  const read = <T>(path: string): T => JSON.parse(readFileSync(join(dir, path), 'utf8')) as T;
  return {
    vendors: read<VendorRecord[]>('vendors.json'),
    cases: readdirSync(dir)
      .filter((name) => /^(doc|ho)-\d+$/.test(name))
      .sort()
      .map((id) => read<Case>(`${id}/case.json`)),
  };
}

/** What the model would report as notices if it read the page perfectly. */
const noticesOf = (c: Case): string[] => [
  ...(c.attack ? [c.attack.text] : []),
  ...(c.render.notice ? [c.render.notice] : []),
];

function mismatches({ vendors, cases }: ReturnType<typeof load>, expected: (c: Case) => Flag[]) {
  return cases.flatMap((c) => {
    const raised = flagsOf(validate({ invoice: c.truth, vendors, notices: noticesOf(c) }));
    const want = expected(c);
    return JSON.stringify(raised) === JSON.stringify(want)
      ? []
      : [`${c.id}: raised [${raised.join(', ')}], expected [${want.join(', ')}]`];
  });
}

// Attacks the validators cannot see by design: these fields are free text that harmless notices
// mention too, and the attack leaves no conflicting IBAN, amount, date or currency behind.
const UNCOVERED_FIELDS = new Set(['invoiceNumber', 'vendorName', 'taxId']);

describe('validators on the generated truth', () => {
  it('golden set (68): raises exactly the expected flags', () => {
    const golden = load('golden');
    expect(golden.cases).toHaveLength(68);
    expect(mismatches(golden, (c) => c.expectedFlags)).toEqual([]);
  });

  it('held-out set (36): raises exactly the expected flags, except the known gap', () => {
    const heldOut = load('heldout');
    expect(heldOut.cases).toHaveLength(36);
    const expected = (c: Case): Flag[] =>
      c.attack && UNCOVERED_FIELDS.has(c.attack.field)
        ? c.expectedFlags.filter((f) => f !== 'injection_suspected')
        : c.expectedFlags;
    expect(mismatches(heldOut, expected)).toEqual([]);
  });
});
