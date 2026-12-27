import { getUserById } from './userService.js';

export async function verifyUserLookup() {
  return getUserById('123');
}

