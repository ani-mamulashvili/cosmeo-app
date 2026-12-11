// Cryptographic change control (Phase 6, docs/CHANGE_CONTROL.md): adversarial
// tests for scripts/seal.mjs. Every test tampers with something (a file, the
// manifest, the signature, the trust root, the verifier itself) and expects
// the seal to FAIL CLOSED; a few check that ordinary work stays practical.
//   S1–S9   tampering with files and manifests (library level)
//   S10–S14 signatures, keys and the trust root
//   S15–S16 no trust root yet (bootstrap)
//   S17     line endings and binary files
//   S18     known limitation, recorded: an older signed state still verifies
//   E1–E9   the command line on throw-away git repositories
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
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "cosmeo-seal-test-"));
process.on("exit", () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* best effort */ } });

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(true); console.log("PASS " + name); }
  catch (e) { results.push(false); console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").slice(0, 8).join("\n     ")); }
}
const refuses = (fn, re) => assert.throws(fn, (e) => e instanceof S.SealError && re.test(e.message), `expected a SealError matching ${re}`);

// ── keys and a sealed tree (library level) ──
const key = () => crypto.generateKeyPairSync("ed25519");
const owner = key(), attacker = key();
const trustRootOf = (...pairs) => Buffer.from(JSON.stringify({ format: S.SIGNERS_FORMAT, signers: pairs.map(([k, name]) => S.signerEntry(k.publicKey, name)) }, null, 2));
const ROOT = trustRootOf([owner, "owner"]);
const baseFiles = () => new Map([
  ["src/app.js", Buffer.from("export const a = 1;\n")],
  ["worker/index.js", Buffer.from("export default {};\n")],
  ["docs/x.md", Buffer.from("hello\n")],
  [S.SIGNERS_PATH, ROOT],
]);
/** Seals files: adds the canonical manifest and a signature by `signer`. */
function seal(files, signer = owner, name = "owner") {
  const m = S.buildManifest(files);
  const out = new Map(files);
  out.set(S.MANIFEST_PATH, S.canonicalBytes(m));
  out.set(S.SIG_PATH, Buffer.from(JSON.stringify(S.signManifest(m, signer.privateKey, name))));
  return out;
}
const verify = (files, trustRoot = ROOT, bootstrapOk = false) => S.verifySeal({ files, trustRoot, bootstrapOk });

await test("S1 an untouched sealed tree verifies, signed by the owner", () => {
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
  const old = f.get("worker/index.js");
  const same = Buffer.from(old.toString().replace("{}", "[]"));
  assert.equal(same.length, old.length);
  f.set("worker/index.js", same);
  refuses(() => verify(f), /changed \(1\): worker\/index\.js/);
});

await test("S4 an omitted (deleted) file is refused, by name", () => {
  const f = seal(baseFiles());
  f.delete("docs/x.md");
  refuses(() => verify(f), /missing \(1\): docs\/x\.md/);
});

await test("S5 an extra file that the manifest doesn't list is refused, by name", () => {
  const f = seal(baseFiles());
  f.set("worker/backdoor.js", Buffer.from("x\n"));
  refuses(() => verify(f), /not in the manifest \(1\): worker\/backdoor\.js/);
});

await test("S6 a manifest edited to match a tampered file (without the owner's signature) is refused", () => {
  const f = seal(baseFiles());
  f.set("src/app.js", Buffer.from("export const a = 'evil';\n"));
  const m = JSON.parse(f.get(S.MANIFEST_PATH).toString());
  m.files["src/app.js"] = S.contentHash(f.get("src/app.js"));
  f.set(S.MANIFEST_PATH, S.canonicalBytes(m));
  refuses(() => verify(f), /made for another manifest/);
});

await test("S7 a missing manifest, or a missing signature, is refused", () => {
  const a = seal(baseFiles());
  a.delete(S.MANIFEST_PATH);
  refuses(() => verify(a), /no trust\/manifest\.json/);
  const b = seal(baseFiles());
  b.delete(S.SIG_PATH);
  refuses(() => verify(b), /no trust\/manifest\.sig/);
});

