import "dotenv/config";
import { createPrismaClient } from "../src/index";
import { seed } from "./seed/seed";

const prisma = createPrismaClient();
const { SEED_OWNER_EMAIL, SEED_OWNER_PHONE, SEED_OWNER_PASSWORD } = process.env;

seed(prisma, {
  owner:
    SEED_OWNER_EMAIL && SEED_OWNER_PHONE && SEED_OWNER_PASSWORD
      ? { email: SEED_OWNER_EMAIL, phone: SEED_OWNER_PHONE, password: SEED_OWNER_PASSWORD }
      : undefined,
  log: (m) => console.log(`[seed] ${m}`),
})
  .then(() => console.log("[seed] done"))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
