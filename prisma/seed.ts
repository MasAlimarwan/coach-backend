// Isi data awal + akun demo (untuk pengembangan lokal): npm run db:seed
// Akun demo: admin@demo.id / manager@demo.id / karyawan@demo.id — password Demo12345!
import { bootstrap } from '../src/bootstrap';
import { prisma } from '../src/db';

bootstrap({ demo: true })
  .then((org) => console.log('Seed selesai. Organisasi:', org.name))
  .finally(() => prisma.$disconnect());
