import 'dotenv/config';
import { getDb } from './db.ts';
import { DEMO_ORG_ID, ensureDemoOrganizationSeeded } from './seed.ts';

function main() {
  const args = new Set(process.argv.slice(2));
  const reset = args.has('--reset');
  const db = getDb();

  if (reset) {
    console.log('Resetting ORVIX Demo Corp synthetic dataset...');
    db.prepare(`DELETE FROM audit_logs WHERE organization_id = ?`).run(DEMO_ORG_ID);
    db.prepare(`DELETE FROM organizations WHERE id = ?`).run(DEMO_ORG_ID);
    db.prepare(`DELETE FROM users WHERE email LIKE '%@demo.orvix.invalid' OR email LIKE '%@sandbox.orvix.invalid'`).run();
  }

  ensureDemoOrganizationSeeded(db);

  const counts = {
    departments: (db.prepare(`SELECT COUNT(*) as c FROM departments WHERE organization_id = ?`).get(DEMO_ORG_ID) as { c: number }).c,
    profiles: (db.prepare(`SELECT COUNT(*) as c FROM profiles WHERE organization_id = ? AND is_demo_visitor = 0`).get(DEMO_ORG_ID) as { c: number }).c,
    responsibilities: (db.prepare(`SELECT COUNT(*) as c FROM responsibilities WHERE organization_id = ?`).get(DEMO_ORG_ID) as { c: number }).c,
    capsules: (db.prepare(`SELECT COUNT(*) as c FROM responsibility_capsules WHERE organization_id = ?`).get(DEMO_ORG_ID) as { c: number }).c,
    handovers: (db.prepare(`SELECT COUNT(*) as c FROM handovers WHERE organization_id = ?`).get(DEMO_ORG_ID) as { c: number }).c,
  };

  console.log('ORVIX Demo Corp ready:', JSON.stringify(counts));
}

main();
