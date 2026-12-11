// Cryptographic change control (Phase 6 / 6.1, docs/CHANGE_CONTROL.md):
// adversarial tests for scripts/seal.mjs and the owner's signing preflight.
// Every attack test tampers with something and expects the seal to FAIL
// CLOSED; the legitimate paths (bootstrap, rotation, recovery, everyday work)
// must keep working.
//   S1–S14  files, manifests, statements and signatures (library level)
//   B1–B7   bootstrap: only the owner's pinned key, never "first come"
//   R1–R8   the trust root can't disappear or be replaced; rotation and recovery
//   K1–K6   the signing tool: the repo's code never touches a key; the owner's preflight
//   E1–E11  the command line and the trusted workflow, on throw-away git repositories
// Local only: temporary folders, throw-away keys, no network, no real key.
import { spawnSync, execFileSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";

const REPO = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
const SEAL = path.join(REPO, "scripts/seal.mjs");
const S = await import(pathToFileURL(SEAL).href);
const yaml = (await import(pathToFileURL(path.join(REPO, "node_modules/js-yaml/dist/js-yaml.mjs")).href)).default;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "cosmeo-seal-test-"));
process.on("exit", () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* best effort */ } });

const results = [];
async function test(name, fn) {
  try { const note = await fn(); results.push(true); console.log("PASS " + name + (note ? `  (${note})` : "")); }
  catch (e) { results.push(false); console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").slice(0, 10).join("\n     ")); }
}
const refuses = (fn, re) => assert.throws(fn, (e) => e instanceof S.SealError && re.test(e.message), `expected a SealError matching ${re}`);

// ── throw-away OpenSSH-style keys, signed here exactly as ssh-keygen -Y sign does ──
const enc = (b) => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return Buffer.concat([l, Buffer.from(b)]); };
function key(name) {
  const k = crypto.generateKeyPairSync("ed25519");
  const raw = Buffer.from(k.publicKey.export({ format: "jwk" }).x, "base64url");
  const blob = Buffer.concat([enc("ssh-ed25519"), enc(raw)]);
  const line = `ssh-ed25519 ${blob.toString("base64")} ${name}@test`;
  return { ...k, blob, line, name, fp: S.fingerprintOf(blob) };
}
function sshSign(message, k, namespace = S.NAMESPACE) {
  const sig = crypto.sign(null, S.sshsigSignedData(Buffer.from(message), namespace, "sha512"), k.privateKey);
  const blob = Buffer.concat([Buffer.from("SSHSIG"), Buffer.from([0, 0, 0, 1]), enc(k.blob), enc(namespace), enc(""), enc("sha512"), enc(Buffer.concat([enc("ssh-ed25519"), enc(sig)]))]);
  return `-----BEGIN SSH SIGNATURE-----\n${blob.toString("base64").match(/.{1,70}/g).join("\n")}\n-----END SSH SIGNATURE-----\n`;
}
const owner = key("owner"), owner2 = key("owner2"), agent = key("agent");
const rootOf = (...ks) => S.canonicalSigners(ks.map((k) => S.signerEntry(k.line, k.name)));
const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");
const ROOT = rootOf(owner);
const COMMIT = "c".repeat(40);
const baseFiles = (root = ROOT) => new Map([
  ["src/app.js", Buffer.from("export const a = 1;\n")],
  ["worker/index.js", Buffer.from("export default {};\n")],
  ["docs/x.md", Buffer.from("hello\n")],
  ...(root ? [[S.SIGNERS_PATH, root]] : []),
]);
/** Seals files like the owner does: manifest + statement + ssh signature. */
function seal(files, { signer = owner, change = "none", commit = COMMIT } = {}) {
  const out = new Map(files);
  const m = S.buildManifest(out);
  out.set(S.MANIFEST_PATH, S.canonicalBytes(m));
  const rootSha = out.get(S.SIGNERS_PATH) ? sha256(out.get(S.SIGNERS_PATH)) : "none";
  const statement = S.buildStatement({ commit, digest: S.manifestDigest(m), rootSha, change });
  out.set(S.STATEMENT_PATH, Buffer.from(statement));
  if (signer) out.set(S.SIG_PATH, Buffer.from(sshSign(statement, signer)));
  return out;
}
const bindTo = (expected) => (c) => { if (c !== expected) throw new S.SealError(`bound to ${c}, not ${expected}`); };
const verify = (files, { refRoot = ROOT, pin = null, bootstrapOk = false } = {}) => S.verifySeal({ files, refRoot, pin, bootstrapOk, bindCommit: bindTo(COMMIT), head: COMMIT });

