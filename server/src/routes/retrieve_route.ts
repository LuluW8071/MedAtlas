import { Router } from 'express';
import { requireAuth } from '../service/auth.js';
import { byAccount, rateLimit } from '../service/rate_limit.js';
import { retrieveRoute } from '../service/retrieve.js';

const router = Router();

router.post('/pinecone/retrieve', requireAuth, rateLimit(60, 60_000, byAccount), retrieveRoute);

export default router;
