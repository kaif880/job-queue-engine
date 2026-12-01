import { randomUUID } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { config } from '../config';
import { redis } from '../redis';

/**
 * Sliding-window log in one atomic Lua script (no race between "count" and "add").
 * Each request is a member of a sorted set scored by its timestamp.
 * Returns {allowed, remaining, retryAfterMs}.
 */
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)

if count < limit then
  redis.call('ZADD', key, now, member)
  redis.call('PEXPIRE', key, window)
  return {1, limit - count - 1, 0}
end

local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
return {0, 0, window - (now - tonumber(oldest[2]))}
`;

export async function rateLimit(req: Request, res: Response, next: NextFunction) {
  try {
    const { max, windowMs } = config.rateLimit;
    const key = `rl:upload:${req.userId ?? req.ip}`;
    const now = Date.now();
    const [allowed, remaining, retryMs] = (await redis.eval(
      SLIDING_WINDOW_LUA, 1, key, now, windowMs, max, `${now}-${randomUUID()}`,
    )) as number[];

    res.setHeader('X-RateLimit-Limit', max);
    res.setHeader('X-RateLimit-Remaining', remaining);
    if (!allowed) {
      const retryAfter = Math.max(1, Math.ceil(retryMs / 1000));
      res.setHeader('Retry-After', retryAfter);
      return res.status(429).json({ error: `Rate limit exceeded. Try again in ${retryAfter}s.`, retryAfterSeconds: retryAfter });
    }
    next();
  } catch (err) {
    next(err); // fail closed: if Redis is down, uploads are rejected with 500
  }
}
