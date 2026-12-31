#!/usr/bin/env node
// Manage a disposable PostgreSQL 16 container for real SQL / RLS tests.
// Falls back to a plain postgres image when the Supabase CLI image cannot be
// pulled in the current network. Usage: node test-container.mjs start|stop|status

import { spawnSync } from 'node:child_process';

const CONTAINER = 'hkb-postgres-test';
const IMAGE = process.env.HKB_TEST_POSTGRES_IMAGE || 'postgres:16';
const PORT = process.env.HKB_TEST_POSTGRES_PORT || '55432';
const action = process.argv[2] || 'status';

function docker(args, options = {}) {
  return spawnSync('docker', args, { encoding: 'utf8', ...options });
}

function isRunning() {
  const result = docker(['inspect', '-f', '{{.State.Running}}', CONTAINER]);
  return result.status === 0 && result.stdout.trim() === 'true';
}

function exists() {
  return docker(['inspect', CONTAINER]).status === 0;
}

function waitReady() {
  for (let attempt = 1; attempt <= 45; attempt += 1) {
    const result = docker(['exec', CONTAINER, 'pg_isready', '-U', 'postgres', '-d', 'atlas_test']);
    if (result.status === 0) {
      return true;
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
  return false;
}

if (action === 'start') {
  if (isRunning()) {
    console.log(`PostgreSQL test container "${CONTAINER}" is already running on port ${PORT}.`);
    process.exit(0);
  }
  if (exists()) {
    const start = docker(['start', CONTAINER], { stdio: 'inherit' });
    if (start.status !== 0) process.exit(start.status ?? 1);
  } else {
    const run = docker(
      [
        'run',
        '--rm',
        '-d',
        '--name',
        CONTAINER,
        '-e',
        'POSTGRES_PASSWORD=postgres',
        '-e',
        'POSTGRES_DB=atlas_test',
        '-p',
        `${PORT}:5432`,
        IMAGE,
      ],
      { stdio: 'inherit' },
    );
    if (run.status !== 0) process.exit(run.status ?? 1);
  }
  if (!waitReady()) {
    console.error('PostgreSQL test container did not become ready in time.');
    process.exit(1);
  }
  console.log(
    `PostgreSQL test container ready: postgresql://postgres:postgres@127.0.0.1:${PORT}/atlas_test`,
  );
} else if (action === 'stop') {
  if (isRunning()) {
    const stop = docker(['stop', CONTAINER], { stdio: 'inherit' });
    process.exit(stop.status ?? 1);
  }
  console.log(`PostgreSQL test container "${CONTAINER}" is not running.`);
} else {
  console.log(isRunning() ? 'running' : exists() ? 'stopped' : 'absent');
}
