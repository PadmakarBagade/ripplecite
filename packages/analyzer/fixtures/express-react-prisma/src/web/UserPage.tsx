import { UserCard } from './UserCard.js';

export async function loadUser(id: string) {
  const res = await fetch(`/api/users/${id}`);
  return res.json();
}

export async function saveUser(email: string, name: string) {
  const res = await fetch('/api/users', {
    method: 'POST',
    body: JSON.stringify({ email, name }),
  });
  return res.json();
}

export function UserPage({ name }: { name: string }) {
  return <UserCard name={name} />;
}

