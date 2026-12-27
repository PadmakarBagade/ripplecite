export interface Identifiable {
  kind: string;
}

export class BaseService {
  readonly createdAt = new Date();
}

const prisma = {
  user: {
    findUnique: async (_args: { where: { id: string } }) => ({ id: '1', name: 'Ada' }),
    create: async (_args: { data: { email: string; name: string } }) => ({
      id: '2',
      name: 'Grace',
    }),
  },
};

export class UserService extends BaseService implements Identifiable {
  readonly kind = 'user-service';

  async findById(id: string) {
    return prisma.user.findUnique({ where: { id } });
  }
}

export async function getUserById(id: string) {
  return prisma.user.findUnique({ where: { id } });
}

export async function createUser(email: string, name: string) {
  return prisma.user.create({ data: { email, name } });
}

