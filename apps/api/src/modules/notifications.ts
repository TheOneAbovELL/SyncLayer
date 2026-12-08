import { Router } from 'express';
import { Notification } from '../models/index.js';
import { requireAuth, wrap, asObjectId } from '../core/http.js';

export const notificationRouter = Router();
notificationRouter.use(requireAuth);
notificationRouter.get(
  '/',
  wrap(async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 20, 50);
    const q: Record<string, unknown> = { user: req.userId };
    if (req.query.unread === 'true') q.read = false;
    if (typeof req.query.before === 'string') q._id = { $lt: asObjectId(req.query.before) };
    const items = await Notification.find(q).sort({ _id: -1 }).limit(limit);
    res.json({
      items,
      unread: await Notification.countDocuments({ user: req.userId, read: false }),
      nextCursor: items.length === limit ? String(items[items.length - 1]._id) : null,
    });
  }),
);
notificationRouter.post(
  '/read-all',
  wrap(async (req, res) => {
    await Notification.updateMany({ user: req.userId, read: false }, { read: true });
    res.status(204).end();
  }),
);
notificationRouter.post(
  '/:id/read',
  wrap(async (req, res) => {
    await Notification.updateOne({ _id: asObjectId(req.params.id), user: req.userId }, { read: true });
    res.status(204).end();
  }),
);
