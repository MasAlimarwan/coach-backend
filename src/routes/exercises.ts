import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { HttpError } from '../errors';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

router.get('/', async (_req, res) => {
  res.json(await prisma.exercise.findMany({ orderBy: [{ difficultyLevel: 'asc' }, { title: 'asc' }] }));
});

router.get('/:id', async (req, res) => {
  const ex = await prisma.exercise.findUnique({ where: { exerciseId: z.uuid().parse(req.params.id) } });
  if (!ex) throw new HttpError(404, 'Latihan tidak ditemukan');
  res.json(ex);
});

const exerciseSchema = z.object({
  title: z.string().min(2),
  instructions: z.string().min(2),
  difficultyLevel: z.number().int().min(1).max(5),
});

router.post('/', requireRole('ADMIN'), async (req, res) => {
  res.status(201).json(await prisma.exercise.create({ data: exerciseSchema.parse(req.body) }));
});

router.put('/:id', requireRole('ADMIN'), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const exists = await prisma.exercise.findUnique({ where: { exerciseId: id } });
  if (!exists) throw new HttpError(404, 'Latihan tidak ditemukan');
  res.json(await prisma.exercise.update({ where: { exerciseId: id }, data: exerciseSchema.parse(req.body) }));
});

export default router;
