import fs from 'node:fs';
import crypto from 'node:crypto';
const Database = (await import('better-sqlite3')).default;
const DIR = '/tmp/xnet-data';
fs.rmSync(DIR, { recursive: true, force: true });
fs.mkdirSync(DIR, { recursive: true });
for (const ext of ['', '-wal', '-shm']) { try { fs.copyFileSync('/tmp/blocks-data/smartrescafe.db' + ext, DIR + '/smartrescafe.db' + ext); } catch {} }
const D = new Database(DIR + '/smartrescafe.db');
const salt = crypto.randomBytes(6).toString('hex');
const pin = 'scrypt$' + salt + '$' + crypto.scryptSync('1234', salt, 32).toString('hex');
D.prepare('UPDATE users SET pin_hash=? WHERE id IN (1,4)').run(pin);
const set = (k, v) => D.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, JSON.stringify(v));
set('branch_hub', 'https://smartrescafe-branch.gym-software.workers.dev');
set('branch_link', true);
set('branch_role', 'main');
set('lan_port', 4173);
D.prepare("INSERT OR REPLACE INTO sessions(token,user_id,created_at,expires_at,device_id) VALUES('xnet-owner-token',1,?,?,'xnet')").run(new Date().toISOString(), '2099-01-01T00:00:00.000Z');
D.close();
console.log('prepared');
