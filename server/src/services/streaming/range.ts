export type RangeParseResult =
  | { kind: 'none' }
  | { kind: 'range'; start: number; end: number }
  | {
      kind: 'unsatisfiable';
      reason: 'malformed' | 'multi' | 'out-of-bounds';
    };

/**
 * Parses a single HTTP byte Range header against a known resource size.
 * Supports `start-end`, open-ended `start-`, and suffix `-suffix` ranges.
 * End values are clamped to the last byte; multi-range requests are rejected.
 */
export function parseRangeHeader(
  header: string | undefined,
  size: number,
): RangeParseResult {
  if (header === undefined) return { kind: 'none' };

  const trimmed = header.trim();
  if (!trimmed) return { kind: 'unsatisfiable', reason: 'malformed' };

  const unitMatch = /^bytes\s*=\s*(.+)$/i.exec(trimmed);
  if (!unitMatch?.[1]) return { kind: 'unsatisfiable', reason: 'malformed' };

  const spec = unitMatch[1].trim();
  if (spec.includes(',')) return { kind: 'unsatisfiable', reason: 'multi' };

  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) return { kind: 'unsatisfiable', reason: 'malformed' };

  const startRaw = match[1] ?? '';
  const endRaw = match[2] ?? '';
  if (startRaw === '' && endRaw === '') {
    return { kind: 'unsatisfiable', reason: 'malformed' };
  }
  if (!Number.isFinite(size) || size <= 0) {
    return { kind: 'unsatisfiable', reason: 'out-of-bounds' };
  }

  if (startRaw === '') {
    const suffixLength = Number(endRaw);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return { kind: 'unsatisfiable', reason: 'out-of-bounds' };
    }
    const start = Math.max(0, size - suffixLength);
    return { kind: 'range', start, end: size - 1 };
  }

  const start = Number(startRaw);
  if (!Number.isFinite(start) || start < 0 || start >= size) {
    return { kind: 'unsatisfiable', reason: 'out-of-bounds' };
  }

  if (endRaw === '') {
    return { kind: 'range', start, end: size - 1 };
  }

  const requestedEnd = Number(endRaw);
  if (!Number.isFinite(requestedEnd) || requestedEnd < start) {
    return { kind: 'unsatisfiable', reason: 'out-of-bounds' };
  }

  return {
    kind: 'range',
    start,
    end: Math.min(requestedEnd, size - 1),
  };
}
