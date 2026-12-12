// Cryptographic change control (Phase 6 / 6.1 / 6.2, docs/CHANGE_CONTROL.md).
//
// A SEAL is the owner's OpenSSH signature over a short STATEMENT that names
// the exact commit the owner reviewed, the SHA-256 manifest of its files, and
// the SHA-256 of its trust root:
//
//     cosmeo-seal-v3
//     commit: <the reviewed commit>
//     manifest-sha256: <SHA-256 of trust/manifest.json, which lists every tracked file's SHA-256>
//     trust-root-sha256: <SHA-256 of trust/allowed_signers.json>
//     trust-root-change: none | bootstrap | rotation from <old> | recovery from <old>
//     workflows: unchanged | changed <SHA-256 of the .github/ files>
//
// The last line makes any change to .github/ (the CI and trusted workflows)
// something the owner signs explicitly. The sealed commit must CONTAIN the
// trusted reference (be a descendant of it): an older sealed state can't be
// promoted again (no rollback).
//
// The owner signs it with the operating system's ssh-keygen (never with code
// from this repository), so this file never sees a private key or a
// passphrase. A lying copy of this file can only make verification fail.
//
// Who is trusted is decided OUTSIDE the change being judged:
//   - the trust root (trust/allowed_signers.json) of the TRUSTED REFERENCE
//     (a commit already on GitHub: the pull request's base);
//   - the owner's PIN: the fingerprint of the owner's key, kept in the GitHub
//     repository variable SEAL_OWNER_KEY (only an admin can set it). Only
//     the pinned key can bootstrap or recover a trust root, and once the pin
//     is set a branch can't fall back to "not enforced".
// The reference's own copy of this verifier judges the change.
//
//   node scripts/seal.mjs status                 how the tree differs from trust/manifest.json (never fails)
//   node scripts/seal.mjs manifest [--check]     write (or compare) trust/manifest.json for the working tree
//   node scripts/seal.mjs statement --commit <rev> --reference <rev>   print the statement to sign
//   node scripts/seal.mjs verify --reference <rev> --commit <rev> [--pin <fingerprint>] [--bootstrap-ok]
//   node scripts/seal.mjs verify --reference-dir <dir> --repo-dir <dir> [--pin <fingerprint>] [--bootstrap-ok]
//   node scripts/seal.mjs signer-entry --name <who> --public-key <file.pub>   a trust-root entry
//
// verify FAILS CLOSED (exit 1) on anything it can't prove; exit 2 = usage or
// setup problem (also a failure). Hashing: SHA-256 of a file's bytes; text
// (no NUL byte) is compared with CRLF read as LF.
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const FORMAT = "cosmeo-seal-v1"; // the manifest's format
export const STATEMENT_FORMAT = "cosmeo-seal-v3";
export const SIGNERS_FORMAT = "cosmeo-seal-signers-v2";
export const NAMESPACE = "cosmeo-seal"; // ssh-keygen -n
export const MANIFEST_PATH = "trust/manifest.json";
export const STATEMENT_PATH = "trust/seal-statement.txt";
export const SIG_PATH = "trust/seal-statement.txt.sig";
export const SIGNERS_PATH = "trust/allowed_signers.json";
/** Files outside the manifest: the manifest itself, the statement and its signature. */
export const EXCLUDED = new Set([MANIFEST_PATH, STATEMENT_PATH, SIG_PATH]);
/** The only files a sealing commit may add on top of the commit it seals. */
export const SEAL_FILES = new Set([STATEMENT_PATH, SIG_PATH]);
export const PIN_RE = /^SHA256:[A-Za-z0-9+/]{43}$/;

/** Any reason to refuse. verify turns it into exit code 1 (fail closed). */
export class SealError extends Error {}

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

/** Text (no NUL byte) is compared with CRLF read as LF; binary as it is. */
export function normalize(buf) {
  if (buf.includes(0)) return buf;
  return Buffer.from(buf.toString("latin1").replace(/\r\n/g, "\n"), "latin1");
}
export const contentHash = (buf) => sha256(normalize(buf));

/** A repository-relative path: forward slashes, no "..", ".", empty or absolute parts. */
export function checkPath(p) {
  if (typeof p !== "string" || !p || p.length > 4096) throw new SealError(`unsafe path in the manifest: ${JSON.stringify(p)}`);
  const control = [...p].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
  if (p.includes("\\") || p.startsWith("/") || /^[A-Za-z]:/.test(p) || control) throw new SealError(`unsafe path in the manifest: ${JSON.stringify(p)}`);
  for (const part of p.split("/")) if (part === "" || part === "." || part === "..") throw new SealError(`unsafe path in the manifest: ${JSON.stringify(p)}`);
  return p;
}

