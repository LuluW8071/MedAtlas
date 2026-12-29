import { Router } from 'express';

import { agentRoute } from '../service/agent.js';
import { requireAuth } from '../service/auth.js';
import { byAccount, rateLimit } from '../service/rate_limit.js';

const router = Router();

router.post('/agent/invoke', requireAuth, rateLimit(30, 60_000, byAccount), agentRoute);

export default router;
