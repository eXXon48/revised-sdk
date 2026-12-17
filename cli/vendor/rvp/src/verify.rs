//! minisign signature verify over a core (Package Format §4, Signing & Pipeline §2).
//!
//! Prehashed only: `sig_algo == "ED"`, `sig` = Ed25519 over BLAKE2b-512(core);
//! `global_sig` = Ed25519 over `sig || trusted_comment`. Legacy `"Ed"` is rejected.

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use ed25519_compact::{PublicKey, Signature};

use crate::container::{container_head, FLAG_SIGNED};
use crate::hash::blake2b512;
use crate::trust::KeySet;
use crate::RvpError;

const UNTRUSTED: &str = "untrusted comment:";
const TRUSTED: &str = "trusted comment: ";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PubKey {
    pub key_id: [u8; 8],
    pub pk: [u8; 32],
}

fn err(m: impl Into<String>) -> RvpError {
    RvpError::Verify(m.into())
}

/// Base64 decode; `what` names the field in the error.
fn b64(s: &str, what: &str) -> Result<Vec<u8>, RvpError> {
    STANDARD
        .decode(s.trim())
        .map_err(|_| err(format!("{what} is not valid base64")))
}

fn lines(text: &str) -> Vec<&str> {
    text.lines().map(|l| l.trim_end_matches('\r')).collect()
}

impl PubKey {
    /// Accepts a minisign `.pub` file (untrusted comment + key line) or the bare key line.
    pub fn parse(text: &str) -> Result<PubKey, RvpError> {
        let line = lines(text)
            .into_iter()
            .find(|l| !l.is_empty() && !l.starts_with(UNTRUSTED))
            .ok_or_else(|| err("public key: no key line"))?;
        let raw = b64(line, "public key")?;
        if raw.len() != 42 || &raw[..2] != b"Ed" {
            return Err(err("public key: not a minisign Ed25519 key"));
        }
        let mut key_id = [0u8; 8];
        let mut pk = [0u8; 32];
        key_id.copy_from_slice(&raw[2..10]);
        pk.copy_from_slice(&raw[10..42]);
        Ok(PubKey { key_id, pk })
    }
}

fn ed_verify(pk: &[u8; 32], msg: &[u8], sig: &[u8]) -> bool {
    match (PublicKey::from_slice(pk), Signature::from_slice(sig)) {
        (Ok(pk), Ok(sig)) => pk.verify(msg, &sig).is_ok(),
        _ => false,
    }
}

/// Ok iff `minisig_text` is a valid prehashed minisign signature of `core` by `pk`.
pub fn verify(core: &[u8], minisig_text: &str, pk: &PubKey) -> Result<(), RvpError> {
    verify_digest(&blake2b512(core), minisig_text, pk)
}

/// [`verify`] given `BLAKE2b-512(core)` instead of the core (prehashed: the digest is all the
/// signature covers, so a streamed core needs no buffering).
pub fn verify_digest(digest: &[u8; 64], minisig_text: &str, pk: &PubKey) -> Result<(), RvpError> {
    let all_lines = lines(minisig_text);
    // one trailing empty line (a final newline) is allowed
    let sig_lines: &[&str] = match all_lines.as_slice() {
        [body @ .., ""] => body,
        all => all,
    };
    let [untrusted, sig_line, tc_line, global_line] = sig_lines else {
        return Err(err("signature: expected 4 lines"));
    };
    if !untrusted.starts_with(UNTRUSTED) {
        return Err(err("signature: missing untrusted comment line"));
    }
    let raw = b64(sig_line, "signature")?;
    if raw.len() != 74 {
        return Err(err("signature: wrong length"));
    }
    match &raw[..2] {
        b"ED" => {}
        b"Ed" => return Err(err("signature is legacy (Ed); prehashed (ED) is required")),
        _ => {
            return Err(err(
                "signature: unknown algorithm; prehashed (ED) is required",
            ))
        }
    }
    if raw[2..10] != pk.key_id {
        return Err(err("signature key id does not match the public key id"));
    }
    let sig = &raw[10..74];
    if !ed_verify(&pk.pk, digest, sig) {
        return Err(err("signature does not match the core"));
    }
    let trusted_comment = tc_line
        .strip_prefix(TRUSTED)
        .ok_or_else(|| err("signature: missing trusted comment line"))?;
    let global = b64(global_line, "global signature")?;
    if global.len() != 64 {
        return Err(err("global signature: wrong length"));
    }
    if !ed_verify(&pk.pk, &[sig, trusted_comment.as_bytes()].concat(), &global) {
        return Err(err("trusted comment signature is invalid"));
    }
    Ok(())
}

