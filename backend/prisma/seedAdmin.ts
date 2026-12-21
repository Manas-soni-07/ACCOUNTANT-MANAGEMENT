import 'dotenv/config';
import { disconnectDatabase, prisma } from '../src/config/prisma';
import { ensureDefaultPlans } from '../src/services/subscription.service';
import { hashPassword } from '../src/utils/password';

async function seedPlatformAdmin(): Promise<void> {
  const email = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  const fullName =
    process.env.ADMIN_BOOTSTRAP_NAME?.trim() || 'AccountPro Super Admin';

  if (!email || !password) {
    throw new Error(
      'Missing ADMIN_BOOTSTRAP_EMAIL or ADMIN_BOOTSTRAP_PASSWORD environment variables.'
    );
  }

  if (password.length < 10) {
    throw new Error(
      'ADMIN_BOOTSTRAP_PASSWORD must be at least 10 characters long.'
    );
  }

  await ensureDefaultPlans();

  const passwordHash = await hashPassword(password);
  const admin = await prisma.platformAdmin.upsert({
    where: { email },
    update: {
      fullName,
      passwordHash,
      isActive: true,
    },
    create: {
      fullName,
      email,
      passwordHash,
      isActive: true,
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      isActive: true,
    },
  });

  console.log(
    `Platform SUPER_ADMIN provisioned cleanly (${admin.email}) and subscription plans seeded.`
  );
}

seedPlatformAdmin()
  .catch((error) => {
    console.error('Platform admin bootstrap failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(async () => {
    await disconnectDatabase();
  });
