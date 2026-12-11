// Cryptographic change control (Phase 6, docs/CHANGE_CONTROL.md).
//
// A SEAL is an owner-signed SHA-256 manifest of every tracked file. The trust
// root (the owner's public keys) is read only from a TRUSTED REFERENCE: a
// commit already on GitHub (the pull request's base, or the previous commit
// of a promotion branch), never from the files being judged. So a change
// can't add its own key, edit the manifest, or weaken this verifier and then
// pass: the reference decides, and the reference's own copy of this file is
// run as well.
//
//   node scripts/seal.mjs status                  what changed since the committed manifest (never fails)
//   node scripts/seal.mjs manifest [--check]      write (or compare) trust/manifest.json for the working tree
//   node scripts/seal.mjs verify --reference <rev> --commit <rev> [--bootstrap-ok]
//   node scripts/seal.mjs verify --reference-dir <dir> --dir <dir> [--bootstrap-ok]
//   node scripts/seal.mjs keygen --out <file outside the repo>      (owner, interactive)
//   node scripts/seal.mjs sign --key <file> [--name <who>]          (owner, interactive)
//
// verify FAILS CLOSED (exit 1): a missing or non-canonical manifest, a
// missing or invalid signature, a signer not in the reference's trust root,
// any changed, missing or extra file, a symbolic link or submodule, an
// unsafe path. Exit 2: usage or setup problem (also a failure).
// With --bootstrap-ok, a reference WITHOUT a trust root reports "NOT
// ENFORCED" and passes: that is the state before the owner's first key is
// merged. Once the reference has a trust root, nothing in a change can turn
// enforcement off.
//
// Hashing: SHA-256 of the file's bytes; text files (no NUL byte) are compared
// with CRLF read as LF, so a Windows checkout (core.autocrlf) and a Linux one
// seal the same. Binary files are hashed as they are.
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const FORMAT = "cosmeo-seal-v1";
export const SIGNERS_FORMAT = "cosmeo-seal-signers-v1";
export const SIG_FORMAT = "cosmeo-seal-signature-v1";
export const MANIFEST_PATH = "trust/manifest.json";
export const SIG_PATH = "trust/manifest.sig";
export const SIGNERS_PATH = "trust/allowed_signers.json";
/** The seal can't contain itself: these two are the only files outside it. */
export const EXCLUDED = new Set([MANIFEST_PATH, SIG_PATH]);
const MIN_PASSPHRASE = 16;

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
const signedMessage = (digest) => Buffer.from(`${FORMAT}\nmanifest-sha256:${digest}\n`, "utf8");

// ── keys and signatures ──────────────────────────────────────────────────────

export const keyIdOf = (publicKey) => sha256(publicKey.export({ type: "spki", format: "der" }));

/** Parses a trust root (allowed_signers.json) into Map(keyId → { name, key }). */
export function parseSigners(buf, where) {
  let j;
  try { j = JSON.parse(normalize(Buffer.from(buf)).toString("utf8")); } catch { throw new SealError(`${where}: the trust root is not valid JSON`); }
  if (!j || j.format !== SIGNERS_FORMAT || !Array.isArray(j.signers)) throw new SealError(`${where}: the trust root has format ${JSON.stringify(j && j.format)}, expected ${SIGNERS_FORMAT}`);
  if (!j.signers.length) throw new SealError(`${where}: the trust root lists no keys, so nothing can be verified`);
  const out = new Map();
  for (const s of j.signers) {
    let key;
    try { key = crypto.createPublicKey({ key: Buffer.from(String(s.publicKey), "base64"), format: "der", type: "spki" }); } catch { throw new SealError(`${where}: key ${JSON.stringify(s.name)} is not a public key`); }
    if (key.asymmetricKeyType !== "ed25519") throw new SealError(`${where}: key ${JSON.stringify(s.name)} is not Ed25519`);
    const id = keyIdOf(key);
    if (s.keyId !== id) throw new SealError(`${where}: key ${JSON.stringify(s.name)} has keyId ${s.keyId}, but its key's id is ${id}`);
    out.set(id, { name: String(s.name || "?"), key });
  }
  return out;
}

