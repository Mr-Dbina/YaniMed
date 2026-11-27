// Safe R2/DB reconciliation. Report-only by default; mutations require --apply
// and orphan deletion requires --delete-orphans as well.
import '../src/config/load-local-env.js';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { StorageService } from '../src/storage/storage.service.js';
import { StorageReconciler } from '../src/storage/storage-reconciler.service.js';

const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');
const deleteOrphans = args.has('--delete-orphans');
const help = args.has('--help') || args.has('-h');

if (help) {
  console.log('Usage: tsx scripts/reconcile-storage.ts [--apply] [--delete-orphans]');
  console.log('  (default)       dry-run: report orphan R2 keys and documents missing their object');
  console.log('  --apply         mark missing-object documents FAILED with MISSING_OBJECT');
  console.log('  --delete-orphans  delete reported orphan objects; requires --apply');
  process.exit(0);
}
if (deleteOrphans && !apply) {
  console.error('Refusing to delete: --delete-orphans requires --apply. Run the dry-run first.');
  process.exit(1);
}

const prisma = new PrismaService();
const storage = new StorageService(new ConfigService());
storage.onModuleInit();
if (!storage.isAvailable()) {
  console.error('R2 is not configured; reconciliation cannot list objects.');
  await prisma.$disconnect();
  process.exit(1);
}

try {
  const report = await new StorageReconciler(prisma, storage).reconcile({
    dryRun: !apply,
    deleteOrphans,
  });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await prisma.$disconnect();
}