// ── manifests ────────────────────────────────────────────────────────────────

/** files: Map(path → Buffer). Returns the manifest object (sorted, canonical). */
export function buildManifest(files) {
  const out = {};
  for (const p of [...files.keys()].sort()) {
    if (EXCLUDED.has(p)) continue;
    out[checkPath(p)] = contentHash(files.get(p));
  }
  return { format: FORMAT, files: out };
}

/** The one byte form a manifest may have (LF line ends, sorted, 2-space JSON). */
export function canonicalBytes(manifest) {
  const files = {};
  for (const p of Object.keys(manifest.files).sort()) files[p] = manifest.files[p];
  return Buffer.from(JSON.stringify({ format: manifest.format, files }, null, 2) + "\n", "utf8");
}

/** Parses and validates a manifest; refuses anything but the canonical form. */
export function parseManifest(buf) {
  if (!buf) throw new SealError(`no ${MANIFEST_PATH}: nothing is sealed`);
  const text = normalize(Buffer.from(buf)).toString("utf8");
  let m;
  try { m = JSON.parse(text); } catch { throw new SealError(`${MANIFEST_PATH} is not valid JSON`); }
  if (!m || typeof m !== "object" || Array.isArray(m)) throw new SealError(`${MANIFEST_PATH} is not a manifest`);
  const keys = Object.keys(m).sort().join(",");
  if (keys !== "files,format") throw new SealError(`${MANIFEST_PATH} has unexpected fields (${keys})`);
  if (m.format !== FORMAT) throw new SealError(`${MANIFEST_PATH} has format ${JSON.stringify(m.format)}, expected ${FORMAT}`);
  if (!m.files || typeof m.files !== "object" || Array.isArray(m.files)) throw new SealError(`${MANIFEST_PATH} has no file list`);
  for (const [p, h] of Object.entries(m.files)) {
    checkPath(p);
    if (EXCLUDED.has(p)) throw new SealError(`${MANIFEST_PATH} lists ${p}, which can't be part of the seal`);
    if (typeof h !== "string" || !/^[0-9a-f]{64}$/.test(h)) throw new SealError(`${MANIFEST_PATH}: ${p} has no valid SHA-256`);
  }
  // JSON.parse keeps only the last of two equal keys; the canonical-form check
  // below also refuses duplicates, reordering and anything else non-canonical.
  if (!canonicalBytes(m).equals(Buffer.from(text, "utf8"))) throw new SealError(`${MANIFEST_PATH} is not in canonical form (rebuild it with: node scripts/seal.mjs manifest)`);
  return m;
}

export const manifestDigest = (manifest) => sha256(canonicalBytes(manifest));

/** SHA-256 over the paths and contents of every file under .github/ (the workflows). */
export function workflowsDigest(files) {
  const lines = [...files.keys()].filter((p) => p.startsWith(".github/")).sort().map((p) => `${p}\t${contentHash(files.get(p))}\n`);
  return sha256(Buffer.from(lines.join(""), "utf8"));
}
/** The workflows line for files, judged against the reference's .github/ digest. */
export const workflowsLine = (files, refWorkflows) => { const d = workflowsDigest(files); return d === refWorkflows ? "unchanged" : `changed ${d}`; };

/** Lists every difference between files (Map path → Buffer) and the manifest. */
export function differences(files, manifest) {
  const changed = [], missing = [], extra = [];
  for (const [p, h] of Object.entries(manifest.files)) {
    if (!files.has(p)) missing.push(p);
    else if (contentHash(files.get(p)) !== h) changed.push(p);
  }
  for (const p of files.keys()) if (!EXCLUDED.has(p) && !(p in manifest.files)) extra.push(p);
  return { changed, missing, extra };
}

// ── OpenSSH keys and signatures (ssh-keygen -Y sign), verified here ──────────

function sshString(buf, at) {
  if (at + 4 > buf.length) throw new SealError("truncated SSH data");
  const n = buf.readUInt32BE(at);
  if (at + 4 + n > buf.length) throw new SealError("truncated SSH data");
  return { value: buf.subarray(at + 4, at + 4 + n), next: at + 4 + n };
}
const sshEncode = (b) => { const len = Buffer.alloc(4); len.writeUInt32BE(b.length); return Buffer.concat([len, Buffer.from(b)]); };

