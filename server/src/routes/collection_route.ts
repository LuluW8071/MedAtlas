import { Router } from 'express';
import { requireAdmin } from '../service/auth.js';
import {
  deleteNamespaceRoute,
  listNamespacesRoute,
  pineconeHealthRoute,
} from '../service/collection.js';

const router = Router();

router.get('/pinecone/health', pineconeHealthRoute);
router.get('/pinecone/collections', requireAdmin, listNamespacesRoute);
router.delete('/pinecone/collections/:namespace', requireAdmin, deleteNamespaceRoute);

export default router;
