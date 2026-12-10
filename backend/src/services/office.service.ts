import { prisma } from '../config/prisma';
import { AuthContext } from '../types/express';
import { NotFoundError } from '../utils/errors';

export async function getOwnOfficeSummary(authContext: AuthContext) {
  const office = await prisma.office.findUnique({
    where: { id: authContext.officeId },
    include: {
      _count: {
        select: {
          users: true,
        },
      },
    },
  });

  if (!office || !office.isActive) {
    throw new NotFoundError('Office not found');
  }

  const activeUsersCount = await prisma.user.count({
    where: {
      officeId: authContext.officeId,
      isActive: true,
    },
  });

  return {
    id: office.id,
    name: office.name,
    code: office.code,
    email: office.email,
    phone: office.phone,
    address: office.address,
    isActive: office.isActive,
    createdAt: office.createdAt,
    stats:
      authContext.role === 'OWNER'
        ? {
            totalUsers: office._count.users,
            activeUsers: activeUsersCount,
          }
        : undefined,
  };
}
