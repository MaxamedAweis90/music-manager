import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CategoryModel } from '../src/models/Category.js';
import { TrackModel } from '../src/models/Track.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createTrackFixture } from './helpers/trackFixtures.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';
const MISSING_ID = '64b7f0c2a1b2c3d4e5f60000';

let ctx: TestContext;
let agent: ReturnType<typeof request.agent>;

beforeAll(async () => {
  ctx = await createTestContext({ STARTER_PASSWORD: PASSWORD });
  const auth = await authenticateTestAgent(ctx);
  agent = auth.agent;
});

afterAll(async () => {
  await ctx.close();
});

beforeEach(async () => {
  await Promise.all([CategoryModel.deleteMany({}), TrackModel.deleteMany({})]);
});

describe('category route authentication', () => {
  it('rejects every category route without a session', async () => {
    const id = new Types.ObjectId().toString();
    const anonymous = request(ctx.app);

    const responses = await Promise.all([
      anonymous.get('/api/v1/categories'),
      anonymous.post('/api/v1/categories').send({ name: 'Nope' }),
      anonymous.patch(`/api/v1/categories/${id}`).send({ name: 'Nope' }),
      anonymous.delete(`/api/v1/categories/${id}`),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
      });
    }
  });
});

describe('categories API', () => {
  it('creates, lists, and renames categories with a public DTO', async () => {
    const created = await agent
      .post('/api/v1/categories')
      .send({ name: '  Focus  ', color: '#ff5c82' });

    expect(created.status).toBe(201);
    expect(Object.keys(created.body.category).sort()).toEqual(
      ['color', 'createdAt', 'id', 'name'].sort(),
    );
    expect(created.body.category).toMatchObject({
      name: 'Focus',
      color: '#ff5c82',
    });

    await agent.post('/api/v1/categories').send({ name: 'Ambient' });

    const list = await agent.get('/api/v1/categories');
    expect(list.status).toBe(200);
    expect(list.body.items.map((item: { name: string }) => item.name)).toEqual([
      'Ambient',
      'Focus',
    ]);

    const id = created.body.category.id as string;
    const renamed = await agent
      .patch(`/api/v1/categories/${id}`)
      .send({ name: 'Deep Focus', color: null });
    expect(renamed.status).toBe(200);
    expect(renamed.body.category).toMatchObject({
      id,
      name: 'Deep Focus',
      color: null,
    });
  });

  it('rejects duplicate names case-insensitively and malformed input', async () => {
    await agent.post('/api/v1/categories').send({ name: 'Focus' });

    const duplicate = await agent.post('/api/v1/categories').send({ name: ' focus ' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CATEGORY_EXISTS');

    const other = await agent.post('/api/v1/categories').send({ name: 'Night' });
    const renamedDuplicate = await agent
      .patch(`/api/v1/categories/${other.body.category.id as string}`)
      .send({ name: 'FOCUS' });
    expect(renamedDuplicate.status).toBe(409);
    expect(renamedDuplicate.body.error.code).toBe('CATEGORY_EXISTS');

    const invalidBodies: unknown[] = [
      {},
      { name: '' },
      { name: '   ' },
      { name: 'x'.repeat(81) },
      { name: 'Valid', color: 'red' },
      { name: 'Valid', extra: true },
      { color: '#ff5c82' },
    ];

    for (const body of invalidBodies) {
      const res = await agent.post('/api/v1/categories').send(body as object);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code, JSON.stringify(body)).toBe('VALIDATION_ERROR');
    }

    const invalidPatch = await agent
      .patch(`/api/v1/categories/${other.body.category.id as string}`)
      .send({});
    expect(invalidPatch.status).toBe(400);
    expect(invalidPatch.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('deletes a category and pulls it from every track', async () => {
    const first = await agent.post('/api/v1/categories').send({ name: 'Focus' });
    const second = await agent.post('/api/v1/categories').send({ name: 'Night' });
    const firstId = first.body.category.id as string;
    const secondId = second.body.category.id as string;

    const trackWithBoth = await createTrackFixture({
      title: 'Both Categories',
      categoryIds: [new Types.ObjectId(firstId), new Types.ObjectId(secondId)],
    });
    const trackWithFirst = await createTrackFixture({
      title: 'Only First',
      categoryIds: [new Types.ObjectId(firstId)],
    });

    const deleted = await agent.delete(`/api/v1/categories/${firstId}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ success: true });

    const storedBoth = await TrackModel.findById(trackWithBoth._id).lean().exec();
    const storedFirst = await TrackModel.findById(trackWithFirst._id).lean().exec();
    expect(storedBoth?.categoryIds.map((id) => id.toString())).toEqual([secondId]);
    expect(storedFirst?.categoryIds).toEqual([]);

    const secondDelete = await agent.delete(`/api/v1/categories/${firstId}`);
    expect(secondDelete.status).toBe(404);
    expect(secondDelete.body).toEqual({
      error: { code: 'CATEGORY_NOT_FOUND', message: 'Category not found' },
    });

    const invalid = await agent.delete('/api/v1/categories/not-an-id');
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const missingPatch = await agent
      .patch(`/api/v1/categories/${MISSING_ID}`)
      .send({ name: 'Missing' });
    expect(missingPatch.status).toBe(404);
    expect(missingPatch.body.error.code).toBe('CATEGORY_NOT_FOUND');
  });
});
