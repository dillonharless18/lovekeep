import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OPENSSL_CONFIG = `
[req]
distinguished_name = subject
[subject]
[authority]
basicConstraints = critical, CA:TRUE
keyUsage = critical, keyCertSign
[server]
subjectAltName = DNS:localhost
`;

const makeCertificatesIn = (folder: string) => {
  const openssl = (...args: readonly string[]) => execFileSync("openssl", args, { cwd: folder, stdio: "pipe" });
  const newKey = (name: string) => ["-newkey", "rsa:2048", "-nodes", "-keyout", `${name}.key`, "-config", "openssl.cnf"];
  const makeAuthority = (name: string, commonName: string) => {
    openssl("req", "-x509", ...newKey(name), "-subj", `/CN=${commonName}`, "-extensions", "authority", "-days", "1", "-out", `${name}.pem`);
    return join(folder, `${name}.pem`);
  };

  writeFileSync(join(folder, "openssl.cnf"), OPENSSL_CONFIG);
  const caFile = makeAuthority("authority", "Lovekeep test authority");
  const otherCaFile = makeAuthority("other-authority", "Lovekeep test authority");
  const unrelatedCaFile = makeAuthority("unrelated-authority", "Unrelated test authority");
  openssl("req", "-new", ...newKey("server"), "-subj", "/CN=Lovekeep test database", "-out", "server.csr");
  openssl(
    ...["x509", "-req", "-in", "server.csr", "-CA", "authority.pem", "-CAkey", "authority.key", "-CAcreateserial"],
    ...["-extfile", "openssl.cnf", "-extensions", "server", "-days", "1", "-out", "server.pem"],
  );

  return {
    caFile,
    otherCaFile,
    unrelatedCaFile,
    serverCertificateFile: join(folder, "server.pem"),
    serverKeyFile: join(folder, "server.key"),
  };
};

export const makeTestCertificates = () => {
  const folder = mkdtempSync(join(tmpdir(), "lovekeep-test-certificates-"));
  const remove = () => rmSync(folder, { recursive: true, force: true });
  try {
    return { ...makeCertificatesIn(folder), remove };
  } catch (error) {
    remove();
    throw error;
  }
};
