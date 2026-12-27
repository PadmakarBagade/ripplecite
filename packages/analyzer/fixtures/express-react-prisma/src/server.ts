import express from 'express';
import { config } from '@/config/env.js';
import { usersRouter } from '@/routes/users.js';

export const app = express();
app.use('/api/users', usersRouter);

export function getPort() {
  return config.databaseUrl ? 3000 : 3001;
}

