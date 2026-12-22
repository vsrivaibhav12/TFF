// Runs on the Tally computer: reads the Tally connector on this computer and sends the result to the portal.
// It changes nothing in Tally or in the connector. Built into tally-auto-sync.mjs by `npm run build:tally-auto-sync`.
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { gzipSync } from 'node:zlib';
import { ConnectorError, fetchSnapshotFromConnector } from '@/lib/services/tally-connector-client';

const HERE = dirname(fileURLToPath(import.meta.url));
const SETTINGS = join(HERE, 'settings.json');
const LOG = join(HERE, 'sync-log.txt');
const TASK = 'Fiscal Fulcrum Tally sync';
const PORTAL = 'https://www.fiscalfulcrum.in';

interface Settings { portal: string; key: string }

function log(line: string) {
  const text = `${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}  ${line}\n`;
  process.stdout.write(text);
  if (existsSync(LOG) && statSync(LOG).size > 500_000) writeFileSync(LOG, '');
  appendFileSync(LOG, text);
}

async function post(s: Settings, body: unknown): Promise<any> {
  let r: Response;
  try {
    r = await fetch(`${s.portal}/api/webhooks/tally-sync`, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(90_000),
      headers: { Authorization: `Bearer ${s.key}`, 'Content-Type': 'application/gzip' },
      body: gzipSync(JSON.stringify(body)),
    });
  } catch { throw new Error(`Could not reach ${s.portal}. Check the internet connection on this computer`); }
  if (r.status >= 300 && r.status < 400) throw new Error(`${s.portal} sends visitors to another address. Run setup again with that address`);
  const answer: any = await r.json().catch(() => null);
  if (!r.ok) throw new Error(answer?.error ?? `The portal answered with error ${r.status}`);
  return answer;
}

async function sync(s: Settings) {
  let snapshot;
  try { snapshot = await fetchSnapshotFromConnector(); }
  catch (e) {
    const why = !(e instanceof ConnectorError) ? 'Could not read Tally'
      : e.code === 'UNREACHABLE' ? 'The Tally connector was not running on the Tally computer' : e.message;
    log(`Not synced: ${why}`);
    await post(s, { failure: why.slice(0, 500) });
    process.exitCode = 1;
    return;
  }
  const r = await post(s, { snapshot });
  log(`Synced ${r.ledgers} ledgers, ${r.bills} pending bills and ${r.invoices} invoices`);
}

async function setup() {
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const portal = ((await ask.question(`Portal address (press Enter for ${PORTAL}): `)).trim() || PORTAL).replace(/\/+$/, '');
  const key = (await ask.question('Sync key from the Tally sync page: ')).trim();
  ask.close();
  if (!/^https:\/\//.test(portal) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(portal)) throw new Error('The portal address must start with https://');
  await post({ portal, key }, { check: true });
  writeFileSync(SETTINGS, JSON.stringify({ portal, key }, null, 2));
  // Monday to Saturday at 10:30, 13:30 and 16:30, while this person is signed in to Windows.
  execFileSync('schtasks', ['/Create', '/F', '/TN', TASK, '/SC', 'WEEKLY', '/D', 'MON,TUE,WED,THU,FRI,SAT', '/ST', '10:30', '/RI', '180', '/DU', '07:00', '/TR', `wscript.exe "${join(HERE, 'run-hidden.vbs')}"`], { stdio: 'inherit' });
  console.log('\nThe key works. Tally will sync Monday to Saturday at 10:30, 13:30 and 16:30.');
  console.log('Keep Tally and the Tally connector open at those times.');
}

try {
  if (process.argv[2] === 'setup') await setup();
  else {
    if (!existsSync(SETTINGS)) throw new Error('Run setup.bat first');
    await sync(JSON.parse(readFileSync(SETTINGS, 'utf8')));
  }
} catch (e) {
  log(`Not synced: ${e instanceof Error ? e.message : 'unknown error'}`);
  process.exitCode = 1;
}