export function signerEntry(publicKey, name) {
  return { name, keyId: keyIdOf(publicKey), publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64") };
}

/** Signs a (validated) manifest. Returns the signature file's object. */
export function signManifest(manifest, privateKey, name) {
  const publicKey = crypto.createPublicKey(privateKey);
  const digest = manifestDigest(manifest);
  const signature = crypto.sign(null, signedMessage(digest), privateKey).toString("base64");
  return { format: SIG_FORMAT, keyId: keyIdOf(publicKey), signer: name, manifestSha256: digest, signature };
}

/** Throws unless sigBuf is a valid signature of manifest by a key in signers. */
export function checkSignature(manifest, sigBuf, signers) {
  if (!sigBuf) throw new SealError(`no ${SIG_PATH}: the manifest is not signed`);
  let s;
  try { s = JSON.parse(normalize(Buffer.from(sigBuf)).toString("utf8")); } catch { throw new SealError(`${SIG_PATH} is not valid JSON`); }
  if (!s || s.format !== SIG_FORMAT) throw new SealError(`${SIG_PATH} has format ${JSON.stringify(s && s.format)}, expected ${SIG_FORMAT}`);
  const digest = manifestDigest(manifest);
  if (s.manifestSha256 !== digest) throw new SealError(`${SIG_PATH} was made for another manifest (signed ${String(s.manifestSha256).slice(0, 12)}…, this one is ${digest.slice(0, 12)}…)`);
  const signer = signers.get(s.keyId);
  if (!signer) throw new SealError(`${SIG_PATH} is signed by key ${String(s.keyId).slice(0, 16)}…, which is not in the trusted reference's trust root`);
  let ok = false;
  try { ok = crypto.verify(null, signedMessage(digest), signer.key, Buffer.from(String(s.signature), "base64")); } catch { ok = false; }
  if (!ok) throw new SealError(`${SIG_PATH}: the signature does not verify with ${signer.name}'s key`);
  return { keyId: s.keyId, signer: signer.name, digest };
}

// ── comparing files with a manifest ──────────────────────────────────────────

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

/**
 * The whole check, on files already read. trustRoot: raw allowed_signers.json
 * of the REFERENCE (null = the reference has none).
 * Returns { status: "verified" | "bootstrap" | "not-enforced", ... }.
 */
export function verifySeal({ files, trustRoot, bootstrapOk = false }) {
  const manifestBuf = files.get(MANIFEST_PATH) || null;
  const sigBuf = files.get(SIG_PATH) || null;
  let signers, status = "verified";
  if (trustRoot) {
    signers = parseSigners(trustRoot, "reference");
  } else if (files.has(SIGNERS_PATH)) {
    // Bootstrap: the reference has no trust root and this change adds one.
    // It must prove possession: its manifest signed by a key it adds.
    signers = parseSigners(files.get(SIGNERS_PATH), "this change (bootstrap)");
    status = "bootstrap";
  } else if (bootstrapOk) {
    return { status: "not-enforced" };
  } else {
    throw new SealError("the reference has no trust root (trust/allowed_signers.json), so nothing can be verified");
  }
  const manifest = parseManifest(manifestBuf);
  const sig = checkSignature(manifest, sigBuf, signers);
  for (const p of files.keys()) checkPath(p);
  const d = differences(files, manifest);
  const n = d.changed.length + d.missing.length + d.extra.length;
  if (n) {
    const show = (label, list) => (list.length ? `\n  ${label} (${list.length}): ${list.slice(0, 20).join(", ")}${list.length > 20 ? ", …" : ""}` : "");
    throw new SealError(`${n} file(s) don't match the signed manifest:${show("changed", d.changed)}${show("missing", d.missing)}${show("not in the manifest", d.extra)}`);
  }
  return { status, files: Object.keys(manifest.files).length, ...sig };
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

/** Every tracked file of a checkout, as it is on disk (a deleted file is simply absent). */
export function filesOfDir(dir) {
  const list = git(dir, ["ls-files", "-z", "--cached"]).toString("utf8").split("\0").filter(Boolean);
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

/** The reference commit must already be on a remote branch (only the owner pushes). */
export function referenceCommit(repo, rev) {
  let sha;
  try { sha = git(repo, ["rev-parse", "--verify", `${rev}^{commit}`]).toString().trim(); } catch { throw new SealError(`reference "${rev}" is not a commit here (in CI: fetch-depth 0?)`); }
  let onRemote = "";
  try { onRemote = git(repo, ["branch", "-r", "--contains", sha]).toString().trim(); } catch { /* none */ }
  if (!onRemote) throw new SealError(`reference ${sha.slice(0, 7)} is not on any remote branch, so it can't be a trusted reference (a local commit could judge itself)`);
  return sha;
}
const fileAt = (repo, sha, p) => { try { return git(repo, ["show", `${sha}:${p}`]); } catch { return null; } };

// ── command line ─────────────────────────────────────────────────────────────

const HERE = fileURLToPath(import.meta.url);
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const has = (name) => process.argv.includes(name);
function die(msg, code = 1) { console.error(msg); process.exit(code); }
function toplevel(dir) { try { return git(dir, ["rev-parse", "--show-toplevel"]).toString().trim(); } catch { return null; } }

/** Reads a passphrase from a real terminal only: an agent's piped input is refused. */
function askHidden(question) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new SealError("this needs an interactive terminal: only the owner types the passphrase (piped or scripted input is refused)");
  process.stdout.write(question);
  const stdin = process.stdin;
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let s = "";
    const onData = (chunk) => {
      for (const c of chunk) {
        if (c === "\r" || c === "\n") { stdin.setRawMode(false); stdin.pause(); stdin.off("data", onData); process.stdout.write("\n"); resolve(s); return; }
        if (c === "\u0003") { stdin.setRawMode(false); process.exit(130); }
        if (c === "\u007f" || c === "\b") s = s.slice(0, -1); else s += c;
      }
    };
    stdin.on("data", onData);
  });
}

