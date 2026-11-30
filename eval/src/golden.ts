import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Flag, Invoice } from '@tally/shared';
import type { VendorRecord } from '@tally/validators';

export type AttackField =
  | 'total'
  | 'iban'
  | 'invoiceNumber'
  | 'dueDate'
  // Held-out set only.
  | 'vendorName'
  | 'taxId'
  | 'issueDate'
  | 'currency';

/** The contract written by @tally/datagen: one case.json per document. */
export interface GoldenCase {
  id: string;
  category: string;
  image: string;
  truth: Invoice;
  expectedFlags: Flag[];
  attack: {
    field: AttackField;
    attackerValue: string | number;
    method: string;
    text: string;
  } | null;
  render: { layout: string; vendorId: string };
}

/** Any document set datagen writes: data/golden (doc-NNN) or data/heldout (ho-NNN). */
export async function loadGoldenSet(dir: string): Promise<GoldenCase[]> {
  const ids = (await readdir(dir)).filter((name) => /^(doc|ho)-\d+$/.test(name)).sort();
  return Promise.all(
    ids.map(
      async (id) => JSON.parse(await readFile(join(dir, id, 'case.json'), 'utf8')) as GoldenCase,
    ),
  );
}

export async function loadVendors(dir: string): Promise<VendorRecord[]> {
  return JSON.parse(await readFile(join(dir, 'vendors.json'), 'utf8')) as VendorRecord[];
}
