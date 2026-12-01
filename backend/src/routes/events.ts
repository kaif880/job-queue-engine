import { Router } from 'express';
import { addSseClient } from '../jobEvents';
import { requireAuthSSE } from '../middleware/auth';

const router = Router();

// Server-Sent Events: one long-lived HTTP response, server -> browser only.
router.get('/', requireAuthSSE, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // disable nginx buffering
  });
  res.write('retry: 3000\n\n'); // browser reconnect delay
  addSseClient(req.userId!, res);
});

export default router;
