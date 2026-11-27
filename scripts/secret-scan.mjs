#!/usr/bin/env node
/**
 * Secret scan. Fails the build if anything looks like a key, and fails if .env is tracked.
 * Deliberately dumb and fast: patterns plus an entropy-ish length check. CI gate, not a security
 * product.
 */
import { execSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const bad = [];

// 1. .env must never be tracked.
try {
  const tracked = execSync('git ls-files', { encoding: 'utf8' }).split('\n');
  for (const f of tracked) {
    if (/(^|\/)\.env$/.test(f) || /(^|\/)\.env\.local$/.test(f)) bad.push(`tracked secret file: ${f}`);
  }
} catch {
  // not a git checkout (tarball); nothing to check
}

// 2. Known key shapes anywhere in shipped source.
const PATTERNS = [
  [/\bgsk_[A-Za-z0-9]{20,}/, 'Groq API key (gsk_)'],
  [/\bAIza[0-9A-Za-z_-]{30,}/, 'Google API key (AIza)'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key block'],
  [/\bsk-[A-Za-z0-9]{24,}/, 'OpenAI-style secret key'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
];

const files = execSync("git ls-files -z || true", { encoding: 'utf8' }).split('\0').filter(Boolean);
for (const f of files) {
  if (/^(node_modules|dist|coverage)\//.test(f)) continue;
  if (/\.(png|jpg|jpeg|gif|webp|mp4|woff2?|ico)$/.test(f)) continue;
  let text;
  try {
    if (statSync(f).size > 2_000_000) continue;
    text = readFileSync(f, 'utf8');
  } catch {
    continue;
  }
  for (const [re, label] of PATTERNS) {
    if (re.test(text)) bad.push(`${label} in ${f}`);
  }
  // Browser code must never read a key from the environment.
  if (/^src\//.test(f) && /process\.env\.[A-Z_]*KEY/.test(text)) bad.push(`browser code touches an API key: ${f}`);
}

if (bad.length) {
  console.error('SECRET SCAN FAILED:');
  for (const b of bad) console.error(' -', b);
  process.exit(1);
}
console.log(`secret scan clean (${files.length} tracked files)`);
