// Stands in for the real cloudflared in the test suite: prints the line the real one prints
// when a quick tunnel is up, then stays alive until it is killed. Nothing is opened to the
// internet by this file.
const url = process.env.FAKE_TUNNEL_URL || 'https://quiet-river-1234.trycloudflare.com';
process.stdout.write(`2026-12-20T17:00:00Z INF +--------------------------------------------------------------------------------------------+\n`);
process.stdout.write(`2026-12-20T17:00:00Z INF |  Your quick Tunnel has been created! Visit it at:  ${url}  |\n`);
process.stdout.write(`2026-12-20T17:00:00Z INF +--------------------------------------------------------------------------------------------+\n`);
setInterval(() => {}, 1 << 30);
process.on('SIGTERM', () => process.exit(0));