/** OpenSSH fingerprint of a public-key blob, as `ssh-keygen -lf` prints it. */
export const fingerprintOf = (blob) => "SHA256:" + crypto.createHash("sha256").update(blob).digest("base64").replace(/=+$/, "");

/** Parses "ssh-ed25519 AAAA… [comment]" → { blob, key (KeyObject), fingerprint }. Only Ed25519. */
export function parseSshPublicKey(line) {
  const parts = String(line || "").trim().split(/\s+/);
  if (parts[0] !== "ssh-ed25519" || !parts[1]) throw new SealError(`not an ssh-ed25519 public key: ${JSON.stringify(String(line).slice(0, 40))}`);
  const blob = Buffer.from(parts[1], "base64");
  const t = sshString(blob, 0);
  const k = sshString(blob, t.next);
  if (t.value.toString() !== "ssh-ed25519" || k.value.length !== 32 || k.next !== blob.length) throw new SealError("malformed ssh-ed25519 public key");
  const key = crypto.createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: k.value.toString("base64url") }, format: "jwk" });
  return { blob, key, fingerprint: fingerprintOf(blob) };
}

/** The bytes ssh-keygen -Y sign signs (the SSHSIG "signed data"). */
export function sshsigSignedData(message, namespace, hashAlg = "sha512") {
  const h = crypto.createHash(hashAlg).update(message).digest();
  return Buffer.concat([Buffer.from("SSHSIG"), sshEncode(Buffer.from(namespace)), sshEncode(Buffer.alloc(0)), sshEncode(Buffer.from(hashAlg)), sshEncode(h)]);
}

/** Verifies an armored SSH signature; returns the signer's fingerprint, or throws. */
export function verifySshSignature(message, armored, namespace) {
  const text = normalize(Buffer.from(armored)).toString("utf8").trim();
  const m = text.match(/^-----BEGIN SSH SIGNATURE-----\n([A-Za-z0-9+/=\n]+)\n-----END SSH SIGNATURE-----$/);
  if (!m) throw new SealError(`${SIG_PATH} is not an SSH signature (ssh-keygen -Y sign)`);
  const blob = Buffer.from(m[1].replace(/\n/g, ""), "base64");
  if (blob.length < 10 || blob.subarray(0, 6).toString() !== "SSHSIG" || blob.readUInt32BE(6) !== 1) throw new SealError(`${SIG_PATH}: not an SSHSIG version 1 signature`);
  const pub = sshString(blob, 10);
  const ns = sshString(blob, pub.next);
  const reserved = sshString(blob, ns.next);
  const alg = sshString(blob, reserved.next);
  const sig = sshString(blob, alg.next);
  if (sig.next !== blob.length) throw new SealError(`${SIG_PATH}: trailing data in the signature`);
  if (ns.value.toString() !== namespace) throw new SealError(`${SIG_PATH} was made for namespace ${JSON.stringify(ns.value.toString())}, not ${JSON.stringify(namespace)} (sign with: ssh-keygen -Y sign -n ${namespace})`);
  const hashAlg = alg.value.toString();
  if (hashAlg !== "sha512" && hashAlg !== "sha256") throw new SealError(`${SIG_PATH}: unsupported hash ${hashAlg}`);
  const sigType = sshString(sig.value, 0);
  const sigBytes = sshString(sig.value, sigType.next);
  if (sigType.value.toString() !== "ssh-ed25519" || sigBytes.value.length !== 64) throw new SealError(`${SIG_PATH}: only ssh-ed25519 signatures are accepted`);
  const t = sshString(pub.value, 0);
  const k = sshString(pub.value, t.next);
  if (t.value.toString() !== "ssh-ed25519" || k.value.length !== 32) throw new SealError(`${SIG_PATH}: only ssh-ed25519 keys are accepted`);
  const key = crypto.createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: k.value.toString("base64url") }, format: "jwk" });
  let ok = false;
  try { ok = crypto.verify(null, sshsigSignedData(message, namespace, hashAlg), key, sigBytes.value); } catch { ok = false; }
  if (!ok) throw new SealError(`${SIG_PATH}: the signature does not verify (wrong key, or the statement was changed after signing)`);
  return fingerprintOf(pub.value);
}

// ── the trust root ───────────────────────────────────────────────────────────