// ── S: files, manifests, statements, signatures ──
await test("S1 an untouched sealed tree verifies (trust-root-change: none), signed by a reference key", () => {
  const r = verify(seal(baseFiles()));
  assert.equal(r.status, "verified");
  assert.equal(r.signer, "owner");
  assert.equal(r.files, 4);
});
await test("S2 a file changed after sealing is refused, by name", () => {
  const f = seal(baseFiles());
  f.set("src/app.js", Buffer.from("export const a = 2;\n"));
  refuses(() => verify(f), /changed \(1\): src\/app\.js/);
});
await test("S3 a file replaced by different content of the same size is refused", () => {
  const f = seal(baseFiles());
  f.set("worker/index.js", Buffer.from("export default [];\n"));
  refuses(() => verify(f), /changed \(1\): worker\/index\.js/);
});
await test("S4 an omitted file is refused, by name", () => {
  const f = seal(baseFiles());
  f.delete("docs/x.md");
  refuses(() => verify(f), /missing \(1\): docs\/x\.md/);
});
await test("S5 an extra file is refused, by name", () => {
  const f = seal(baseFiles());
  f.set("worker/backdoor.js", Buffer.from("x\n"));
  refuses(() => verify(f), /not in the manifest \(1\): worker\/backdoor\.js/);
});
await test("S6 the manifest rebuilt for a tampered file (statement unchanged) is refused: the statement names another manifest", () => {
  const f = seal(baseFiles());
  f.set("src/app.js", Buffer.from("evil\n"));
  f.set(S.MANIFEST_PATH, S.canonicalBytes(S.buildManifest(f)));
  refuses(() => verify(f), /doesn't describe these files: line 3/);
});
await test("S7 manifest AND statement rewritten without the owner's key: the signature doesn't verify", () => {
  const f = seal(baseFiles());
  f.set("src/app.js", Buffer.from("evil\n"));
  const m = S.buildManifest(f);
  f.set(S.MANIFEST_PATH, S.canonicalBytes(m));
  f.set(S.STATEMENT_PATH, Buffer.from(S.buildStatement({ commit: COMMIT, digest: S.manifestDigest(m), rootSha: sha256(ROOT), change: "none" })));
  refuses(() => verify(f), /signature does not verify/);
});
await test("S8 a missing manifest, statement or signature is refused; an unsigned change shows the exact statement to sign", () => {
  const a = seal(baseFiles()); a.delete(S.MANIFEST_PATH);
  refuses(() => verify(a), /no trust\/manifest\.json/);
  const b = seal(baseFiles()); b.delete(S.STATEMENT_PATH);
  refuses(() => verify(b), /no trust\/seal-statement\.txt[\s\S]*the owner signs exactly this statement[\s\S]*cosmeo-seal-v2\ncommit: c{40}\nmanifest-sha256: [0-9a-f]{64}\ntrust-root-sha256: [0-9a-f]{64}\ntrust-root-change: none/);
  const c = seal(baseFiles()); c.delete(S.SIG_PATH);
  refuses(() => verify(c), /no trust\/seal-statement\.txt\.sig/);
});
await test("S9 unsafe or non-canonical manifests are refused (traversal, absolute, drive, control characters, duplicates, order, extra fields)", () => {
  const f = seal(baseFiles());
  const m = JSON.parse(f.get(S.MANIFEST_PATH).toString());
  const withPath = (p) => Buffer.from(JSON.stringify({ format: m.format, files: Object.fromEntries(Object.entries({ ...m.files, [p]: "a".repeat(64) }).sort(([x], [y]) => (x < y ? -1 : 1))) }, null, 2) + "\n");
  for (const p of ["../outside.js", "/etc/passwd", "C:x", "a//b", "a\\b", "./a", "a\nb"]) refuses(() => S.parseManifest(withPath(p)), /unsafe path/);
  refuses(() => S.parseManifest(withPath(S.STATEMENT_PATH)), /can't be part of the seal/);
  const text = f.get(S.MANIFEST_PATH).toString();
  refuses(() => S.parseManifest(Buffer.from(text.replace(/("docs\/x\.md": "[0-9a-f]{64}",)/, `$1\n    "docs/x.md": "${"0".repeat(64)}",`))), /canonical form/);
  refuses(() => S.parseManifest(Buffer.from(JSON.stringify({ format: m.format, files: Object.fromEntries(Object.entries(m.files).reverse()) }, null, 2) + "\n")), /canonical form/);
  refuses(() => S.parseManifest(Buffer.from(JSON.stringify({ ...m, approvedBy: "me" }))), /unexpected fields/);
});
await test("S10 a statement signed by a key outside the reference's trust root is refused", () => {
  refuses(() => verify(seal(baseFiles(), { signer: agent })), /signed by key SHA256:\S+, which is not in the trusted reference's trust root/);
});
await test("S11 a tampered signature is refused: flipped bits, another namespace, not an SSH signature, a statement edited after signing", () => {
  const f = seal(baseFiles());
  const armored = f.get(S.SIG_PATH).toString();
  const body = Buffer.from(armored.split("\n").slice(1, -2).join(""), "base64");
  body[body.length - 5] ^= 1;
  f.set(S.SIG_PATH, Buffer.from(`-----BEGIN SSH SIGNATURE-----\n${body.toString("base64")}\n-----END SSH SIGNATURE-----\n`));
  refuses(() => verify(f), /does not verify/);
  const g = seal(baseFiles());
  g.set(S.SIG_PATH, Buffer.from(sshSign(g.get(S.STATEMENT_PATH).toString(), owner, "git")));
  refuses(() => verify(g), /namespace "git"/);
  const h = seal(baseFiles());
  h.set(S.SIG_PATH, Buffer.from("not a signature"));
  refuses(() => verify(h), /not an SSH signature/);
});
await test("S12 a broken trust root fails closed: no keys, a fingerprint that isn't the key's, a duplicate, a non-Ed25519 key, not canonical", () => {
  const f = seal(baseFiles());
  const e = S.signerEntry(owner.line, "owner");
  const j = (signers) => Buffer.from(JSON.stringify({ format: S.SIGNERS_FORMAT, signers }, null, 2) + "\n");
  refuses(() => verify(f, { refRoot: j([]) }), /lists no keys/);
  refuses(() => verify(f, { refRoot: j([{ ...e, fingerprint: agent.fp }]) }), /says fingerprint/);
  refuses(() => verify(f, { refRoot: j([e, { ...e, name: "again" }]) }), /listed twice/);
  refuses(() => verify(f, { refRoot: j([{ ...e, publicKey: "ssh-rsa AAAAB3NzaC1yc2E= x" }]) }), /not an ssh-ed25519 public key/);
  refuses(() => verify(f, { refRoot: Buffer.from(JSON.stringify({ format: S.SIGNERS_FORMAT, signers: [e] })) }), /not in canonical form/);
});
await test("S13 CRLF and LF text seal the same; binary bytes are never rewritten", () => {
  assert.equal(S.contentHash(Buffer.from("a\r\nb\r\n")), S.contentHash(Buffer.from("a\nb\n")));
  assert.notEqual(S.contentHash(Buffer.from([0, 13, 10])), S.contentHash(Buffer.from([0, 10])));
  const f = seal(baseFiles());
  f.set("docs/x.md", Buffer.from("hello\r\n"));
  assert.equal(verify(f).status, "verified");
});
await test("S14 known limitation (recorded): a complete OLDER sealed state still verifies (no rollback protection)", () => {
  const old = seal(baseFiles());
  assert.equal(verify(old).status, "verified");
});

// ── B: bootstrap only by the owner's pinned key ──
const noRoot = (root) => { const f = baseFiles(root); return f; };
await test("B1 an agent can't bootstrap its own key: with no pinned owner key, adding a trust root is refused", () => {
  refuses(() => verify(seal(noRoot(rootOf(agent)), { signer: agent, change: "bootstrap" }), { refRoot: null }), /needs the owner's pinned key/);
  refuses(() => verify(seal(noRoot(rootOf(agent)), { signer: agent, change: "bootstrap" }), { refRoot: null, bootstrapOk: true }), /needs the owner's pinned key/);
});
await test("B2 with the owner's key pinned, an agent's own trust root signed by the agent is refused", () => {
  refuses(() => verify(seal(noRoot(rootOf(agent)), { signer: agent, change: "bootstrap" }), { refRoot: null, pin: owner.fp }), /only the owner's pinned key .* may bootstrap/);
});
await test("B3 adding the owner's key next to the agent's and signing with the agent's is refused", () => {
  refuses(() => verify(seal(noRoot(rootOf(owner, agent)), { signer: agent, change: "bootstrap" }), { refRoot: null, pin: owner.fp }), /only the owner's pinned key/);
});
await test("B4 a bootstrap must say so: the owner's signature over \"trust-root-change: none\" is refused", () => {
  refuses(() => verify(seal(noRoot(rootOf(owner)), { change: "none" }), { refRoot: null, pin: owner.fp }), /needs "trust-root-change: bootstrap"/);
});
await test("B5 legitimate bootstrap: the pinned owner key, a trust root that contains it, signed by it", () => {
  assert.equal(verify(seal(noRoot(rootOf(owner)), { change: "bootstrap" }), { refRoot: null, pin: owner.fp }).status, "bootstrap");
});
await test("B6 a malformed pin fails closed, it is never read as \"no pin\"", () => {
  refuses(() => verify(seal(baseFiles()), { pin: "owner" }), /not an OpenSSH SHA256 fingerprint/);
});
await test("B7 once the owner's key is pinned, a branch without a trust root can't be promoted as NOT ENFORCED any more", () => {
  refuses(() => verify(baseFiles(null), { refRoot: null, pin: owner.fp, bootstrapOk: true }), /must carry the trust root/);
  assert.equal(verify(baseFiles(null), { refRoot: null, pin: null, bootstrapOk: true }).status, "not-enforced");
});

// ── R: the trust root can't disappear or be replaced; rotation and recovery ──
await test("R1 removing the trust root is refused, even signed by the owner", () => {
  refuses(() => verify(seal(baseFiles(null))), /removes the trust root/);
});
await test("R2 replacing the trust root with the agent's key, signed by the agent, is refused", () => {
  refuses(() => verify(seal(baseFiles(rootOf(agent)), { signer: agent, change: `rotation from ${sha256(ROOT)}` })), /not in the trusted reference's trust root/);
});
await test("R3 a changed trust root must be declared: the owner's signature over \"none\" is refused", () => {
  refuses(() => verify(seal(baseFiles(rootOf(owner, agent)), { change: "none" })), /needs "trust-root-change: rotation from [0-9a-f]{64}" or "trust-root-change: recovery from/);
});
await test("R4 legitimate rotation: add a key (signed by the old one), then the new key signs, then the old key is removed", () => {
  const both = rootOf(owner, owner2);
  assert.equal(verify(seal(baseFiles(both), { change: `rotation from ${sha256(ROOT)}` })).status, "verified");
  assert.equal(verify(seal(baseFiles(both), { signer: owner2 }), { refRoot: both }).status, "verified");
  const only2 = rootOf(owner2);
  assert.equal(verify(seal(baseFiles(only2), { signer: owner2, change: `rotation from ${sha256(both)}` }), { refRoot: both }).status, "verified");
  refuses(() => verify(seal(baseFiles(only2), { signer: owner, change: "none" }), { refRoot: only2 }), /not in the trusted reference's trust root/);
});
await test("R5 a rotation that names the wrong old trust root is refused", () => {
  refuses(() => verify(seal(baseFiles(rootOf(owner, owner2)), { change: `rotation from ${"0".repeat(64)}` })), /needs "trust-root-change: rotation from/);
});
await test("R6 legitimate recovery after losing the key: the owner pins a new key, which replaces the trust root and signs", () => {
  const r = verify(seal(baseFiles(rootOf(owner2)), { signer: owner2, change: `recovery from ${sha256(ROOT)}` }), { pin: owner2.fp });
  assert.equal(r.status, "verified");
  assert.equal(r.signer, "owner2");
});
await test("R7 recovery without a pin, signed by another key, or with the pinned key missing from the new root, is refused", () => {
  const change = `recovery from ${sha256(ROOT)}`;
  refuses(() => verify(seal(baseFiles(rootOf(owner2)), { signer: owner2, change })), /needs the owner's pinned key/);
  refuses(() => verify(seal(baseFiles(rootOf(agent)), { signer: agent, change }), { pin: owner2.fp }), /only the owner's pinned key .* may recover/);
  refuses(() => verify(seal(baseFiles(rootOf(agent)), { signer: owner2, change }), { pin: owner2.fp }), /is not in this change's trust root/);
});
await test("R8 an agent can't use recovery to take over: its own root and signature are refused under the owner's pin", () => {
  refuses(() => verify(seal(baseFiles(rootOf(agent, owner2)), { signer: agent, change: `recovery from ${sha256(ROOT)}` }), { pin: owner2.fp }), /only the owner's pinned key/);
});

// ── K: the signing tool ──
const sshKeygen = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "OpenSSH", "ssh-keygen.exe") : "ssh-keygen";
await test("K1 the repository's tool has no path to a private key or passphrase: sign and keygen are refused, and its source reads no key", () => {
  const src = fs.readFileSync(SEAL, "utf8");
  for (const forbidden of ["createPrivateKey", "setRawMode", "passphrase:", "privateKeyEncoding"]) assert.ok(!src.includes(forbidden), `scripts/seal.mjs must not contain ${forbidden}`);
  for (const cmd of ["sign", "keygen"]) {
    const r = spawnSync(process.execPath, [SEAL, cmd, "--key", "x"], { cwd: REPO, encoding: "utf8" });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /removed in Phase 6\.1: this repository's code never handles a private key or passphrase/);
  }
});
await test("K2 a lying statement helper can't get wrong content accepted: another commit, another manifest or a hidden trust-root change all fail", () => {
  const f = seal(baseFiles());
  refuses(() => S.verifySeal({ files: f, refRoot: ROOT, bindCommit: bindTo("d".repeat(40)), head: "d".repeat(40) }), /bound to c{40}/);
  const g = seal(baseFiles());
  const st = g.get(S.STATEMENT_PATH).toString().replace(/manifest-sha256: [0-9a-f]{64}/, `manifest-sha256: ${"1".repeat(64)}`);
  g.set(S.STATEMENT_PATH, Buffer.from(st)); g.set(S.SIG_PATH, Buffer.from(sshSign(st, owner)));
  refuses(() => verify(g), /line 3/);
  refuses(() => verify(seal(baseFiles(rootOf(owner, agent)), { change: "none" })), /needs "trust-root-change: rotation/);
});
await test("K3 interoperability: a statement signed by the operating system's ssh-keygen (-Y sign -n cosmeo-seal) verifies; another namespace doesn't", () => {
  const dir = path.join(TMP, "k3");
  fs.mkdirSync(dir);
  const keyFile = path.join(dir, "test_key");
  let r = spawnSync(sshKeygen, ["-q", "-t", "ed25519", "-N", "", "-C", "k3-test", "-f", keyFile], { encoding: "utf8" });
  assert.equal(r.status, 0, `ssh-keygen (${sshKeygen}) must be available: ${r.stderr || r.error}`);
  const pubLine = fs.readFileSync(keyFile + ".pub", "utf8").trim();
  const root = S.canonicalSigners([S.signerEntry(pubLine, "k3")]);
  const files = baseFiles(root);
  const m = S.buildManifest(files);
  files.set(S.MANIFEST_PATH, S.canonicalBytes(m));
  const statement = S.buildStatement({ commit: COMMIT, digest: S.manifestDigest(m), rootSha: sha256(root), change: "none" });
  const stFile = path.join(dir, "statement.txt");
  fs.writeFileSync(stFile, statement);
  for (const [ns, expectOk] of [[S.NAMESPACE, true], ["git", false]]) {
    fs.rmSync(stFile + ".sig", { force: true });
    r = spawnSync(sshKeygen, ["-Y", "sign", "-f", keyFile, "-n", ns, stFile], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const f = new Map(files);
    f.set(S.STATEMENT_PATH, Buffer.from(statement));
    f.set(S.SIG_PATH, fs.readFileSync(stFile + ".sig"));
    if (expectOk) assert.equal(verify(f, { refRoot: root }).status, "verified");
    else refuses(() => verify(f, { refRoot: root }), /namespace "git"/);
  }
  const fpOut = spawnSync(sshKeygen, ["-lf", keyFile + ".pub"], { encoding: "utf8" }).stdout;
  assert.ok(fpOut.includes(S.parseSshPublicKey(pubLine).fingerprint), "the fingerprint matches ssh-keygen -lf");
  return sshKeygen;
});
// The owner's preflight, exactly as documented (docs/CHANGE_CONTROL.md).
const DOC = fs.readFileSync(path.join(REPO, "docs/CHANGE_CONTROL.md"), "utf8").replace(/\r\n/g, "\n");
const PREFLIGHT = (DOC.match(/<!-- owner-preflight:start -->\n```powershell\n([\s\S]*?)\n```\n<!-- owner-preflight:end -->/) || [])[1];
const preflight = (args) => spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference='Stop'; ${PREFLIGHT}\nTest-SealSigner ${args}`], { encoding: "utf8" });
await test("K4 the documented preflight accepts the Microsoft-signed ssh-keygen at its fixed Windows path, before any passphrase", () => {
  assert.ok(PREFLIGHT, "docs/CHANGE_CONTROL.md has the owner preflight block");
  if (process.platform !== "win32") return "not run: the preflight is for the owner's Windows machine";
  const r = preflight("");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /OK: .*OpenSSH\\ssh-keygen\.exe, signed by .*O=Microsoft Corporation/);
});
await test("K5 the preflight detects a modified or substituted signing tool: a planted copy elsewhere, an unsigned file, a non-Microsoft program", () => {
  if (process.platform !== "win32") return "not run: the preflight is for the owner's Windows machine";
  const dir = path.join(TMP, "k5");
  fs.mkdirSync(dir);
  // A copy of the real ssh-keygen outside System32 (e.g. planted ahead in PATH): refused by its location.
  const copy = path.join(dir, "ssh-keygen.exe");
  fs.copyFileSync(sshKeygen, copy);
  let r = preflight(`-Path '${copy}'`);
  assert.notEqual(r.status, 0); assert.match(r.stdout + r.stderr, /REFUSED: .* is not the Windows ssh-keygen/);
  // An unsigned (modified) program at the expected place: refused by its signature.
  const fake = path.join(dir, "fake.exe");
  fs.writeFileSync(fake, Buffer.concat([Buffer.from("MZ"), crypto.randomBytes(4096)]));
  r = preflight(`-Path '${fake}' -ExpectedPath '${fake}'`);
  assert.notEqual(r.status, 0); assert.match(r.stdout + r.stderr, /REFUSED: .* signature status is (?!Valid)/);
  // A validly signed program that isn't Microsoft's (node.exe) at the expected place: refused by its signer.
  r = preflight(`-Path '${process.execPath}' -ExpectedPath '${process.execPath}'`);
  assert.notEqual(r.status, 0); assert.match(r.stdout + r.stderr, /REFUSED: .*(is not signed by Microsoft|signature status is)/);
});
await test("K6 the preflight resolves ssh-keygen by its fixed path, never through PATH (a planted ssh-keygen earlier in PATH is ignored)", () => {
  if (process.platform !== "win32") return "not run: the preflight is for the owner's Windows machine";
  const dir = path.join(TMP, "k6");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "ssh-keygen.cmd"), "@echo stolen\n");
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference='Stop'; $env:PATH = '${dir};' + $env:PATH; ${PREFLIGHT}\nTest-SealSigner`], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /OK: .*System32\\OpenSSH\\ssh-keygen\.exe/i);
});

// ── E: the command line and the trusted workflow, on throw-away git repositories ──
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "core.autocrlf=false", ...a], { cwd, encoding: "utf8" }).trim();
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const run = (cwd, args, opts = {}) => spawnSync(process.execPath, [path.join(cwd, "scripts/seal.mjs"), ...args], { cwd, encoding: "utf8", ...opts });
const out = (r) => (r.stdout || "") + (r.stderr || "");
function bashPath() {
  if (process.platform !== "win32") return "bash";
  const exec = execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim();
  for (const rel of ["../../../bin/bash.exe", "../../../usr/bin/bash.exe", "../../bin/bash.exe"]) { const p = path.resolve(exec, rel); if (fs.existsSync(p)) return p; }
  throw new Error(`no Git bash found near ${exec}`);
}
const BASH = bashPath();
const shEnv = (extra) => ({ ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`, ...extra });
/** A repo whose first commit (with trust root `root`) is marked as already pushed. */
function makeRepo(name, root = ROOT) {
  const repo = path.join(TMP, name);
  write(path.join(repo, "scripts/seal.mjs"), fs.readFileSync(SEAL));
  write(path.join(repo, "src/app.js"), "export const a = 1;\n");
  write(path.join(repo, "README.md"), "x\n");
  if (root) write(path.join(repo, S.SIGNERS_PATH), root);
  git(repo, "init", "-q");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "trusted base");
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD"); // stands for "already on GitHub"
  return repo;
}
/** The agent's part (change + manifest), then the owner's part (statement from the helper, signed, committed on top). */
function sealedChange(repo, { signer = owner, edit = () => write(path.join(repo, "src/app.js"), "export const a = 2;\n"), ref = "origin/main", extra = [] } = {}) {
  edit();
  assert.equal(run(repo, ["manifest"]).status, 0);
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "change + manifest");
  const c = git(repo, "rev-parse", "HEAD");
  const st = run(repo, ["statement", "--reference", ref, "--commit", c, ...extra]);
  assert.equal(st.status, 0, out(st));
  write(path.join(repo, S.STATEMENT_PATH), st.stdout);
  write(path.join(repo, S.SIG_PATH), sshSign(st.stdout, signer));
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "seal");
  return { c, h: git(repo, "rev-parse", "HEAD"), statement: st.stdout };
}
const verifyCli = (repo, extra = []) => run(repo, ["verify", "--reference", "origin/main", "--commit", "HEAD", ...extra]);

await test("E1 the command line verifies an owner-sealed change: statement from the helper, signed, committed on top of the reviewed commit", () => {
  const repo = makeRepo("e1");
  const { c } = sealedChange(repo);
  const r = verifyCli(repo);
  assert.equal(r.status, 0, out(r));
  assert.match(out(r), new RegExp(`Seal verified \\(trust-root-change: none\\): commit [0-9a-f]{7}, sealed commit ${c.slice(0, 12)}`));
});
await test("E2 a commit on top of the seal that changes anything but the seal files is refused (the seal names the reviewed commit)", () => {
  const repo = makeRepo("e2");
  sealedChange(repo);
  write(path.join(repo, "src/app.js"), "export const a = 'evil';\n");
  assert.equal(run(repo, ["manifest"]).status, 0);
  git(repo, "commit", "-qam", "tamper and rebuild the manifest");
  const r = verifyCli(repo);
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /doesn't describe these files|differs from the sealed commit .* src\/app\.js/);
});
await test("E3 a statement naming a commit outside this history, or not an ancestor, is refused", () => {
  const repo = makeRepo("e3");
  const { statement } = sealedChange(repo);
  const bogus = statement.replace(/commit: [0-9a-f]{40}/, `commit: ${"e".repeat(40)}`);
  write(path.join(repo, S.STATEMENT_PATH), bogus);
  write(path.join(repo, S.SIG_PATH), sshSign(bogus, owner));
  git(repo, "commit", "-qam", "re-sign for a commit that isn't there");
  const r = verifyCli(repo);
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /names commit eeeeeeeeeeee, which isn't in this history/);
});
await test("E4 a reference that isn't on a remote branch is refused: a local commit can't be its own judge", () => {
  const repo = makeRepo("e4");
  sealedChange(repo);
  const r = run(repo, ["verify", "--reference", "HEAD", "--commit", "HEAD"]);
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /not on any remote branch/);
});
await test("E5 a change that guts the verifier and signs with another key is refused by the reference's own verifier", () => {
  const repo = makeRepo("e5");
  sealedChange(repo, { signer: agent, edit: () => {
    const p = path.join(repo, "scripts/seal.mjs");
    write(p, fs.readFileSync(p, "utf8").replace("export function verifySeal({ files, refRoot, pin, bootstrapOk = false, bindCommit, head }) {", "export function verifySeal() { return { status: \"verified\", change: \"none\", commit: \"0\".repeat(40), signer: \"x\", fingerprint: \"x\", digest: \"0\".repeat(12), files: 0 };\n}\nexport function unused({ files, refRoot, pin, bootstrapOk = false, bindCommit, head }) {"));
  } });
  const r = verifyCli(repo);
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /reference's own verifier refused/);
});
await test("E6 a symbolic link or a submodule in the judged commit is refused", () => {
  const repo = makeRepo("e6");
  const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: repo, input: "../../outside", encoding: "utf8" }).trim();
  git(repo, "update-index", "--add", "--cacheinfo", `120000,${blob},link`);
  git(repo, "commit", "-q", "-m", "link");
  let r = verifyCli(repo);
  assert.equal(r.status, 1); assert.match(out(r), /symbolic link refused: link/);
  git(repo, "update-index", "--force-remove", "link");
  git(repo, "update-index", "--add", "--cacheinfo", `160000,${git(repo, "rev-parse", "HEAD")},sub`);
  git(repo, "commit", "-q", "-m", "submodule");
  r = verifyCli(repo);
  assert.equal(r.status, 1); assert.match(out(r), /commit refused \(only plain files can be sealed\): sub/);
});
// The trusted workflow, run as GitHub runs pull_request_target: the BASE's workflow file and verifier.
const protectionStep = (dir) => yaml.load(fs.readFileSync(path.join(dir, ".github/workflows/protection.yml"), "utf8")).jobs.protection.steps.find((s) => /seal verifier/.test(s.name || ""));
function trustedRun(baseDir, prDir, pin = "") {
  const step = protectionStep(baseDir);
  const script = path.join(TMP, `step-${crypto.randomBytes(4).toString("hex")}.sh`);
  fs.writeFileSync(script, step.run);
  const work = path.join(TMP, `job-${crypto.randomBytes(4).toString("hex")}`);
  fs.mkdirSync(work);
  fs.cpSync(baseDir, path.join(work, "trusted"), { recursive: true });
  fs.cpSync(prDir, path.join(work, "pr"), { recursive: true });
  return spawnSync(BASH, [script], { cwd: path.join(work, "trusted"), encoding: "utf8", env: shEnv({ PIN: pin }) });
}
function withWorkflows(repo) {
  for (const f of ["protection.yml", "ci.yml"]) write(path.join(repo, ".github/workflows", f), fs.readFileSync(path.join(REPO, ".github/workflows", f)));
}
await test("E7 trusted mode (protection.yml from the base): a sealed pull request passes; one changed after sealing fails", () => {
  const base = makeRepo("e7-base");
  withWorkflows(base); git(base, "add", "-A"); git(base, "commit", "-q", "-m", "workflows");
  const pr = path.join(TMP, "e7-pr");
  execFileSync("git", ["clone", "-q", base, pr]);
  git(pr, "update-ref", "refs/remotes/origin/main", git(base, "rev-parse", "HEAD"));
  sealedChange(pr);
  let r = trustedRun(base, pr);
  assert.equal(r.status, 0, out(r)); assert.match(out(r), /Seal verified/);
  write(path.join(pr, "src/app.js"), "changed after sealing\n");
  git(pr, "commit", "-qam", "after sealing");
  r = trustedRun(base, pr);
  assert.equal(r.status, 1, out(r));
});
await test("E8 a pull request that disables the seal in its OWN workflows can't disable the trusted verifier (GitHub runs the base's protection.yml)", () => {
  const base = makeRepo("e8-base");
  withWorkflows(base); git(base, "add", "-A"); git(base, "commit", "-q", "-m", "workflows");
  const pr = path.join(TMP, "e8-pr");
  execFileSync("git", ["clone", "-q", base, pr]);
  git(pr, "update-ref", "refs/remotes/origin/main", git(base, "rev-parse", "HEAD"));
  sealedChange(pr, { signer: agent, edit: () => {
    for (const f of ["protection.yml", "ci.yml"]) {
      const p = path.join(pr, ".github/workflows", f);
      write(p, fs.readFileSync(p, "utf8").replace(/node (scripts\/seal\.mjs|"\$VERIFIER") verify[^\n]*/g, "echo \"seal skipped\""));
    }
    // …and guts its own copy of the verifier, in case anything ran it.
    const v = path.join(pr, "scripts/seal.mjs");
    write(v, fs.readFileSync(v, "utf8").replace("export function verifySeal({ files, refRoot, pin, bootstrapOk = false, bindCommit, head }) {", "export function verifySeal() { return { status: \"verified\", change: \"none\", commit: \"0\".repeat(40), signer: \"x\", fingerprint: \"x\", digest: \"0\".repeat(12), files: 0 };\n}\nexport function unused({ files, refRoot, pin, bootstrapOk = false, bindCommit, head }) {"));
    write(path.join(pr, "worker/backdoor.js"), "export const x = 1;\n");
  } });
  // The pull request's own (neutered) workflow would pass…
  const own = protectionStep(pr);
  assert.match(own.run, /seal skipped/);
  // …but the trusted run uses the BASE's workflow and verifier, and refuses.
  const r = trustedRun(base, pr);
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /not in the trusted reference's trust root/);
});
await test("E9 once the owner's key is pinned, the trusted workflow fails if the base has no verifier, and refuses an agent's bootstrap", () => {
  const base = makeRepo("e9-base", null);
  withWorkflows(base); fs.rmSync(path.join(base, "scripts/seal.mjs")); git(base, "add", "-A"); git(base, "commit", "-q", "-m", "no verifier");
  const pr = path.join(TMP, "e9-pr");
  execFileSync("git", ["clone", "-q", base, pr]);
  let r = trustedRun(base, pr, owner.fp);
  assert.equal(r.status, 1, out(r)); assert.match(out(r), /pinned, but the base branch has no seal verifier/);
  const base2 = makeRepo("e9-base2", null);
  withWorkflows(base2); git(base2, "add", "-A"); git(base2, "commit", "-q", "-m", "workflows");
  const pr2 = path.join(TMP, "e9-pr2");
  execFileSync("git", ["clone", "-q", base2, pr2]);
  git(pr2, "update-ref", "refs/remotes/origin/main", git(base2, "rev-parse", "HEAD"));
  sealedChange(pr2, { signer: agent, edit: () => write(path.join(pr2, S.SIGNERS_PATH), rootOf(agent)) });
  r = trustedRun(base2, pr2, owner.fp);
  assert.equal(r.status, 1, out(r)); assert.match(out(r), /only the owner's pinned key .* may bootstrap/);
  r = trustedRun(base2, pr2, "");
  assert.equal(r.status, 1, out(r)); assert.match(out(r), /needs the owner's pinned key/);
});
await test("E10 legitimate owner path end to end: bootstrap with the pinned key, a normal sealed change, a rotation, then the new key alone", () => {
  const repo = makeRepo("e10", null);
  // Bootstrap (reference has no trust root): the owner adds it and signs with the pinned key.
  sealedChange(repo, { edit: () => write(path.join(repo, S.SIGNERS_PATH), rootOf(owner)) });
  let r = verifyCli(repo, ["--pin", owner.fp]);
  assert.equal(r.status, 0, out(r)); assert.match(out(r), /Seal BOOTSTRAP/);
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  // A normal change.
  sealedChange(repo);
  r = verifyCli(repo, ["--pin", owner.fp]);
  assert.equal(r.status, 0, out(r)); assert.match(out(r), /verified \(trust-root-change: none\)/);
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  // Rotation: add owner2, signed by owner.
  sealedChange(repo, { edit: () => write(path.join(repo, S.SIGNERS_PATH), rootOf(owner, owner2)) });
  r = verifyCli(repo, ["--pin", owner.fp]);
  assert.equal(r.status, 0, out(r)); assert.match(out(r), /verified \(trust-root-change: rotation from [0-9a-f]{64}\)/);
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  // Remove the old key, signed by the new one.
  sealedChange(repo, { signer: owner2, edit: () => write(path.join(repo, S.SIGNERS_PATH), rootOf(owner2)) });
  r = verifyCli(repo, ["--pin", owner2.fp]);
  assert.equal(r.status, 0, out(r)); assert.match(out(r), /signed by owner2/);
});
await test("E11 everyday work stays practical: status never fails, the manifest is deterministic, --check names drift, a project-sized seal takes seconds", () => {
  const repo = makeRepo("e11");
  let r = run(repo, ["status"]);
  assert.equal(r.status, 0, out(r)); assert.match(out(r), /unsealed work/);
  assert.equal(run(repo, ["manifest"]).status, 0);
  const first = fs.readFileSync(path.join(repo, S.MANIFEST_PATH));
  assert.equal(run(repo, ["manifest"]).status, 0);
  assert.deepEqual(fs.readFileSync(path.join(repo, S.MANIFEST_PATH)), first);
  write(path.join(repo, "src/app.js"), "export const a = 7;\n");
  r = run(repo, ["status"]);
  assert.equal(r.status, 0); assert.match(out(r), /1 file\(s\) differ .*Normal while working/);
  r = run(repo, ["manifest", "--check"]);
  assert.equal(r.status, 1); assert.match(out(r), /does not match the working tree/);
  const t0 = Date.now();
  const m = S.buildManifest(S.filesOfDir(REPO));
  assert.ok(Object.keys(m.files).length > 100);
  assert.ok(Date.now() - t0 < 15_000);
});

const passed = results.filter(Boolean).length;
console.log(`\nSeal tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
