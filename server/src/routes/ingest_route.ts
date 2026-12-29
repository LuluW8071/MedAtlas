import { Router } from 'express';
import { requireAdmin } from '../service/auth.js';
import { ingestRoute, ingestStatusRoute } from '../service/ingest.js';

const router = Router();

router.post('/pinecone/ingest', requireAdmin, ingestRoute);
router.get('/pinecone/ingest/:jobId', requireAdmin, ingestStatusRoute);

export default router;
