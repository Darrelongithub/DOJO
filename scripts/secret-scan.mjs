// Fails if a tracked or about-to-be-tracked file looks like it holds an API key.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const patterns = [
  ['Groq key', /gsk_[A-Za-z0-9]{20,}/],
  ['Google key', /AIza[0-9A-Za-z_-]{30,}/],
  ['Generic sk- key', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ['Private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['Filled env value', /^(?:GROQ|GEMINI)_API_KEY=\S+/m],
];
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  .split('\0').filter((f) => f && existsSync(f));
const hits = [];
for (const f of files) {
  if (/(^|\/)\.env($|\.(?!example$))/.test(f)) hits.push(`${f}: env file must not be tracked`);
  const text = readFileSync(f, 'utf8');
  for (const [name, re] of patterns) if (re.test(text)) hits.push(`${f}: ${name}`);
}
if (hits.length) {
  console.error(hits.join('\n'));
  process.exit(1);
}
console.log(`Secret scan clean (${files.length} files).`);
