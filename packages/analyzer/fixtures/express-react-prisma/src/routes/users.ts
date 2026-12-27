import { Router } from 'express';
import { createUser, getUserById } from '@/services/index.js';

export const usersRouter = Router();

usersRouter.get('/:id', async (req, res) => {
  const user = await getUserById(req.params.id);
  res.json(user);
});

usersRouter.post('/', async (req, res) => {
  const user = await createUser(req.body.email, req.body.name);
  res.status(201).json(user);
});