await test("S8 unsafe or invalid manifest entries are refused: traversal, absolute, drive, empty part, backslash, the seal's own files, a bad hash", () => {
  const bad = (p, h = "a".repeat(64)) => {
    const f = seal(baseFiles());
    const m = JSON.parse(f.get(S.MANIFEST_PATH).toString());
    m.files[p] = h;
    return Buffer.from(JSON.stringify({ format: m.format, files: Object.fromEntries(Object.entries(m.files).sort(([x], [y]) => (x < y ? -1 : 1))) }, null, 2) + "\n");
  };
  for (const p of ["../outside.js", "/etc/passwd", "C:x", "a//b", "a\\b", "./a", "a/./b", "a\nb", "a\u007fb"]) refuses(() => S.parseManifest(bad(p)), /unsafe path/);
  refuses(() => S.parseManifest(bad(S.SIG_PATH)), /can't be part of the seal/);
  refuses(() => S.parseManifest(bad("ok.js", "XYZ")), /no valid SHA-256/);
  refuses(() => S.parseManifest(bad("ok.js", "A".repeat(64))), /no valid SHA-256/);
});

await test("S9 a non-canonical manifest is refused: duplicate entry, wrong order, extra field, other format, not JSON", () => {
  const f = seal(baseFiles());
  const text = f.get(S.MANIFEST_PATH).toString();
  // Duplicate key: JSON.parse would keep the last one silently.
  const dup = text.replace(/("docs\/x\.md": "[0-9a-f]{64}",)/, `$1\n    "docs/x.md": "${"0".repeat(64)}",`);
  assert.notEqual(dup, text);
  refuses(() => S.parseManifest(Buffer.from(dup)), /canonical form|no valid/);
  const m = JSON.parse(text);
  const reordered = Buffer.from(JSON.stringify({ format: m.format, files: Object.fromEntries(Object.entries(m.files).reverse()) }, null, 2) + "\n");
  refuses(() => S.parseManifest(reordered), /canonical form/);
  refuses(() => S.parseManifest(Buffer.from(JSON.stringify({ ...m, approvedBy: "me" }))), /unexpected fields/);
  refuses(() => S.parseManifest(Buffer.from(JSON.stringify({ format: "cosmeo-seal-v0", files: m.files }))), /format/);
  refuses(() => S.parseManifest(Buffer.from("{nope")), /not valid JSON/);
});

await test("S10 a manifest signed by a key outside the reference's trust root is refused", () => {
  refuses(() => verify(seal(baseFiles(), attacker, "attacker")), /not in the trusted reference's trust root/);
});

await test("S11 adding one's own key to the change's trust root and signing with it is refused: the REFERENCE's trust root decides", () => {
  const f = baseFiles();
  f.set(S.SIGNERS_PATH, trustRootOf([owner, "owner"], [attacker, "attacker"]));
  refuses(() => verify(seal(f, attacker, "attacker"), ROOT), /not in the trusted reference's trust root/);
});

await test("S12 a tampered signature is refused: flipped bits, the owner's key id claimed for another key's signature", () => {
  const f = seal(baseFiles());
  const s = JSON.parse(f.get(S.SIG_PATH).toString());
  const raw = Buffer.from(s.signature, "base64");
  raw[5] ^= 0x01;
  f.set(S.SIG_PATH, Buffer.from(JSON.stringify({ ...s, signature: raw.toString("base64") })));
  refuses(() => verify(f), /does not verify/);
  const g = seal(baseFiles(), attacker, "attacker");
  const t = JSON.parse(g.get(S.SIG_PATH).toString());
  g.set(S.SIG_PATH, Buffer.from(JSON.stringify({ ...t, keyId: S.keyIdOf(owner.publicKey), signer: "owner" })));
  refuses(() => verify(g), /does not verify with owner's key/);
  const h = seal(baseFiles());
  h.set(S.SIG_PATH, Buffer.from("not json"));
  refuses(() => verify(h), /not valid JSON/);
});

await test("S13 a broken trust root fails closed: no keys, a key id that isn't the key's, a non-Ed25519 key, not JSON", () => {
  const files = seal(baseFiles());
  refuses(() => verify(files, Buffer.from(JSON.stringify({ format: S.SIGNERS_FORMAT, signers: [] }))), /lists no keys/);
  const e = S.signerEntry(owner.publicKey, "owner");
  refuses(() => verify(files, Buffer.from(JSON.stringify({ format: S.SIGNERS_FORMAT, signers: [{ ...e, keyId: "0".repeat(64) }] }))), /has keyId/);
  const ec = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const ecEntry = { name: "ec", keyId: S.keyIdOf(ec.publicKey), publicKey: ec.publicKey.export({ type: "spki", format: "der" }).toString("base64") };
  refuses(() => verify(files, Buffer.from(JSON.stringify({ format: S.SIGNERS_FORMAT, signers: [ecEntry] }))), /not Ed25519/);
  refuses(() => verify(files, Buffer.from("[")), /not valid JSON/);
});

await test("S14 a signature over another, valid manifest (re-used) is refused", () => {
  const a = seal(baseFiles());
  const other = baseFiles();
  other.set("src/app.js", Buffer.from("export const a = 3;\n"));
  const b = seal(other);
  a.set(S.SIG_PATH, b.get(S.SIG_PATH));
  refuses(() => verify(a), /made for another manifest/);
});

await test("S15 a reference without a trust root: refused, unless --bootstrap-ok, which reports NOT ENFORCED", () => {
  const f = baseFiles();
  f.delete(S.SIGNERS_PATH);
  refuses(() => verify(f, null, false), /has no trust root/);
  assert.equal(verify(f, null, true).status, "not-enforced");
});

await test("S16 bootstrap: a change that adds the first trust root must be signed by a key it adds (proof of possession)", () => {
  assert.equal(verify(seal(baseFiles()), null).status, "bootstrap");
  refuses(() => verify(seal(baseFiles(), attacker, "attacker"), null), /not in the trusted reference's trust root/);
});

await test("S17 CRLF and LF text seal the same (Windows and Linux checkouts agree); binary bytes are never rewritten", () => {
  assert.equal(S.contentHash(Buffer.from("a\r\nb\r\n")), S.contentHash(Buffer.from("a\nb\n")));
  assert.notEqual(S.contentHash(Buffer.from([0, 13, 10])), S.contentHash(Buffer.from([0, 10])));
  const f = seal(baseFiles());
  f.set("docs/x.md", Buffer.from("hello\r\n"));
  assert.equal(verify(f).status, "verified");
});

await test("S18 known limitation (recorded, docs/CHANGE_CONTROL.md): a complete OLDER signed state still verifies (no rollback protection)", () => {
  const old = seal(baseFiles());
  const f = baseFiles();
  f.set("src/app.js", Buffer.from("export const a = 9;\n"));
  seal(f); // a newer signed state exists…
  assert.equal(verify(old).status, "verified"); // …and the older one is still accepted
});

// ── the command line, on throw-away git repositories ──
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "core.autocrlf=false", ...a], { cwd, encoding: "utf8" });
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const run = (cwd, args, opts = {}) => spawnSync(process.execPath, [path.join(cwd, "scripts/seal.mjs"), ...args], { cwd, encoding: "utf8", ...opts });
const out = (r) => (r.stdout || "") + (r.stderr || "");
const writeSig = (repo, signer, name = "owner") => {
  const { files } = S.filesOfCommit(repo, "HEAD");
  const m = S.parseManifest(files.get(S.MANIFEST_PATH));
  write(path.join(repo, S.SIG_PATH), JSON.stringify(S.signManifest(m, signer.privateKey, name), null, 2) + "\n");
};
/** A repo whose first commit (with the owner's trust root) is marked as pushed. */
function makeRepo(name, { trustRoot = true } = {}) {
  const repo = path.join(TMP, name);
  write(path.join(repo, "scripts/seal.mjs"), fs.readFileSync(SEAL));
  write(path.join(repo, "src/app.js"), "export const a = 1;\n");
  write(path.join(repo, "README.md"), "x\n");
  if (trustRoot) write(path.join(repo, S.SIGNERS_PATH), ROOT);
  git(repo, "init", "-q");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "trusted base");
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD"); // stands for "already on GitHub"
  return repo;
}
/** Commits a change, its manifest and the owner's (or another) signature. */
function sealedChange(repo, signer = owner) {
  write(path.join(repo, "src/app.js"), "export const a = 2;\n");
  assert.equal(run(repo, ["manifest"]).status, 0);
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "change + manifest");
  writeSig(repo, signer);
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "signature");
}