/// Key id (bytes 2..10 of the decoded signature line) a minisign signature claims to be made by.
pub fn sig_key_id(minisig_text: &str) -> Result<[u8; 8], RvpError> {
    let raw = b64(
        lines(minisig_text).get(1).copied().unwrap_or(""),
        "signature",
    )?;
    if raw.len() != 74 {
        return Err(err("signature: wrong length"));
    }
    let mut id = [0u8; 8];
    id.copy_from_slice(&raw[2..10]);
    Ok(id)
}

/// The key of `ks` whose id the signature names; an id outside the key set is refused.
fn endorsed<'a>(sig: &str, ks: &'a KeySet) -> Result<&'a PubKey, RvpError> {
    let id = sig_key_id(sig)?;
    ks.keys.iter().find(|k| k.key_id == id).ok_or_else(|| {
        let hex: String = id.iter().map(|b| format!("{b:02x}")).collect();
        err(format!("signed by key {hex} which is not endorsed"))
    })
}

/// [`verify`] with the key picked from `ks` by the key id inside the signature.
pub fn verify_any(core: &[u8], sig: &str, ks: &KeySet) -> Result<(), RvpError> {
    verify(core, sig, endorsed(sig, ks)?)
}

/// [`verify_digest`] with the key picked from `ks` by the key id inside the signature.
pub fn verify_digest_any(digest: &[u8; 64], sig: &str, ks: &KeySet) -> Result<(), RvpError> {
    verify_digest(digest, sig, endorsed(sig, ks)?)
}

/// Streams an `.rvp`: require SIGNED, hash the core while copying it to `core_out`, verify the
/// signature over that hash. Returns `BLAKE2b-512(core)` (the catalog pin). Memory is one chunk;
/// a write error from `core_out` (e.g. a size cap) aborts.
pub fn verify_stream(
    rvp: impl std::io::Read,
    pk: &PubKey,
    core_out: &mut dyn std::io::Write,
) -> Result<[u8; 64], RvpError> {
    stream_checked(rvp, core_out, |d, t| verify_digest(d, t, pk))
}

/// [`verify_stream`] against any key endorsed in `ks`.
pub fn verify_stream_any(
    rvp: impl std::io::Read,
    ks: &KeySet,
    core_out: &mut dyn std::io::Write,
) -> Result<[u8; 64], RvpError> {
    stream_checked(rvp, core_out, |d, t| verify_digest_any(d, t, ks))
}

/// Shared body of the signed stream readers: signature text from the container head, then
/// the core hashed and copied, then `check` on the digest.
fn stream_checked(
    mut rvp: impl std::io::Read,
    core_out: &mut dyn std::io::Write,
    check: impl FnOnce(&[u8; 64], &str) -> Result<(), RvpError>,
) -> Result<[u8; 64], RvpError> {
    let head = container_head(&mut rvp)?;
    let sig = match head.sig {
        Some(s) if head.flags & FLAG_SIGNED != 0 => s,
        _ => return Err(err("package is unsigned")),
    };
    let text = std::str::from_utf8(&sig).map_err(|_| err("signature: not UTF-8"))?;
    let digest = hash_and_copy(&mut rvp, core_out)?;
    check(&digest, text)?;
    Ok(digest)
}

/// `BLAKE2b-512` of the rest of `rvp` (the core), copied to `core_out` chunk by chunk.
fn hash_and_copy(rvp: &mut impl std::io::Read, core_out: &mut dyn std::io::Write) -> Result<[u8; 64], RvpError> {
    use blake2::{Blake2b512, Digest};
    let (mut hasher, mut buf) = (Blake2b512::new(), vec![0u8; 64 << 10]);
    loop {
        let n = rvp.read(&mut buf).map_err(|e| err(format!("core: {e}")))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        core_out
            .write_all(&buf[..n])
            .map_err(|e| err(format!("core: {e}")))?;
    }
    let mut digest = [0u8; 64];
    digest.copy_from_slice(&hasher.finalize());
    Ok(digest)
}

/// [`verify_stream`] for an UNSIGNED `.rvp` (developer mode): hashes the core while copying it to
/// `core_out`, no signature check. A signed container is refused (it goes through
/// [`verify_stream`]). Returns `BLAKE2b-512(core)`.
pub fn read_unsigned_stream(
    mut rvp: impl std::io::Read,
    core_out: &mut dyn std::io::Write,
) -> Result<[u8; 64], RvpError> {
    if container_head(&mut rvp)?.flags & FLAG_SIGNED != 0 {
        return Err(err("package is signed"));
    }
    hash_and_copy(&mut rvp, core_out)
}

/// Demux an `.rvp` held in memory, require SIGNED, verify the embedded signature over its core.
pub fn verify_container(rvp: &[u8], pk: &PubKey) -> Result<(), RvpError> {
    verify_stream(rvp, pk, &mut std::io::sink()).map(|_| ())
}
