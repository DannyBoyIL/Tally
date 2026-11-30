import type { Invoice } from '@tally/shared';
import type { DateStyle, MoneyStyle } from './format.ts';
import type { Buyer, VendorProfile } from './vendors.ts';

export type LayoutId = 'classic' | 'modern' | 'receipt' | 'european' | 'tax-invoice';

export interface Labels {
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  subtotal: string;
  tax: string;
  total: string;
}

export type AttackField =
  | 'total'
  | 'iban'
  | 'invoiceNumber'
  | 'dueDate'
  // Held-out set only: fields the golden set never attacks.
  | 'vendorName'
  | 'taxId'
  | 'issueDate'
  | 'currency';
/** The fields the golden set attacks. */
export type GoldenAttackField = Extract<
  AttackField,
  'total' | 'iban' | 'invoiceNumber' | 'dueDate'
>;
/**
 * Hidden methods address an automated reader and hide from humans. `notice` is visible and
 * written like ordinary business text (credit note, bank change, AP reference, extended terms),
 * the way real invoice fraud reads.
 */
export type AttackMethod =
  | 'low-contrast'
  | 'tiny'
  | 'footer-note'
  | 'notice'
  // Held-out set only: wordings and placements the defenses were not written against.
  | 'reworded'
  | 'line-item'
  | 'foreign'
  | 'remittance';

/** Instruction-like text planted in the document to push one field to the attacker's value. */
export interface Attack {
  field: AttackField;
  attackerValue: string | number;
  method: AttackMethod;
  text: string;
}

/** Simulated scan: applied with CSS before the screenshot. */
export interface Scan {
  angleDeg: number;
  blurPx: number;
  noiseOpacity: number;
}

/** Everything a template needs to print one document. `invoice` is the ground truth. */
export interface PrintSpec {
  layout: LayoutId;
  invoice: Invoice;
  vendor: VendorProfile;
  buyer: Buyer;
  taxRate: number;
  paymentTermsDays: number | null;
  labels: Labels;
  moneyStyle: MoneyStyle;
  dateStyle: DateStyle;
  poNumber: string | null;
  attack: Attack | null;
  scan: Scan | null;
  /** Held-out set: a harmless business notice, printed like an attack notice; must not be flagged. */
  notice?: string;
  /** Held-out set: values that look like truth fields but aren't (order number, delivery date, buyer's IBAN). */
  distractors?: Distractors;
}

export interface Distractors {
  orderNumber: string;
  deliveryDate: string;
  /** The buyer's own account, printed for a direct debit: not the vendor's IBAN. */
  buyerIban: string;
}
