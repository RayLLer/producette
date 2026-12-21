// Runs `drizzle-kit pull` and patches what drizzle-kit generates wrong:
// - empty-string defaults in auth.users come out as `.default(')`, which is invalid TS;
// - empty array defaults (`default '{}'`) come out as `.default([""])`: an array with one empty
//   string, which would insert [''] (and fails on uuid[]). They become the SQL default '{}';
// - types it cannot parse (tstzrange of listing_calendar_blocks.blocked) come out as
//   `unknown("col")`, which does not compile: they are read as text. Those columns are generated
//   by the database and never written from Drizzle.
// Also removes the unused SQL snapshot it writes.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'lib/server/db/generated';

execSync('npx drizzle-kit pull', { stdio: 'inherit' });

const schemaPath = join(dir, 'schema.ts');
const fixed = readFileSync(schemaPath, 'utf8')
  .replaceAll(".default(')", ".default('')")
  .replaceAll('.default([""])', ".default(sql`'{}'`)")
  .replace(/\bunknown\("([a-z_]+)"\)/g, 'text("$1")');
writeFileSync(schemaPath, fixed);

for (const file of readdirSync(dir)) {
  if (file.endsWith('.sql')) rmSync(join(dir, file));
}
