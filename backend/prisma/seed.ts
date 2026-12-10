import 'dotenv/config';
import { RoleCode } from '../src/generated/prisma';
import { disconnectDatabase, prisma } from '../src/config/prisma';

async function seed(): Promise<void> {
  const roles: Array<{ code: RoleCode; name: string; description: string }> = [
    {
      code: RoleCode.OWNER,
      name: 'Owner',
      description: 'Full office administration and user management',
    },
    {
      code: RoleCode.ACCOUNTANT,
      name: 'Accountant',
      description: 'Authenticated office access without user or office administration',
    },
    {
      code: RoleCode.STAFF,
      name: 'Staff',
      description: 'Restricted authenticated office access',
    },
  ];

  for (const role of roles) {
    await prisma.role.upsert({
      where: { code: role.code },
      update: { name: role.name, description: role.description },
      create: role,
    });
  }

  console.log('Seeded core roles: OWNER, ACCOUNTANT, STAFF');
}

seed()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await disconnectDatabase();
  });