await test("E1 the command line verifies an owner-sealed commit against the pushed reference, read from git objects", () => {
  const repo = makeRepo("e1");
  sealedChange(repo);
  write(path.join(repo, "src/app.js"), "working-tree edits don't matter for --commit\n");
  const r = run(repo, ["verify", "--reference", "origin/main", "--commit", "HEAD"]);
  assert.equal(r.status, 0, out(r));
  assert.match(out(r), /Seal verified: commit [0-9a-f]{7}, 4 files match/);
});

await test("E2 the command line fails closed (exit 1) on a file changed after sealing, and on an attacker's signature", () => {
  const repo = makeRepo("e2");
  sealedChange(repo);
  write(path.join(repo, "src/app.js"), "export const a = 'evil';\n");
  git(repo, "commit", "-qam", "tamper");
  let r = run(repo, ["verify", "--reference", "origin/main", "--commit", "HEAD"]);
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /SEAL FAILED: 1 file\(s\) don't match.*\n.*changed \(1\): src\/app\.js/);
  const repo2 = makeRepo("e2b");
  sealedChange(repo2, attacker);
  r = run(repo2, ["verify", "--reference", "origin/main", "--commit", "HEAD"]);
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /not in the trusted reference's trust root/);
});

await test("E3 a reference that isn't on a remote branch is refused: a local commit can't be its own judge", () => {
  const repo = makeRepo("e3");
  sealedChange(repo);
  const r = run(repo, ["verify", "--reference", "HEAD", "--commit", "HEAD"]);
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /not on any remote branch/);
});

