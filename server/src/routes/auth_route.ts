import { Router } from 'express';

import { currentUserRoute, googleCallbackRoute, googleStartRoute, loginRoute, logoutRoute, requireAuth, signUpRoute } from '../service/auth.js';
import { byEmail, byIp, rateLimit } from '../service/rate_limit.js';

const router = Router();
const quarterHour = 15 * 60 * 1000;

router.post('/auth/signup', rateLimit(10, 4 * quarterHour, byIp), signUpRoute);
router.post('/auth/login', rateLimit(30, quarterHour, byIp), rateLimit(10, quarterHour, byEmail), loginRoute);
router.post('/auth/logout', logoutRoute);
router.get('/auth/google', googleStartRoute);
router.get('/auth/google/callback', googleCallbackRoute);
router.get('/auth/me', requireAuth, currentUserRoute);

export default router;
