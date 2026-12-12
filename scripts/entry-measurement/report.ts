import { open } from 'node:fs/promises';
import { entryReport } from '../../lib/stats/entry-report';
import { acceptanceFixture } from './fixture';

// Local input only. Bounded allocation/read; no environment or credentials,
// Firestore/provider SDK, network, output file, or write operation.
const MAX_BYTES = 16 * 1024 * 1024;
async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !args[0] || args[0].startsWith('-') && args[0] !== '--fixture')
    throw new Error('usage');
  let input: unknown;
  if (args[0] === '--fixture') input = acceptanceFixture();
  else {
    const file = await open(args[0], 'r');
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('input');
      const buffer = Buffer.alloc(MAX_BYTES + 1);
      let length = 0;
      while (length < buffer.length) {
        const { bytesRead } = await file.read(buffer, length, buffer.length - length, null);
        if (!bytesRead) break;
        length += bytesRead;
      }
      if (length > MAX_BYTES) throw new Error('input');
      input = JSON.parse(buffer.subarray(0, length).toString('utf8'));
    } finally { await file.close(); }
  }
  process.stdout.write(JSON.stringify({ evidenceKind: args[0] === '--fixture' ? 'synthetic_fixture' : 'operator_supplied_offline_projection',
    ...entryReport(input) }, null, 2) + '\n');
}
main().catch(() => {
  // Never echo input, parser details, paths, identifiers or SDK errors.
  process.stderr.write('Entry report failed: provide --fixture or one valid local projection JSON file (maximum 16 MiB; 1–31 entry days).\n');
  process.exitCode = 1;
});
