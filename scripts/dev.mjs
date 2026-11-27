#!/usr/bin/env node
/**
 * One command to run everything: the local AI server and the Vite app, side by side.
 * The server is optional — the app works without keys — so a server crash is reported and the
 * web app keeps running rather than taking the whole session down.
 */
import { spawn } from 'node:child_process';

const run = (name, cmd, args, colour) => {
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  const tag = `\u001b[${colour}m[${name}]\u001b[0m`;
  const pipe = (stream, out) =>
    stream.on('data', (d) => {
      for (const line of String(d).split('\n')) if (line.trim()) out.write(`${tag} ${line}\n`);
    });
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => console.log(`${tag} exited with ${code}`));
  return child;
};

const server = run('server', 'npx', ['tsx', 'server/index.ts'], '36');
const web = run('web', 'npx', ['vite'], '35');

const bye = () => {
  server.kill('SIGTERM');
  web.kill('SIGTERM');
  setTimeout(() => process.exit(0), 200);
};
process.on('SIGINT', bye);
process.on('SIGTERM', bye);