/** The one byte form a trust root may have. */
export function canonicalSigners(signers) {
  return Buffer.from(JSON.stringify({ format: SIGNERS_FORMAT, signers: signers.map((s) => ({ name: s.name, fingerprint: s.fingerprint, publicKey: s.publicKey })) }, null, 2) + "\n", "utf8");
}

/** Parses a trust root into { sha, byFingerprint: Map(fp → { name }) }; refuses anything doubtful. */
export function parseSigners(buf, where) {
  const text = normalize(Buffer.from(buf)).toString("utf8");
  let j;
  try { j = JSON.parse(text); } catch { throw new SealError(`${where}: the trust root is not valid JSON`); }
  if (!j || j.format !== SIGNERS_FORMAT || !Array.isArray(j.signers)) throw new SealError(`${where}: the trust root has format ${JSON.stringify(j && j.format)}, expected ${SIGNERS_FORMAT}`);
  if (!j.signers.length) throw new SealError(`${where}: the trust root lists no keys, so nothing can be verified`);
  const byFingerprint = new Map();
  for (const s of j.signers) {
    if (!s || typeof s.name !== "string" || !s.name.trim()) throw new SealError(`${where}: a trust-root entry has no name`);
    const k = parseSshPublicKey(s.publicKey);
    if (s.fingerprint !== k.fingerprint) throw new SealError(`${where}: key ${JSON.stringify(s.name)} says fingerprint ${s.fingerprint}, but its key's fingerprint is ${k.fingerprint}`);
    if (byFingerprint.has(k.fingerprint)) throw new SealError(`${where}: key ${k.fingerprint} is listed twice`);
    byFingerprint.set(k.fingerprint, { name: s.name });
  }
  if (!canonicalSigners(j.signers).equals(Buffer.from(text, "utf8"))) throw new SealError(`${where}: the trust root is not in canonical form`);
  return { sha: sha256(Buffer.from(text, "utf8")), byFingerprint };
}

/** A trust-root entry for an OpenSSH public key line. */
export function signerEntry(publicKeyLine, name) {
  const k = parseSshPublicKey(publicKeyLine);
  const parts = String(publicKeyLine).trim().split(/\s+/);
  return { name, fingerprint: k.fingerprint, publicKey: `${parts[0]} ${parts[1]}` };
}

// ── statements ───────────────────────────────────────────────────────────────

/** Builds the exact statement text the owner signs. */
export function buildStatement({ commit, digest, rootSha, change, workflows }) {
  return `${STATEMENT_FORMAT}\ncommit: ${commit}\nmanifest-sha256: ${digest}\ntrust-root-sha256: ${rootSha}\ntrust-root-change: ${change}\nworkflows: ${workflows}\n`;
}

/** Reads the commit a statement names (the rest is checked by rebuilding it exactly). */
export function statementCommit(buf) {
  if (!buf) throw new SealError(`no ${STATEMENT_PATH}: this change is not sealed`);
  const lines = normalize(Buffer.from(buf)).toString("utf8").split("\n");
  if (lines[0] !== STATEMENT_FORMAT) throw new SealError(`${STATEMENT_PATH} does not start with ${STATEMENT_FORMAT}`);
  const m = /^commit: ([0-9a-f]{40})$/.exec(lines[1] || "");
  if (!m) throw new SealError(`${STATEMENT_PATH} names no commit`);
  return m[1];
}

/**
 * The whole check, on files already read.
 *   files      Map(path → Buffer) of the commit being judged
 *   refRoot    raw trust root of the TRUSTED REFERENCE (null = it has none)
 *   pin        the owner's pinned key fingerprint from the trusted context ("" / null = none)
 *   refWorkflows SHA-256 of the reference's .github/ files (workflowsDigest)
 *   bindCommit (commit) → throws unless the judged commit is that commit plus only the seal
 *              files, AND that commit contains the trusted reference (no rollback)
 * Returns { status: "verified" | "bootstrap" | "not-enforced", ... }.
 */
