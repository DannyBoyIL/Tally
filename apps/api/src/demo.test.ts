import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Extractor } from '@tally/extractor';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDemoPolicy, DemoError, parseAccessCodes } from './demo.ts';
import { createReplayExtractor, type ReplayExtractor } from './replay.ts';

const repo = resolve(import.meta.dirname, '../../..');
const goldenDir = join(repo, 'data/golden');
const live = { model: 'live-model' } as Extractor;
const unknownImage = Buffer.from('not a golden image');

let replay: ReplayExtractor;
let goldenImage: Buffer;

beforeAll(async () => {
  replay = await createReplayExtractor({
    goldenDir,
    outputsDir: join(repo, 'eval/baselines/claude-haiku-5-5/v2/outputs'),
  });
  goldenImage = await readFile(join(goldenDir, 'doc-001/page.jpg'));
});

const policy = (overrides: Partial<Parameters<typeof createDemoPolicy>[0]> = {}) =>
  createDemoPolicy({
    replay,
    live,
    accessCodes: [
      { name: 'dana', code: 'dana-code' },
      { name: 'acme', code: 'acme-code' },
    ],
    livePerCodeDailyCap: 2,
    liveDailyCap: 3,
    goldenDir,
    ...overrides,
  });

const refusal = (fn: () => unknown): DemoError | null => {
  try {
    fn();
    return null;
  } catch (error) {
    return error as DemoError;
  }
};

describe('demo policy', () => {
  it('replays golden-set images for anyone, without a code', () => {
    expect(policy().extractorFor(goldenImage, undefined)).toEqual({ extractor: replay, by: null });
  });

  it('refuses live extraction without a code it knows', () => {
    expect(refusal(() => policy().extractorFor(unknownImage, undefined))?.status).toBe(403);
    expect(refusal(() => policy().extractorFor(unknownImage, 'guess'))?.status).toBe(403);
  });

  it('uses live Claude with a personal code and says whose it was', () => {
    expect(policy().extractorFor(unknownImage, 'acme-code')).toEqual({
      extractor: live,
      by: 'acme',
    });
  });

  it('caps each code per day, and all codes together', () => {
    let day = '2026-11-09';
    const p = policy({ today: () => day });
    const use = (code: string) => refusal(() => p.extractorFor(unknownImage, code))?.status;
    expect([use('dana-code'), use('dana-code'), use('dana-code')]).toEqual([
      undefined,
      undefined,
      429,
    ]);
    // Acme's own cap is untouched, but the total cap (3) is reached after one more.
    expect([use('acme-code'), use('acme-code')]).toEqual([undefined, 429]);
    // Samples still work when the caps are used up.
    expect(p.extractorFor(goldenImage, undefined).extractor).toBe(replay);
    day = '2026-11-10';
    expect(use('dana-code')).toBeUndefined();
  });

  it('turns live off entirely without a key', () => {
    const p = policy({ live: null });
    expect(p.liveEnabled).toBe(false);
    expect(refusal(() => p.extractorFor(unknownImage, 'dana-code'))?.status).toBe(403);
  });

  it('with a key but no codes handed out yet, offers live but refuses every code', () => {
    const p = policy({ accessCodes: [] });
    expect(p.liveEnabled).toBe(true);
    expect(refusal(() => p.extractorFor(unknownImage, 'dana-code'))?.status).toBe(403);
  });

  it('serves only the listed samples', async () => {
    expect((await policy().sample('doc-001')).equals(goldenImage)).toBe(true);
    await expect(policy().sample('doc-002')).rejects.toMatchObject({ status: 404 });
    await expect(policy().sample('../.env')).rejects.toMatchObject({ status: 404 });
  });
});

describe('parseAccessCodes', () => {
  it('reads name:code pairs and nothing from an empty value', () => {
    expect(parseAccessCodes(' dana:Xk29fq , acme-recruiter:p0Lw7e ')).toEqual([
      { name: 'dana', code: 'Xk29fq' },
      { name: 'acme-recruiter', code: 'p0Lw7e' },
    ]);
    expect(parseAccessCodes('')).toEqual([]);
    expect(parseAccessCodes(undefined)).toEqual([]);
  });

  it('refuses entries without a name or with a short code', () => {
    expect(() => parseAccessCodes('Xk29fq')).toThrow(/name:code/);
    expect(() => parseAccessCodes(':Xk29fq')).toThrow(/name:code/);
    expect(() => parseAccessCodes('dana:abc')).toThrow(/name:code/);
  });
});
