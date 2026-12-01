import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { signToken } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';

const router = Router();

const credentials = z.object({
  email: z.string().email().max(255).transform((s) => s.toLowerCase()),
  password: z.string().min(8).max(128),
});

router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const { email, password } = credentials.parse(req.body);
    if (await prisma.user.findUnique({ where: { email } })) throw new HttpError(409, 'Email already registered');
    const user = await prisma.user.create({ data: { email, passwordHash: await bcrypt.hash(password, 10) } });
    res.status(201).json({ token: signToken(user.id), user: { id: user.id, email: user.email } });
  }),
);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password } = credentials.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    // Same error for "no such user" and "wrong password" -> no account enumeration.
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new HttpError(401, 'Invalid credentials');
    res.json({ token: signToken(user.id), user: { id: user.id, email: user.email } });
  }),
);

export default router;
