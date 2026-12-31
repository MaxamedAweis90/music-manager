import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import {
  clearPlaybackSession,
  getPlaybackSession,
  savePlaybackSession,
  type PlaybackSessionInput,
} from '../services/player/playerSessionService.js';

const playbackTrackSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  title: z.string().trim().min(1).max(300),
  artist: z.string().max(300),
  album: z.string().max(300).optional(),
  coverUrl: z.string().max(2048).optional(),
  durationSec: z.number().finite().min(0).max(86_400).optional(),
  lyrics: z.string().max(50_000).optional(),
});

const saveSessionBodySchema = z.strictObject({
  track: playbackTrackSchema,
  queue: z.array(playbackTrackSchema).max(1000),
  queueKind: z.enum(['tracks', 'playlist']),
  currentTime: z.number().finite().min(0).max(86_400 * 7),
  duration: z.number().finite().min(0).max(86_400 * 7),
  volume: z.number().finite().min(0).max(1),
  muted: z.boolean(),
  repeat: z.enum(['off', 'all', 'one']),
  shuffle: z.boolean(),
});

type SaveSessionBody = z.infer<typeof saveSessionBodySchema>;

export function createPlayerRouter(): Router {
  const router = Router();

  router.get('/session', async (req, res) => {
    const userId = req.auth!.user._id;
    const session = await getPlaybackSession(userId);
    res.status(200).json({ session });
  });

  router.put('/session', validate({ body: saveSessionBodySchema }), async (req, res) => {
    const userId = req.auth!.user._id;
    const body = req.validated!.body as SaveSessionBody;
    const session = await savePlaybackSession(userId, body satisfies PlaybackSessionInput);
    res.status(200).json({ session });
  });

  router.delete('/session', async (req, res) => {
    const userId = req.auth!.user._id;
    await clearPlaybackSession(userId);
    res.status(200).json({ success: true });
  });

  return router;
}
