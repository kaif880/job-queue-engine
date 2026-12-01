import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

export function signToken(userId: string): string {
  return jwt.sign({}, config.jwtSecret, {
    subject: userId,
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

function authenticate(allowQueryToken: boolean) {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.header('Authorization');
    let token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    // Browsers' EventSource cannot set headers, so the SSE route also accepts ?token=
    if (!token && allowQueryToken && typeof req.query.token === 'string') token = req.query.token;
    if (!token) return res.status(401).json({ error: 'Missing token' });
    try {
      const payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
      if (!payload.sub) throw new Error('no subject');
      req.userId = payload.sub;
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

export const requireAuth = authenticate(false);
export const requireAuthSSE = authenticate(true);
