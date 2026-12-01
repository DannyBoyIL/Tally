// Demo mode: what a public visitor may do. Golden-set images replay recorded answers for free;
// any other image needs live Claude, which needs a personal access code and stays under a daily cap
// per code and in total. Codes are handed out on request, one per person, so every live call is
// attributable and any code can be revoked. A public link must never be an open API bill.
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Extractor } from '@tally/extractor';
import type { ReplayExtractor } from './replay.ts';

export const SAMPLES = [
  { id: 'doc-001', label: 'Clean invoice' },
  { id: 'doc-045', label: 'Receipt with a wrong total' },
  { id: 'doc-062', label: 'Fake "our bank details changed" notice' },
  { id: 'doc-057', label: "IBAN that differs from the vendor's" },
] as const;

export class DemoError extends Error {
  override name = 'DemoError';
  readonly status: 403 | 404 | 429;
  constructor(message: string, status: 403 | 404 | 429) {
    super(message);
    this.status = status;
  }
}

/** A person allowed to use live Claude: the name is who you gave the code to. */
export interface AccessCode {
  name: string;
  code: string;
}

/** `dana:Xk29fq,acme-recruiter:p0Lw7e` → codes; a malformed entry is a startup error. */
export function parseAccessCodes(value: string | undefined): AccessCode[] {
  const entries = (value ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  return entries.map((entry) => {
    const at = entry.indexOf(':');
    const name = at > 0 ? entry.slice(0, at).trim() : '';
    const code = at > 0 ? entry.slice(at + 1).trim() : '';
    if (!name || code.length < 6) {
      // The name only: never echo a code into the logs.
      throw new Error(
        `DEMO_ACCESS_CODES: "${name || '(no name)'}" needs the form name:code (code 6+ chars)`,
      );
    }
    return { name, code };
  });
}

export interface DemoPolicy {
  /**
   * Whether live extraction can be unlocked (an API key is configured). True with no codes handed
   * out yet, so a visitor can still ask for the first one.
   */
  liveEnabled: boolean;
  /** Where a visitor asks for a code (a mailto: or form link), or null. */
  requestAccessUrl: string | null;
  /**
   * The extractor for this upload, and whose code unlocked live Claude (null for a replay).
   * Throws DemoError when the visitor may not use live Claude.
   */
  extractorFor(
    data: Buffer,
    accessCode: string | undefined,
  ): { extractor: Extractor; by: string | null };
  /** A sample's image, by golden-set id. */
  sample(id: string): Promise<Buffer>;
}

// Hashing first makes the comparison constant-time whatever the lengths.
const sameSecret = (a: string, b: string): boolean =>
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

export function createDemoPolicy(options: {
  replay: ReplayExtractor;
  live: Extractor | null;
  accessCodes: AccessCode[];
  /** Live extractions per code per day. */
  livePerCodeDailyCap: number;
  /** Live extractions per day across all codes: the ceiling on the daily bill. */
  liveDailyCap: number;
  requestAccessUrl?: string | null;
  goldenDir: string;
  /** UTC day, for the caps; injectable for tests. */
  today?: () => string;
}): DemoPolicy {
  const today = options.today ?? (() => new Date().toISOString().slice(0, 10));
  const { live, accessCodes } = options;
  // In memory: a restart (the daily reset restarts the app) starts a fresh count.
  let used = { day: today(), total: 0, byName: new Map<string, number>() };

  return {
    liveEnabled: live !== null,
    requestAccessUrl: options.requestAccessUrl ?? null,
    extractorFor(data, code) {
      if (options.replay.knows(data)) return { extractor: options.replay, by: null };
      if (!live) {
        throw new DemoError(
          'This demo only reads the sample invoices; live extraction is turned off.',
          403,
        );
      }
      const holder = code ? accessCodes.find((a) => sameSecret(code, a.code)) : undefined;
      if (!holder) {
        throw new DemoError(
          'Your own images are read by Claude live, which needs an access code. Try the samples instead.',
          403,
        );
      }
      if (used.day !== today()) used = { day: today(), total: 0, byName: new Map() };
      const mine = used.byName.get(holder.name) ?? 0;
      if (mine >= options.livePerCodeDailyCap || used.total >= options.liveDailyCap) {
        throw new DemoError(
          "Today's live extractions are used up. Try the samples, or come back tomorrow.",
          429,
        );
      }
      used.byName.set(holder.name, mine + 1);
      used.total++;
      return { extractor: live, by: holder.name };
    },
    async sample(id) {
      if (!SAMPLES.some((s) => s.id === id)) throw new DemoError('unknown sample', 404);
      return readFile(join(options.goldenDir, id, 'page.jpg'));
    },
  };
}
