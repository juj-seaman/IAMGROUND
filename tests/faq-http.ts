import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { createGencowClient, createStaticTokenStrategy } from '@gencow/client';
import { hashPassword } from 'better-auth/crypto';
import { api } from '../src/gencow/api';

const root = await realpath('.gencow');
const fixture = await mkdtemp(join(root, 'faq-http-'));
const temporaryPort = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
const port = temporaryPort.port;
await temporaryPort.stop();
const url = `http://localhost:${port}`;
const admin = 'phase1-admin@example.test';
const staff = 'phase1-staff@example.test';
const password = crypto.randomUUID();
let runner: ReturnType<typeof Bun.spawn> | undefined;
let output: Promise<string> | undefined;

function client(accessToken?: string) {
  return createGencowClient({ api, baseUrl: url, auth: createStaticTokenStrategy(() => accessToken ?? null) });
}

async function signIn(email: string) {
  const res = await fetch(`${url}/api/auth/sign-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: url },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, 'Better Auth login');
  const data = await res.json() as { token?: string };
  assert.equal(typeof data.token, 'string');
  return client(data.token);
}

try {
  await cp('gencow', join(fixture, 'gencow'), { recursive: true,
    filter: source => !/(?:^|[\\/])\.env(?:[.]|$)/.test(source) });
  await cp('package.json', join(fixture, 'package.json'));
  await cp('pnpm-lock.yaml', join(fixture, 'pnpm-lock.yaml'));
  const config = (await readFile('gencow.config.js', 'utf8')).replace(/port:\s*5456/, `port: ${port}`);
  await writeFile(join(fixture, 'gencow.config.js'), config);
  await cp('drizzle.config.ts', join(fixture, 'drizzle.config.ts'));
  const db = new PGlite(join(fixture, 'db'));
  try {
    for (const name of (await readdir('gencow/migrations')).sort()) {
      await db.exec(await readFile(join('gencow/migrations', name, 'migration.sql'), 'utf8'));
    }
    const hash = await hashPassword(password);
    for (const email of [admin, staff]) {
      await db.query('INSERT INTO "user" (id, name, email, email_verified) VALUES ($1, $2, $1, true)', [email, 'Phase 1 test']);
      await db.query('INSERT INTO account (id, account_id, provider_id, user_id, password, updated_at) VALUES ($1, $1, $2, $1, $3, now())',
        [email, 'credential', hash]);
    }
  } finally {
    await db.close();
  }
  await writeFile(join(fixture, 'gencow.config.js'), config.replace('./.gencow/data', './db'));

  const command = process.platform === 'win32'
    ? ['cmd.exe', '/d', '/s', '/c', 'npx gencow@latest dev --local']
    : ['npx', 'gencow@latest', 'dev', '--local'];
  runner = Bun.spawn({
    cmd: command, cwd: fixture, stderr: 'pipe', stdout: 'pipe',
    env: { ...process.env, FAQ_ADMIN_EMAILS: admin, DATABASE_URL: undefined },
  });
  output = Promise.all([new Response(runner.stdout as ReadableStream).text(), new Response(runner.stderr).text()]).then(lines => lines.join('\n'));
  const publicClient = client();
  const deadline = Date.now() + 60_000;
  let ready = false;
  while (Date.now() < deadline && runner.exitCode === null) {
    try {
      await publicClient.call.query(api.inquiries.catalog, {});
      ready = true;
      break;
    } catch {
      await Bun.sleep(500);
    }
  }
  assert.equal(ready, true, 'local Gencow catalog is reachable');
  const unauthorized = await fetch(`${url}/api/query`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'adminFaq.list', args: { search: '', page: 0 } }),
  });
  assert.equal(unauthorized.status, 401);
  const normal = await signIn(staff);
  await assert.rejects(normal.call.query(api.adminFaq.list, { search: '', page: 0 }), { status: 403 });
  const administrator = await signIn(admin);
  const values = {
    category: 'HTTP 검수', question: '합성 문의 HTTP 검수?', answer: '검수 답변',
    department: '', reference: '검수 근거', phone: '', remarks: '비공개 검수',
  };
  await assert.rejects(normal.call.mutate(api.adminFaq.save, { changes: [{ values }] }), { status: 403 });
  const saved = await administrator.call.mutate(api.adminFaq.save, { changes: [{ values, status: 'published' }] });
  assert.equal(saved.ok, true);
  const found = await publicClient.call.query(api.inquiries.answer, { question: values.question });
  assert.equal(found.answer, values.answer);
  assert.ok(!JSON.stringify(found).includes(values.remarks));
  const listed = await administrator.call.query(api.adminFaq.list, { search: values.question, page: 0 });
  assert.equal(listed.items[0].id, saved.ids[0]);
  const deleted = await administrator.call.mutate(api.adminFaq.delete, { id: saved.ids[0], revision: listed.items[0].revision });
  assert.equal(deleted.ok, true);
  assert.equal((await publicClient.call.query(api.inquiries.answer, { question: values.question })).kind, 'hold');
  console.log('PASS 로컬 Gencow HTTP 로그인·접근 거부·관리자 등록·공개 답변·삭제');
} finally {
  if (runner && runner.exitCode === null) {
    if (process.platform === 'win32') {
      Bun.spawnSync(['taskkill.exe', '/PID', String(runner.pid), '/T', '/F'], { stdout: 'ignore', stderr: 'ignore' });
    } else {
      runner.kill();
    }
  }
  if (runner) await runner.exited;
  const log = await output;
  if (log && process.env.FAQ_HTTP_DEBUG === '1') {
    for (const line of log.split(/\r?\n/).filter(line => /error|migration|port/i.test(line)).slice(-20)) {
      if (!/token|password|secret|authorization|cookie/i.test(line)) console.error(line);
    }
  }
  const directory = await realpath(fixture);
  if (dirname(directory) === resolve(root)) await rm(directory, { recursive: true });
}