export function verifySeal({ files, refRoot, refWorkflows, pin, bootstrapOk = false, bindCommit, head }) {
  if (typeof refWorkflows !== "string" || !/^[0-9a-f]{64}$/.test(refWorkflows)) throw new SealError("internal: the reference's workflows digest is missing");
  if (pin && !PIN_RE.test(pin)) throw new SealError(`the pinned owner key ${JSON.stringify(pin)} is not an OpenSSH SHA256 fingerprint`);
  const targetRootBuf = files.get(SIGNERS_PATH) || null;
  const ref = refRoot ? parseSigners(refRoot, "reference") : null;
  if (!ref && !targetRootBuf) {
    if (pin) throw new SealError("the owner's key is pinned (SEAL_OWNER_KEY), so this branch must carry the trust root: an unsealed promotion is no longer allowed. Bootstrap it with the pinned key (docs/CHANGE_CONTROL.md).");
    if (bootstrapOk) return { status: "not-enforced" };
    throw new SealError("the reference has no trust root (trust/allowed_signers.json), so nothing can be verified");
  }
  if (ref && !targetRootBuf) throw new SealError("this change removes the trust root (trust/allowed_signers.json); that is never allowed. To replace a lost key, use the recovery procedure (docs/CHANGE_CONTROL.md).");
  const target = parseSigners(targetRootBuf, "this change");

  // Which trust-root change this is, and so which statement line and signer are acceptable.
  let allowed;
  if (!ref) allowed = { bootstrap: "pin" };
  else if (target.sha === ref.sha) allowed = { none: "reference" };
  else allowed = { [`rotation from ${ref.sha}`]: "reference", [`recovery from ${ref.sha}`]: "pin" };

  // Before anything else that needs a signature: is the manifest right for these files?
  const manifest = parseManifest(files.get(MANIFEST_PATH) || null);
  for (const p of files.keys()) checkPath(p);
  const d = differences(files, manifest);
  const n = d.changed.length + d.missing.length + d.extra.length;
  if (n) {
    const show = (label, list) => (list.length ? `\n  ${label} (${list.length}): ${list.slice(0, 20).join(", ")}${list.length > 20 ? ", …" : ""}` : "");
    throw new SealError(`${n} file(s) don't match ${MANIFEST_PATH}:${show("changed", d.changed)}${show("missing", d.missing)}${show("not in the manifest", d.extra)}`);
  }
  const digest = manifestDigest(manifest);
  const workflows = workflowsLine(files, refWorkflows);
  const unsigned = (why) => {
    const change = Object.keys(allowed)[0];
    const example = buildStatement({ commit: head || "<this commit>", digest, rootSha: target.sha, change, workflows });
    return new SealError(`${why}\nTo seal commit ${head || "<this commit>"}, the owner signs exactly this statement (ssh-keygen -Y sign -n ${NAMESPACE}):\n${example}`);
  };

  const statementBuf = files.get(STATEMENT_PATH) || null;
  if (!statementBuf) throw unsigned(`no ${STATEMENT_PATH}: this change is not sealed`);
  const commit = statementCommit(statementBuf);
  const text = normalize(Buffer.from(statementBuf)).toString("utf8");
  const change = (text.split("\n")[4] || "").replace(/^trust-root-change: /, "");
  if (!Object.prototype.hasOwnProperty.call(allowed, change)) {
    const want = Object.keys(allowed).map((c) => `"trust-root-change: ${c}"`).join(" or ");
    throw new SealError(`${STATEMENT_PATH} says "trust-root-change: ${change}", but this change needs ${want} (the trust root ${ref ? (target.sha === ref.sha ? "is unchanged" : "changes") : "is new"})`);
  }
  const expected = buildStatement({ commit, digest, rootSha: target.sha, change, workflows });
  if (text !== expected) {
    const a = text.split("\n"), b = expected.split("\n");
    const i = b.findIndex((line, k) => a[k] !== line);
    throw new SealError(`${STATEMENT_PATH} doesn't describe these files: line ${i + 1} is ${JSON.stringify(a[i] ?? "")}, expected ${JSON.stringify(b[i])}`);
  }
  const sigBuf = files.get(SIG_PATH) || null;
  if (!sigBuf) throw unsigned(`no ${SIG_PATH}: the statement is not signed`);
  const fp = verifySshSignature(Buffer.from(expected, "utf8"), sigBuf, NAMESPACE);

  let signer;
  if (allowed[change] === "reference") {
    signer = ref.byFingerprint.get(fp);
    if (!signer) throw new SealError(`the statement is signed by key ${fp}, which is not in the trusted reference's trust root`);
  } else {
    if (!pin) throw new SealError(`"trust-root-change: ${change}" needs the owner's pinned key (repository variable SEAL_OWNER_KEY, read by the trusted workflow), and none is set`);
    if (fp !== pin) throw new SealError(`the statement is signed by key ${fp}, but only the owner's pinned key ${pin} may ${change.startsWith("recovery") ? "recover" : "bootstrap"} the trust root`);
    signer = target.byFingerprint.get(fp);
    if (!signer) throw new SealError(`the pinned key ${pin} is not in this change's trust root`);
  }
  if (typeof bindCommit !== "function") throw new SealError("internal: no commit binding");
  bindCommit(commit);
  return { status: change === "bootstrap" ? "bootstrap" : "verified", change, workflows, commit, signer: signer.name, fingerprint: fp, digest, files: Object.keys(manifest.files).length };
}

