import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const REQUIRED_QA_DB = 'accountpro_test';
const backendRoot = path.resolve(import.meta.dirname, '..');
const qaEnvPath = path.join(backendRoot, '.env.qa');

const require = createRequire(path.join(backendRoot, 'package.json'));
const dotenv = require('dotenv');

if (!fs.existsSync(qaEnvPath)) {
  console.error('QA safety abort: backend/.env.qa not found.');
  process.exit(1);
}

// Strictly parse ONLY backend/.env.qa — never read backend/.env or root .env.
const qaVars = dotenv.parse(fs.readFileSync(qaEnvPath, 'utf8'));

if (!qaVars.DATABASE_URL) {
  console.error('QA safety abort: DATABASE_URL is missing in backend/.env.qa.');
  process.exit(1);
}

let dbName = '';
try {
  const parsed = new URL(qaVars.DATABASE_URL);
  dbName = decodeURIComponent(parsed.pathname).replace(/^\/+/, '').split('/')[0] ?? '';
} catch {
  console.error('QA safety abort: DATABASE_URL in backend/.env.qa is not a valid URL.');
  process.exit(1);
}

if (dbName !== REQUIRED_QA_DB) {
  console.error(
    `QA safety abort: refusing to run because database name is "${dbName || '(empty)'}", expected strictly "${REQUIRED_QA_DB}".`
  );
  process.exit(1);
}

if (qaVars.NODE_ENV === 'production') {
  console.error('QA safety abort: NODE_ENV cannot be production in backend/.env.qa.');
  process.exit(1);
}

const command = process.argv[2] || 'check';

const childEnv = {
  ...process.env,
  ...qaVars,
  ACCOUNTPRO_ENV: 'qa',
  QA_MODE: 'true',
  EXPECTED_DATABASE_NAME: REQUIRED_QA_DB,
};

console.log(
  `[QA] Verified isolated database target: "${dbName}" (env file: backend/.env.qa, command: ${command})`
);

if (command === 'check') {
  process.exit(0);
}

let cmd;
let args;
if (command === 'dev') {
  cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  args = ['tsx', 'watch', 'src/server.ts'];
} else if (command === 'migrate') {
  cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  args = ['prisma', 'migrate', 'deploy'];
} else if (command === 'migrate:status') {
  cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  args = ['prisma', 'migrate', 'status'];
} else if (command === 'seed:synthetic') {
  cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  args = ['tsx', 'prisma/seedSyntheticOffice.ts', '--confirm-synthetic'];
} else {
  console.error(`Unknown QA command: ${command}`);
  process.exit(1);
}

const result = spawnSync(cmd, args, {
  cwd: backendRoot,
  env: childEnv,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

process.exit(result.status ?? 1);
