import mongoose, { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  buildTrackCursorFilter,
  decodeTrackCursor,
  encodeTrackCursor,
  isValidTrackCursor,
} from '../src/services/library/cursor.js';

describe('track cursor helpers', () => {
  it('round-trips a cursor preserving the timestamp and id', () => {
    const cursor = {
      createdAt: new Date('2026-02-03T04:05:06.789Z'),
      id: new Types.ObjectId('64b7f0c2a1b2c3d4e5f60718'),
    };
    const encoded = encodeTrackCursor(cursor);

    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(isValidTrackCursor(encoded)).toBe(true);
    const decoded = decodeTrackCursor(encoded);
    expect(decoded?.createdAt.toISOString()).toBe(cursor.createdAt.toISOString());
    expect(decoded?.id.toString()).toBe(cursor.id.toString());
  });

  it('rejects malformed cursors', () => {
    const validPayload = {
      v: 1,
      createdAt: '2026-02-03T04:05:06.789Z',
      id: '64b7f0c2a1b2c3d4e5f60718',
    };
    const encode = (value: unknown): string =>
      Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

    const invalid = [
      '',
      'not-a-cursor',
      encode(validPayload).repeat(20),
      encode({ ...validPayload, v: 2 }),
      encode({ ...validPayload, createdAt: 'not-a-date' }),
      encode({ ...validPayload, id: 'not-an-object-id' }),
      encode({ ...validPayload, id: '123456789012' }),
      encode({ v: 1, createdAt: validPayload.createdAt }),
      encode(null),
      encode([validPayload]),
    ];

    for (const cursor of invalid) {
      expect(isValidTrackCursor(cursor)).toBe(false);
      expect(decodeTrackCursor(cursor)).toBeNull();
    }
  });

  it('accepts an id with uppercase hex digits', () => {
    const encoded = Buffer.from(
      JSON.stringify({
        v: 1,
        createdAt: '2026-02-03T04:05:06.789Z',
        id: '64B7F0C2A1B2C3D4E5F60718',
      }),
      'utf8',
    ).toString('base64url');
    const decoded = decodeTrackCursor(encoded);
    expect(decoded?.id).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(decoded?.id.toString()).toBe('64b7f0c2a1b2c3d4e5f60718');
  });

  it('round-trips v2 string sort cursors and matches their sort', () => {
    const encoded = encodeTrackCursor({
      createdAt: new Date(0),
      id: new Types.ObjectId('64b7f0c2a1b2c3d4e5f60718'),
      sort: 'title:asc',
      key: 'Midnight Signal',
    });
    const decoded = decodeTrackCursor(encoded);
    expect(decoded).toMatchObject({
      sort: 'title:asc',
      key: 'Midnight Signal',
    });
    expect(decoded?.id.toString()).toBe('64b7f0c2a1b2c3d4e5f60718');
  });

  it('builds string sort keyset filters with an id tiebreak', () => {
    const cursor = {
      createdAt: new Date(0),
      id: new Types.ObjectId('64b7f0c2a1b2c3d4e5f60718'),
      sort: 'title:asc' as const,
      key: 'Midnight Signal',
    };
    expect(buildTrackCursorFilter(cursor, 'title:asc')).toEqual({
      $or: [
        { title: { $gt: 'Midnight Signal' } },
        { title: 'Midnight Signal', _id: { $gt: cursor.id } },
      ],
    });
    expect(buildTrackCursorFilter(cursor, 'title:desc')).toEqual({
      $or: [
        { title: { $lt: 'Midnight Signal' } },
        { title: 'Midnight Signal', _id: { $lt: cursor.id } },
      ],
    });
  });

  it('builds descending and ascending keyset filters with an id tiebreak', () => {
    const cursor = {
      createdAt: new Date('2026-02-03T04:05:06.789Z'),
      id: new Types.ObjectId('64b7f0c2a1b2c3d4e5f60718'),
    };

    expect(buildTrackCursorFilter(cursor, 'createdAt:desc')).toEqual({
      $or: [
        { createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
      ],
    });
    expect(buildTrackCursorFilter(cursor, 'createdAt:asc')).toEqual({
      $or: [
        { createdAt: { $gt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $gt: cursor.id } },
      ],
    });
  });
});
