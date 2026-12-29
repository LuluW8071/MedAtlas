import type { Request, RequestHandler, Response } from 'express';

const MAX_TRACKED_KEYS = 10_000;

export function rateLimit(limit: number, windowMs: number, keyOf: (request: Request, response: Response) => string | undefined): RequestHandler {
  const windows = new Map<string, { count: number; resetAt: number }>();

  return (request, response, next) => {
    const key = keyOf(request, response);
    if (!key) return next();
    const now = Date.now();
    let entry = windows.get(key);
    if (!entry || entry.resetAt <= now) {
      if (windows.size >= MAX_TRACKED_KEYS) {
        for (const [stale, { resetAt }] of windows) if (resetAt <= now) windows.delete(stale);
      }
      entry = { count: 0, resetAt: now + windowMs };
      windows.set(key, entry);
    }
    if (++entry.count <= limit) return next();
    response.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
    response.status(429).json({ error: 'Too many requests. Please try again later.' });
  };
}

export const byIp = (request: Request) => request.ip;
export const byAccount = (_request: Request, response: Response) => response.locals.userId as string | undefined;
export const byEmail = (request: Request) => {
  const email = (request.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : undefined;
};