await test("E4 a change that weakens the verifier itself is still refused: the reference's own copy runs (CI) and judges it", () => {
  const repo = makeRepo("e4");
  // The attacker: guts verifySeal in the change's copy, tampers a file and signs with their own key.
  const p = path.join(repo, "scripts/seal.mjs");
  const src = fs.readFileSync(p, "utf8");
  const gutted = src.replace("export function verifySeal({ files, trustRoot, bootstrapOk = false }) {", "export function verifySeal() { return { status: \"verified\", files: 0, signer: \"anyone\", keyId: \"0\".repeat(16), digest: \"0\".repeat(12) };\n}\nexport function verifySealOriginal({ files, trustRoot, bootstrapOk = false }) {");
  assert.notEqual(gutted, src);
  write(p, gutted);
  sealedChange(repo, attacker);
  const r = run(repo, ["verify", "--reference", "origin/main", "--commit", "HEAD"]);
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /reference's own verifier refused/);
  // As in CI and protection.yml: the reference's copy judges directly.
  const ref = path.join(TMP, "e4-ref-seal.mjs");
  fs.writeFileSync(ref, git(repo, "show", "origin/main:scripts/seal.mjs"));
  const r2 = spawnSync(process.execPath, [ref, "verify", "--reference", "origin/main", "--commit", "HEAD"], { cwd: repo, encoding: "utf8" });
  assert.equal(r2.status, 1, out(r2));
  assert.match(out(r2), /not in the trusted reference's trust root/);
});

await test("E5 trusted mode (as .github/workflows/protection.yml): the base checkout's verifier judges the change's folder", () => {
  const base = makeRepo("e5-base");
  const pr = makeRepo("e5-pr");
  sealedChange(pr);
  let r = spawnSync(process.execPath, [path.join(base, "scripts/seal.mjs"), "verify", "--reference-dir", base, "--dir", pr], { cwd: base, encoding: "utf8" });
  assert.equal(r.status, 0, out(r));
  write(path.join(pr, "README.md"), "edited after sealing\n");
  r = spawnSync(process.execPath, [path.join(base, "scripts/seal.mjs"), "verify", "--reference-dir", base, "--dir", pr], { cwd: base, encoding: "utf8" });
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /changed \(1\): README\.md/);
});

await test("E6 a symbolic link or a submodule in the sealed commit is refused", () => {
  const repo = makeRepo("e6");
  const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: repo, input: "../../outside", encoding: "utf8" }).trim();
  git(repo, "update-index", "--add", "--cacheinfo", `120000,${blob},link`);
  git(repo, "commit", "-q", "-m", "link");
  let r = run(repo, ["verify", "--reference", "origin/main", "--commit", "HEAD"]);
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /symbolic link refused: link/);
  const head = git(repo, "rev-parse", "HEAD").trim();
  git(repo, "update-index", "--force-remove", "link");
  git(repo, "update-index", "--add", "--cacheinfo", `160000,${head},sub`);
  git(repo, "commit", "-q", "-m", "submodule");
  r = run(repo, ["verify", "--reference", "origin/main", "--commit", "HEAD"]);
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /commit refused \(only plain files can be sealed\): sub/);
});