// ── reading trees (never through links) ──────────────────────────────────────

const git = (cwd, args, opts = {}) => execFileSync("git", args, { cwd, maxBuffer: 1024 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"], ...opts });

/** Every file of a commit, read from git's own objects (not the working tree). */
export function filesOfCommit(repo, rev) {
  let sha;
  try { sha = git(repo, ["rev-parse", "--verify", `${rev}^{commit}`]).toString().trim(); } catch { throw new SealError(`"${rev}" is not a commit here`); }
  const entries = git(repo, ["ls-tree", "-r", "-z", "--full-tree", sha]).toString("utf8").split("\0").filter(Boolean).map((line) => {
    const [meta, p] = line.split("\t");
    const [mode, type, oid] = meta.split(" ");
    return { mode, type, oid, p };
  });
  for (const e of entries) {
    if (e.mode === "120000") throw new SealError(`symbolic link refused: ${e.p}`);
    if (e.type !== "blob") throw new SealError(`${e.type} refused (only plain files can be sealed): ${e.p}`);
  }
  const files = new Map();
  if (!entries.length) return { sha, files };
  const out = git(repo, ["cat-file", "--batch"], { input: entries.map((e) => e.oid).join("\n") + "\n" });
  let at = 0;
  for (const e of entries) {
    const nl = out.indexOf(10, at);
    const [oid, type, size] = out.subarray(at, nl).toString().split(" ");
    if (oid !== e.oid || type !== "blob") throw new SealError(`could not read ${e.p} from git`);
    const start = nl + 1, end = start + Number(size);
    files.set(e.p, out.subarray(start, end));
    at = end + 1;
  }
  return { sha, files };
}

/**
 * Every file of a checkout that a commit would contain, as it is on disk:
 * tracked files plus new, not-ignored ones (a deleted file is simply absent).
 */
export function filesOfDir(dir) {
  const list = [...new Set(git(dir, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).toString("utf8").split("\0").filter(Boolean))];
  const files = new Map();
  for (const p of list) {
    const full = path.join(dir, p);
    let st;
    try { st = fs.lstatSync(full); } catch { continue; }
    if (st.isSymbolicLink()) throw new SealError(`symbolic link refused: ${p}`);
    if (!st.isFile()) throw new SealError(`not a plain file: ${p}`);
    files.set(p, fs.readFileSync(full));
  }
  return files;
}

/**
 * The judged commit must be the sealed commit itself, or that commit plus
 * ONLY the statement and its signature (the owner adds them on top). And the
 * sealed commit must contain the trusted reference: an older sealed state
 * (not a descendant of the reference) can't be promoted again.
 */
export function commitBinding(repo, head, reference) {
  if (!/^[0-9a-f]{40}$/.test(String(reference || ""))) throw new SealError("internal: no trusted reference commit for the commit binding");
  return (commit) => {
    let c;
    try { c = git(repo, ["rev-parse", "--verify", `${commit}^{commit}`]).toString().trim(); } catch { throw new SealError(`the statement names commit ${commit.slice(0, 12)}, which isn't in this history`); }
    const hasRef = spawnSync("git", ["cat-file", "-e", `${reference}^{commit}`], { cwd: repo });
    if (hasRef.status !== 0) throw new SealError(`the trusted reference ${reference.slice(0, 12)} isn't in this history: bring the change up to date with its base, then re-seal`);
    const fresh = spawnSync("git", ["merge-base", "--is-ancestor", reference, c], { cwd: repo });
    if (fresh.status !== 0) throw new SealError(`the sealed commit ${c.slice(0, 12)} does not contain the trusted reference ${reference.slice(0, 12)}: an older sealed state can't be promoted again (rollback refused). Bring it up to date and re-seal.`);
    if (c === head) return;
    const anc = spawnSync("git", ["merge-base", "--is-ancestor", c, head], { cwd: repo });
    if (anc.status !== 0) throw new SealError(`the statement names commit ${c.slice(0, 12)}, which is not an ancestor of ${head.slice(0, 12)}`);
    const changed = git(repo, ["diff", "--name-only", "-z", c, head]).toString("utf8").split("\0").filter(Boolean);
    const other = changed.filter((p) => !SEAL_FILES.has(p));
    if (other.length) throw new SealError(`commit ${head.slice(0, 12)} differs from the sealed commit ${c.slice(0, 12)} in more than the seal files: ${other.slice(0, 10).join(", ")}`);
  };
}

/** The reference commit must already be on a remote branch (only the owner pushes). */
export function referenceCommit(repo, rev) {
  let sha;
  try { sha = git(repo, ["rev-parse", "--verify", `${rev}^{commit}`]).toString().trim(); } catch { throw new SealError(`reference "${rev}" is not a commit here (in CI: fetch-depth 0?)`); }
  let onRemote = "";
  try { onRemote = git(repo, ["branch", "-r", "--contains", sha]).toString().trim(); } catch { /* none */ }
  if (!onRemote) throw new SealError(`reference ${sha.slice(0, 7)} is not on any remote branch, so it can't be a trusted reference (a local commit could judge itself)`);
  return sha;
}

// ── command line ─────────────────────────────────────────────────────────────

const HERE = fileURLToPath(import.meta.url);
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const has = (name) => process.argv.includes(name);
function die(msg, code = 1) { console.error(msg); process.exit(code); }
function toplevel(dir) { try { return git(dir, ["rev-parse", "--show-toplevel"]).toString().trim(); } catch { return null; } }

/** Runs the reference's own copy of this file too, when it has a different one. */
function runReferenceCopy(refSource) {
  if (!refSource || has("--nested") || Buffer.compare(normalize(refSource), normalize(fs.readFileSync(HERE))) === 0) return;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cosmeo-seal-ref-"));
  try {
    const copy = path.join(tmp, "seal.mjs");
    fs.writeFileSync(copy, refSource);
    console.log("Running the reference's own copy of the verifier…");
    const r = spawnSync(process.execPath, [copy, ...process.argv.slice(2), "--nested"], { stdio: "inherit" });
    if (r.status !== 0) die("SEAL FAILED: the reference's own verifier refused this change.", 1);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function report(result, label) {
  if (result.status === "not-enforced") {
    console.log(`Seal: NOT ENFORCED for ${label}: the reference has no trust root yet and no owner key is pinned. See docs/CHANGE_CONTROL.md, "Activation".`);
    return;
  }
  const how = result.status === "bootstrap" ? "BOOTSTRAP (the trust root is added, signed by the owner's pinned key)" : `verified (trust-root-change: ${result.change}; workflows: ${result.workflows.split(" ")[0]})`;
  console.log(`Seal ${how}: ${label}, sealed commit ${result.commit.slice(0, 12)}, ${result.files} files match the manifest ${result.digest.slice(0, 12)}…, signed by ${result.signer} (${result.fingerprint}).`);
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === "verify" || cmd === "statement") {
    const pin = (arg("--pin") || "").trim() || null;
    let refRoot, refSource, refSha, refFiles, label;
    if (arg("--reference-dir")) {
      // The trusted checkout of the base: read from its git objects, not its working files.
      const rrepo = toplevel(path.resolve(arg("--reference-dir"))) || die(`${arg("--reference-dir")} is not a git checkout (the trusted reference must be one)`, 2);
      const r = filesOfCommit(rrepo, "HEAD");
      refSha = r.sha; refFiles = r.files;
    } else if (arg("--reference")) {
      const repo = toplevel(process.cwd()) || die("not inside a git repository", 2);
      refSha = referenceCommit(repo, arg("--reference"));
      refFiles = filesOfCommit(repo, refSha).files;
    } else die(`${cmd} needs --reference <rev> or --reference-dir <dir>`, 2);
    refRoot = refFiles.get(SIGNERS_PATH) || null;
    refSource = refFiles.get("scripts/seal.mjs") || null;
    const refWorkflows = workflowsDigest(refFiles);
    let repo, rev;
    if (arg("--commit")) { repo = toplevel(process.cwd()) || die("not inside a git repository", 2); rev = arg("--commit"); }
    else if (arg("--repo-dir")) { repo = toplevel(path.resolve(arg("--repo-dir"))) || die(`${arg("--repo-dir")} is not a git checkout`, 2); rev = "HEAD"; }
    else die(`${cmd} needs --commit <rev> or --repo-dir <dir>`, 2);
    const c = filesOfCommit(repo, rev);
    label = `commit ${c.sha.slice(0, 7)}`;
    if (cmd === "statement") {
      // A convenience only: a wrong statement can't be accepted, only refused.
      const files = new Map(c.files);
      const rootBuf = files.get(SIGNERS_PATH);
      if (!rootBuf) die("this commit has no trust root (trust/allowed_signers.json): add it first (docs/CHANGE_CONTROL.md, Activation)", 2);
      const target = parseSigners(rootBuf, "this commit");
      const ref = refRoot ? parseSigners(refRoot, "reference") : null;
      const change = !ref ? "bootstrap" : target.sha === ref.sha ? "none" : `${has("--recovery") ? "recovery" : "rotation"} from ${ref.sha}`;
      const digest = manifestDigest(parseManifest(files.get(MANIFEST_PATH) || null));
      process.stdout.write(buildStatement({ commit: c.sha, digest, rootSha: target.sha, change, workflows: workflowsLine(files, refWorkflows) }));
      return;
    }
    report(verifySeal({ files: c.files, refRoot, refWorkflows, pin, bootstrapOk: has("--bootstrap-ok"), bindCommit: commitBinding(repo, c.sha, refSha), head: c.sha }), label);
    runReferenceCopy(refSource);
    return;
  }
  const repo = toplevel(process.cwd()) || die("not inside a git repository", 2);
  if (cmd === "manifest") {
    const m = buildManifest(filesOfDir(repo));
    const bytes = canonicalBytes(m);
    const target = path.join(repo, MANIFEST_PATH);
    if (has("--check")) {
      const cur = fs.existsSync(target) ? normalize(fs.readFileSync(target)) : null;
      if (!cur || !cur.equals(bytes)) die(`${MANIFEST_PATH} does not match the working tree (rebuild: node scripts/seal.mjs manifest)`, 1);
      console.log(`${MANIFEST_PATH} matches the working tree (${Object.keys(m.files).length} files).`);
      return;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes);
    console.log(`Wrote ${MANIFEST_PATH}: ${Object.keys(m.files).length} files, ${manifestDigest(m).slice(0, 12)}…. Commit it; the owner then signs the statement (docs/CHANGE_CONTROL.md).`);
    return;
  }
  if (cmd === "status") {
    const files = filesOfDir(repo);
    const p = path.join(repo, MANIFEST_PATH);
    if (!fs.existsSync(p)) { console.log(`Seal status: no ${MANIFEST_PATH} in this tree (unsealed work; sealing happens at promotion, docs/CHANGE_CONTROL.md).`); return; }
    let m;
    try { m = parseManifest(fs.readFileSync(p)); } catch (e) { console.log(`Seal status: ${e.message}`); return; }
    const d = differences(files, m);
    const n = d.changed.length + d.missing.length + d.extra.length;
    const signed = fs.existsSync(path.join(repo, SIG_PATH)) ? "a signed statement is present" : "no signed statement";
    console.log(n ? `Seal status: ${n} file(s) differ from ${MANIFEST_PATH} (${d.changed.length} changed, ${d.missing.length} missing, ${d.extra.length} new); ${signed}. Normal while working; re-seal at promotion.`
      : `Seal status: the tree matches ${MANIFEST_PATH} (${Object.keys(m.files).length} files); ${signed}.`);
    return;
  }
  if (cmd === "signer-entry") {
    const pub = arg("--public-key") || die("signer-entry needs --public-key <file.pub>", 2);
    const entry = signerEntry(fs.readFileSync(path.resolve(pub), "utf8"), arg("--name") || "owner");
    console.log(JSON.stringify(entry, null, 2));
    console.log(`Check: \`ssh-keygen -lf ${pub}\` must print ${entry.fingerprint}.`);
    return;
  }
  if (cmd === "sign" || cmd === "keygen") die(`"${cmd}" was removed in Phase 6.1: this repository's code never handles a private key or passphrase. Create and use your key with the operating system's ssh-keygen (docs/CHANGE_CONTROL.md, "Signing").`, 2);
  die("usage: node scripts/seal.mjs status | manifest [--check] | statement … | verify … | signer-entry …   (docs/CHANGE_CONTROL.md)", 2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === HERE) {
  main().catch((e) => {
    if (e instanceof SealError) die(`SEAL FAILED: ${e.message}`, 1);
    die(`SEAL ERROR: ${e && e.stack || e}`, 2);
  });
}
