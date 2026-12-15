import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { notFound } from '../lib/errors';
import { body } from '../middleware/validate';
import { requireAuth } from '../middleware/auth';

const r = Router();
r.use(requireAuth);
const schema = z.object({ name: z.string().trim().min(1, 'Name is required').max(60), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() });

r.get('/', async (req, res) => {
  const folders = await prisma.folder.findMany({ where: { userId: req.user!.id }, include: { _count: { select: { links: true } } }, orderBy: { name: 'asc' } });
  const clicks = await prisma.shortLink.groupBy({ by: ['folderId'], where: { userId: req.user!.id, folderId: { not: null } }, _sum: { clickCount: true } });
  const byId = new Map(clicks.map((c) => [c.folderId, c._sum.clickCount ?? 0]));
  const unfiled = await prisma.shortLink.count({ where: { userId: req.user!.id, folderId: null } });
  res.json({ items: folders.map((f) => ({ id: f.id, name: f.name, color: f.color, createdAt: f.createdAt, linkCount: f._count.links, clicks: byId.get(f.id) ?? 0 })), unfiled });
});
r.post('/', body(schema), async (req, res) => {
  res.status(201).json({ folder: await prisma.folder.create({ data: { ...req.body, userId: req.user!.id } }) });
});
r.patch('/:id', body(schema.partial()), async (req, res) => {
  const f = await prisma.folder.findFirst({ where: { id: String(req.params.id), userId: req.user!.id } });
  if (!f) throw notFound('Folder not found');
  res.json({ folder: await prisma.folder.update({ where: { id: f.id }, data: req.body }) });
});
r.delete('/:id', async (req, res) => {
  const n = await prisma.folder.deleteMany({ where: { id: String(req.params.id), userId: req.user!.id } });
  if (!n.count) throw notFound('Folder not found');
  res.json({ ok: true }); // links are kept (folderId set null by FK)
});
export default r;