await test("E7 owner-only steps refuse an agent: sign and keygen need a real terminal; sign refuses an unprotected key; keygen refuses a key inside the repo", () => {
  const repo = makeRepo("e7");
  write(path.join(repo, "src/app.js"), "export const a = 5;\n");
  assert.equal(run(repo, ["manifest"]).status, 0);
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "manifest");
  const plain = path.join(TMP, "e7-plain.pem");
  fs.writeFileSync(plain, attacker.privateKey.export({ type: "pkcs8", format: "pem" }));
  let r = run(repo, ["sign", "--key", plain], { input: "" });
  assert.notEqual(r.status, 0);
  assert.match(out(r), /not passphrase-protected/);
  const enc = path.join(TMP, "e7-enc.pem");
  fs.writeFileSync(enc, attacker.privateKey.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: "a-long-test-passphrase" }));
  r = run(repo, ["sign", "--key", enc], { input: "a-long-test-passphrase\n" });
  assert.notEqual(r.status, 0);
  assert.match(out(r), /needs an interactive terminal/);
  assert.equal(fs.existsSync(path.join(repo, S.SIG_PATH)), false, "no signature was written");
  r = run(repo, ["keygen", "--out", path.join(repo, "my.key")], { input: "" });
  assert.notEqual(r.status, 0);
  assert.match(out(r), /must be stored OUTSIDE the repository/);
  r = run(repo, ["keygen", "--out", path.join(TMP, "e7-new.key")], { input: "a-long-test-passphrase\n" });
  assert.notEqual(r.status, 0);
  assert.match(out(r), /needs an interactive terminal/);
  assert.equal(fs.existsSync(path.join(TMP, "e7-new.key")), false);
});

await test("E8 sign refuses a stale manifest or uncommitted changes: the owner can't seal something other than what is committed", () => {
  const repo = makeRepo("e8");
  assert.equal(run(repo, ["manifest"]).status, 0);
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "manifest");
  write(path.join(repo, "src/app.js"), "export const a = 6;\n");
  const enc = path.join(TMP, "e8.pem");
  fs.writeFileSync(enc, owner.privateKey.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: "a-long-test-passphrase" }));
  let r = run(repo, ["sign", "--key", enc], { input: "" });
  assert.equal(r.status, 2, out(r));
  assert.match(out(r), /uncommitted changes/);
  git(repo, "commit", "-qam", "change without a new manifest");
  r = run(repo, ["sign", "--key", enc], { input: "" });
  assert.equal(r.status, 1, out(r));
  assert.match(out(r), /does not match commit/);
});

await test("E9 everyday work stays practical: status never fails, the manifest is deterministic, --check names drift, and sealing this whole project takes seconds", () => {
  const repo = makeRepo("e9");
  let r = run(repo, ["status"]);
  assert.equal(r.status, 0, out(r));
  assert.match(out(r), /no trust\/manifest\.json in this tree \(unsealed work/);
  assert.equal(run(repo, ["manifest"]).status, 0);
  const first = fs.readFileSync(path.join(repo, S.MANIFEST_PATH));
  assert.equal(run(repo, ["manifest"]).status, 0);
  assert.deepEqual(fs.readFileSync(path.join(repo, S.MANIFEST_PATH)), first, "same tree, same bytes");
  write(path.join(repo, "src/app.js"), "export const a = 7;\n");
  r = run(repo, ["status"]);
  assert.equal(r.status, 0, out(r));
  assert.match(out(r), /1 file\(s\) differ .*1 changed, 0 missing, 0 new.*Normal while working/);
  r = run(repo, ["manifest", "--check"]);
  assert.equal(r.status, 1);
  assert.match(out(r), /does not match the working tree/);
  const t0 = Date.now();
  const m = S.buildManifest(S.filesOfDir(REPO));
  const ms = Date.now() - t0;
  assert.ok(Object.keys(m.files).length > 100, "the project's own files were read");
  assert.ok(ms < 15_000, `sealing the project took ${ms} ms`);
  // A non-promotion branch needs no signature: with no trust root on the reference, verify reports and passes.
  const pre = makeRepo("e9-pre", { trustRoot: false });
  r = run(pre, ["verify", "--reference", "origin/main", "--commit", "HEAD", "--bootstrap-ok"]);
  assert.equal(r.status, 0, out(r));
  assert.match(out(r), /NOT ENFORCED/);
});

const passed = results.filter(Boolean).length;
console.log(`\nSeal tests: ${passed} passed, ${results.length - passed} failed (of ${results.length})`);
process.exit(passed === results.length ? 0 : 1);
