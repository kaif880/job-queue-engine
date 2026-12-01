process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgresql://jobqueue:jobqueue@localhost:5432/jobqueue?schema=public';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.JWT_SECRET ??= 'test-secret';
process.env.RATE_LIMIT_MAX = '5';
process.env.RATE_LIMIT_WINDOW_MS = '60000';
