import { Router } from 'express';

import { conversationsRoute, deleteConversationRoute } from '../service/conversations_route.js';
import { requireAuth } from '../service/auth.js';

const router = Router();

router.get('/conversations', requireAuth, conversationsRoute);
router.delete('/conversations/:threadId', requireAuth, deleteConversationRoute);

export default router;
