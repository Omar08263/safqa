// Local CONNECT forwarder: Chrome -> 127.0.0.1:18080 -> upstream egress proxy (env) -> target.
// Needed only on this VM (Chrome cannot use the credentialed upstream proxy directly).
import net from 'node:net';

const raw = process.env.HTTPS_PROXY || process.env.https_proxy || '';
const u = new URL(raw);
const UP_HOST = u.hostname;
const UP_PORT = Number(u.port || 3128);
const AUTH = 'Basic ' + Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString('base64');

const server = net.createServer((client) => {
  let buf = Buffer.alloc(0);
  const onData = (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    const idx = buf.indexOf('\r\n\r\n');
    if (idx === -1) return;
    client.removeListener('data', onData);
    const head = buf.subarray(0, idx).toString('latin1');
    const rest = buf.subarray(idx + 4);
    const m = head.match(/^CONNECT\s+([^\s]+)\s+HTTP\/1\.[01]/);
    if (!m) { client.destroy(); return; }
    const target = m[1];
    const up = net.connect(UP_PORT, UP_HOST, () => {
      up.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\nProxy-Authorization: ${AUTH}\r\nProxy-Connection: Keep-Alive\r\n\r\n`);
      let ubuf = Buffer.alloc(0);
      const onUp = (c) => {
        ubuf = Buffer.concat([ubuf, c]);
        const j = ubuf.indexOf('\r\n\r\n');
        if (j === -1) return;
        up.removeListener('data', onUp);
        const status = ubuf.subarray(0, j).toString('latin1');
        if (!/^HTTP\/1\.[01] 200/.test(status)) { client.destroy(); up.destroy(); return; }
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        const leftover = ubuf.subarray(j + 4);
        if (leftover.length) client.write(leftover);
        if (rest.length) up.write(rest);
        up.pipe(client); client.pipe(up);
      };
      up.on('data', onUp);
    });
    up.on('error', () => client.destroy());
    client.on('error', () => up.destroy());
  };
  client.on('data', onData);
});
server.listen(18080, '127.0.0.1', () => console.log('shim listening 127.0.0.1:18080 ->', UP_HOST + ':' + UP_PORT));
