// A private certificate authority for this computer, and a certificate for its addresses. The phone trusts the authority once.
// The authority is limited to .local names and private addresses, so it can never vouch for a public website.
import { execFileSync } from 'node:child_process';
import { X509Certificate, createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function certificate(dir, names) {
  const at = n => path.join(dir, n), openssl = (...a) => execFileSync('/usr/bin/openssl', a, { cwd: dir, stdio: 'pipe' });
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(at('ca.pem'))) {
    fs.writeFileSync(at('ca.ext'), 'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\nsubjectKeyIdentifier=hash\nnameConstraints=critical,' +
      ['DNS:local', 'DNS:localhost', 'IP:10.0.0.0/255.0.0.0', 'IP:172.16.0.0/255.240.0.0', 'IP:192.168.0.0/255.255.0.0', 'IP:169.254.0.0/255.255.0.0', 'IP:127.0.0.0/255.0.0.0'].map(n => 'permitted;' + n).join(',') + '\n');
    openssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.csr', '-subj', '/CN=Redeck on this computer');
    openssl('x509', '-req', '-in', 'ca.csr', '-signkey', 'ca.key', '-sha256', '-days', '3650', '-extfile', 'ca.ext', '-out', 'ca.pem');
    fs.chmodSync(at('ca.key'), 0o600);
  }
  const san = [...names, 'localhost', '127.0.0.1'].map(n => (/^[\d.]+$/.test(n) ? 'IP:' : 'DNS:') + n).join(',');
  if (!fs.existsSync(at('host.pem')) || fs.readFileSync(at('host.ext'), 'utf8').indexOf(san + '\n') < 0) {
    fs.writeFileSync(at('host.ext'), `basicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=${san}\n`);   // iPhones want all of these, and at most 825 days
    openssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'host.key', '-out', 'host.csr', '-subj', '/CN=Redeck');
    openssl('x509', '-req', '-in', 'host.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '800', '-sha256', '-extfile', 'host.ext', '-out', 'host.pem');
    fs.chmodSync(at('host.key'), 0o600);
  }
  const ca = fs.readFileSync(at('ca.pem'));
  return { key: fs.readFileSync(at('host.key')), cert: fs.readFileSync(at('host.pem')), ca, caDER: new X509Certificate(ca).raw };
}

/** The authority as a configuration profile, which iPhones install more reliably than a bare certificate. */
export function profile(der) {
  const h = createHash('sha256').update(der).digest('hex').toUpperCase(), uuid = n => [0, 8, 12, 16, 20].map((s, i) => h.slice(n * 32).slice(s, s + [8, 4, 4, 4, 12][i])).join('-');
  const head = (type, id, u, name) => `<key>PayloadType</key><string>${type}</string><key>PayloadVersion</key><integer>1</integer><key>PayloadIdentifier</key><string>${id}</string><key>PayloadUUID</key><string>${u}</string><key>PayloadDisplayName</key><string>${name}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>${head('Configuration', 'local.redeck.ca', uuid(1), 'Redeck')}<key>PayloadDescription</key><string>Lets this phone open the deck on your computer over an encrypted connection.</string><key>PayloadContent</key><array><dict>${head('com.apple.security.root', 'local.redeck.ca.cert', uuid(0), 'Redeck certificate')}<key>PayloadCertificateFileName</key><string>redeck.cer</string><key>PayloadContent</key><data>${der.toString('base64')}</data></dict></array></dict></plist>`;
}