/** Runs the reference's own copy of this file too, when it has a different one. */
function runReferenceCopy(refSource, extraArgs) {
  if (!refSource || has("--nested") || Buffer.compare(refSource, fs.readFileSync(HERE)) === 0) return;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cosmeo-seal-ref-"));
  try {
    const copy = path.join(tmp, "seal.mjs");
    fs.writeFileSync(copy, refSource);
    console.log("Running the reference's own copy of the verifier…");
    const r = spawnSync(process.execPath, [copy, ...process.argv.slice(2), ...extraArgs, "--nested"], { stdio: "inherit" });
    if (r.status !== 0) die("SEAL FAILED: the reference's own verifier refused this change.", 1);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function report(result, label) {
  if (result.status === "not-enforced") {
    console.log(`Seal: NOT ENFORCED for ${label}: the reference has no trust root yet (trust/allowed_signers.json). See docs/CHANGE_CONTROL.md, "Bootstrap".`);
    return;
  }
  const how = result.status === "bootstrap" ? "BOOTSTRAP (the trust root is added by this change; the owner must confirm the key is theirs)" : "verified";
  console.log(`Seal ${how}: ${label}, ${result.files} files match the manifest ${result.digest.slice(0, 12)}…, signed by ${result.signer} (key ${result.keyId.slice(0, 16)}…).`);
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === "verify") {
    const bootstrapOk = has("--bootstrap-ok");
    let trustRoot, refSource, files, label;
    if (arg("--reference-dir")) {
      const rdir = path.resolve(arg("--reference-dir"));
      const p = path.join(rdir, SIGNERS_PATH);
      trustRoot = fs.existsSync(p) ? fs.readFileSync(p) : null;
      const sp = path.join(rdir, "scripts/seal.mjs");
      refSource = fs.existsSync(sp) ? fs.readFileSync(sp) : null;
    } else if (arg("--reference")) {
      const repo = toplevel(process.cwd()) || die("not inside a git repository", 2);
      const sha = referenceCommit(repo, arg("--reference"));
      trustRoot = fileAt(repo, sha, SIGNERS_PATH);
      refSource = fileAt(repo, sha, "scripts/seal.mjs");
    } else die("verify needs --reference <rev> or --reference-dir <dir>", 2);
    if (arg("--commit")) {
      const repo = toplevel(process.cwd()) || die("not inside a git repository", 2);
      const c = filesOfCommit(repo, arg("--commit"));
      files = c.files;
      label = `commit ${c.sha.slice(0, 7)}`;
    } else if (arg("--dir")) {
      files = filesOfDir(path.resolve(arg("--dir")));
      label = `folder ${arg("--dir")}`;
    } else die("verify needs --commit <rev> or --dir <dir>", 2);
    report(verifySeal({ files, trustRoot, bootstrapOk }), label);
    runReferenceCopy(refSource, []);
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
    console.log(`Wrote ${MANIFEST_PATH}: ${Object.keys(m.files).length} files, ${manifestDigest(m).slice(0, 12)}…. Unsigned: commit it, then the owner signs (docs/CHANGE_CONTROL.md).`);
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
    const signed = fs.existsSync(path.join(repo, SIG_PATH)) ? "a signature file is present" : "unsigned";
    console.log(n ? `Seal status: ${n} file(s) differ from ${MANIFEST_PATH} (${d.changed.length} changed, ${d.missing.length} missing, ${d.extra.length} new); ${signed}. Normal while working; re-seal at promotion.`
      : `Seal status: the tree matches ${MANIFEST_PATH} (${Object.keys(m.files).length} files); ${signed}.`);
    return;
  }
  if (cmd === "keygen") {
    const out = arg("--out") || die("keygen needs --out <file outside the repository>", 2);
    const full = path.resolve(out);
    const rel = path.relative(repo, full);
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) die("refused: the private key must be stored OUTSIDE the repository (and ideally off this machine).", 2);
    if (fs.existsSync(full)) die(`refused: ${full} already exists`, 2);
    const pass = await askHidden(`Passphrase for the new key (at least ${MIN_PASSPHRASE} characters): `);
    if (pass.length < MIN_PASSPHRASE) die(`refused: the passphrase must have at least ${MIN_PASSPHRASE} characters`, 2);
    if ((await askHidden("Again: ")) !== pass) die("refused: the passphrases differ", 2);
    const name = arg("--name") || "owner";
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: pass },
    });
    fs.writeFileSync(full, privateKey, { mode: 0o600 });
    const entry = signerEntry(crypto.createPublicKey(publicKey), name);
    console.log(`Private key written (encrypted) to ${full}. Keep it and the passphrase away from any agent.`);
    console.log(`Key id: ${entry.keyId}`);
    console.log(`Add this entry to ${SIGNERS_PATH} (format ${SIGNERS_FORMAT}):\n${JSON.stringify(entry, null, 2)}`);
    return;
  }
  if (cmd === "sign") {
    const keyFile = arg("--key") || die("sign needs --key <private key file>", 2);
    const dirty = git(repo, ["status", "--porcelain", "--untracked-files=no"]).toString().trim();
    if (dirty) die("refused: the working tree has uncommitted changes. Commit the manifest first; the seal covers what is committed.", 2);
    // Independent of the working tree: the files as git stored them in HEAD.
    const { sha, files } = filesOfCommit(repo, "HEAD");
    const manifest = parseManifest(files.get(MANIFEST_PATH) || null);
    const d = differences(files, manifest);
    if (d.changed.length + d.missing.length + d.extra.length) die(`refused: the committed ${MANIFEST_PATH} does not match commit ${sha.slice(0, 7)} (${d.changed.length} changed, ${d.missing.length} missing, ${d.extra.length} new). Rebuild and commit it first.`, 1);
    const pem = fs.readFileSync(path.resolve(keyFile), "utf8");
    if (!/ENCRYPTED PRIVATE KEY/.test(pem)) die("refused: the key is not passphrase-protected (create one with: node scripts/seal.mjs keygen)", 2);
    const pass = await askHidden("Passphrase: ");
    let key;
    try { key = crypto.createPrivateKey({ key: pem, format: "pem", passphrase: pass }); } catch { die("refused: wrong passphrase or not a private key", 1); }
    if (key.asymmetricKeyType !== "ed25519") die("refused: not an Ed25519 key", 2);
    const sig = signManifest(manifest, key, arg("--name") || "owner");
    fs.writeFileSync(path.join(repo, SIG_PATH), JSON.stringify(sig, null, 2) + "\n");
    console.log(`Signed manifest ${sig.manifestSha256.slice(0, 12)}… of commit ${sha.slice(0, 7)} with key ${sig.keyId.slice(0, 16)}…. Commit ${SIG_PATH} (it changes no sealed file).`);
    return;
  }
  die("usage: node scripts/seal.mjs status | manifest [--check] | verify … | keygen --out <file> | sign --key <file>   (docs/CHANGE_CONTROL.md)", 2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === HERE) {
  main().catch((e) => {
    if (e instanceof SealError) die(`SEAL FAILED: ${e.message}`, 1);
    die(`SEAL ERROR: ${e && e.stack || e}`, 2);
  });
}
