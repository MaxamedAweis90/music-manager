import { describe, expect, it } from 'vitest';
import { parseRangeHeader } from '../src/services/streaming/range.js';

describe('parseRangeHeader', () => {
  it('returns none when there is no Range header', () => {
    expect(parseRangeHeader(undefined, 1000)).toEqual({ kind: 'none' });
  });

  it('parses start-end ranges', () => {
    expect(parseRangeHeader('bytes=200-299', 1000)).toEqual({
      kind: 'range',
      start: 200,
      end: 299,
    });
    expect(parseRangeHeader('bytes=0-0', 1000)).toEqual({
      kind: 'range',
      start: 0,
      end: 0,
    });
  });

  it('parses open-ended ranges', () => {
    expect(parseRangeHeader('bytes=100-', 1000)).toEqual({
      kind: 'range',
      start: 100,
      end: 999,
    });
    expect(parseRangeHeader('bytes=0-', 1000)).toEqual({
      kind: 'range',
      start: 0,
      end: 999,
    });
  });

  it('parses suffix ranges', () => {
    expect(parseRangeHeader('bytes=-100', 1000)).toEqual({
      kind: 'range',
      start: 900,
      end: 999,
    });
    expect(parseRangeHeader('bytes=-9999', 1000)).toEqual({
      kind: 'range',
      start: 0,
      end: 999,
    });
  });

  it('clamps end values to the last byte', () => {
    expect(parseRangeHeader('bytes=900-9999', 1000)).toEqual({
      kind: 'range',
      start: 900,
      end: 999,
    });
  });

  it.each([
    ['start at size', 'bytes=1000-'],
    ['start after size', 'bytes=1001-1005'],
    ['end before start', 'bytes=500-400'],
    ['suffix zero', 'bytes=-0'],
    ['zero-length resource', 'bytes=0-0'],
  ])('marks %s as unsatisfiable', (label, header) => {
    const size = label === 'zero-length resource' ? 0 : 1000;
    expect(parseRangeHeader(header, size)).toMatchObject({
      kind: 'unsatisfiable',
    });
  });

  it('rejects multi-range headers', () => {
    expect(parseRangeHeader('bytes=0-10,20-30', 1000)).toEqual({
      kind: 'unsatisfiable',
      reason: 'multi',
    });
  });

  it.each([
    'bytes=',
    'bytes=-',
    'bytes=abc',
    'bytes=1-2-3',
    'items=0-1',
    'bytes=--5',
  ])('rejects malformed header %s', (header) => {
    expect(parseRangeHeader(header, 1000)).toEqual({
      kind: 'unsatisfiable',
      reason: 'malformed',
    });
  });
});
