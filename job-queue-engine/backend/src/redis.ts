import { Redis } from 'ioredis';
import { config } from './config';

/** General purpose client (rate limiter, publishing events). */
export const redis = new Redis(config.redisUrl);
