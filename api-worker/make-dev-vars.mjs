import crypto from 'node:crypto';
import fs from 'node:fs';
fs.writeFileSync(new URL('./.dev.vars', import.meta.url), 'API_MASTER=' + crypto.randomBytes(32).toString('hex') + '\n');
console.log('wrote .dev.vars');
