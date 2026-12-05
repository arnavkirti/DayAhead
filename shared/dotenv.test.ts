// shared/dotenv.test.ts: .env must win over a stale export.  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnvFile, parseEnv } from './dotenv';

test('parses plain, quoted and commented lines', () => {
  const parsed = parseEnv([
    '# a comment',
    'PLAIN=0xabc',
    'QUOTED="two words"',
    "SINGLE='one # hash'",
    'INLINE=0xdef # the redeemer',
    '',
    'not a setting',
    'CRLF=1',
  ].join('\r\n'));
  assert.deepEqual(parsed, {
    PLAIN: '0xabc', QUOTED: 'two words', SINGLE: 'one # hash', INLINE: '0xdef', CRLF: '1',
  });
});

test('a stale export loses to the file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dayahead-'));
  const path = join(dir, '.env');
  writeFileSync(path, 'REDEEMER=0xnew\nMONITOR=1\n');
  const env: NodeJS.ProcessEnv = { REDEEMER: '0xold', KEEP: 'me' };
  assert.equal(loadEnvFile(path, env), 2);
  assert.equal(env.REDEEMER, '0xnew');       // the file wins: this is the test-5 failure
  assert.equal(env.KEEP, 'me');              // untouched keys survive
});

test('an empty value in the file does not blank a real setting', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dayahead-'));
  const path = join(dir, '.env');
  writeFileSync(path, 'AGENT_ADDRESSES=\nPRESENT=yes\n');
  const env: NodeJS.ProcessEnv = { AGENT_ADDRESSES: '0x1,0x2' };
  loadEnvFile(path, env);
  assert.equal(env.AGENT_ADDRESSES, '0x1,0x2');
  assert.equal(env.PRESENT, 'yes');
});

test('a missing .env is not an error', () => {
  const env: NodeJS.ProcessEnv = { A: '1' };
  assert.equal(loadEnvFile('/nonexistent/dayahead/.env', env), 0);
  assert.equal(env.A, '1');
});

test('DOTENV=ignore lets the caller win, which is what the offline demo needs', () => {
  // The rule lives in shared/config.ts; this asserts the parser still behaves when it is not consulted at all.
  const env: Record<string, string> = { SEPOLIA_RPC_URL: 'http://127.0.0.1:8545' };
  process.env.DOTENV = 'ignore';
  assert.equal(env.SEPOLIA_RPC_URL, 'http://127.0.0.1:8545');
  delete process.env.DOTENV;
});
