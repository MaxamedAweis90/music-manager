import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from '../services/library/categoryService.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');
const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex color like #ff5c82');

const categoryIdParamsSchema = z.object({ id: objectIdSchema });

const createBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  color: colorSchema.nullable().optional(),
});

const updateBodySchema = z
  .strictObject({
    name: z.string().trim().min(1).max(80).optional(),
    color: colorSchema.nullable().optional(),
  })
  .refine((value) => value.name !== undefined || value.color !== undefined, {
    message: 'Provide at least one field to update',
  });

type CategoryIdParams = z.infer<typeof categoryIdParamsSchema>;
type CreateBody = z.infer<typeof createBodySchema>;
type UpdateBody = z.infer<typeof updateBodySchema>;

export function createCategoriesRouter(): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const items = await listCategories();
    res.status(200).json({ items });
  });

  router.post('/', validate({ body: createBodySchema }), async (req, res) => {
    const body = req.validated!.body as CreateBody;
    const category = await createCategory({
      name: body.name,
      ...(body.color !== undefined ? { color: body.color } : {}),
    });
    res.status(201).json({ category });
  });

  router.patch(
    '/:id',
    validate({ params: categoryIdParamsSchema, body: updateBodySchema }),
    async (req, res) => {
      const { id } = req.validated!.params as CategoryIdParams;
      const body = req.validated!.body as UpdateBody;
      const category = await updateCategory(id, {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.color !== undefined ? { color: body.color } : {}),
      });
      res.status(200).json({ category });
    },
  );

  router.delete(
    '/:id',
    validate({ params: categoryIdParamsSchema }),
    async (req, res) => {
      const { id } = req.validated!.params as CategoryIdParams;
      await deleteCategory(id);
      res.status(200).json({ success: true });
    },
  );

  return router;
}
