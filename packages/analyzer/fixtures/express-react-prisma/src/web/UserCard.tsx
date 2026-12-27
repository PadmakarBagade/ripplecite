import { Avatar } from './Avatar.js';

export function UserCard({ name }: { name: string }) {
  return (
    <div>
      <Avatar name={name} />
    </div>
  );
}

