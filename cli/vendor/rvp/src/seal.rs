//! Sealed packages (`.rvpe`): a `.rvp` encrypted to one car with ChaCha20.
//!
//! Layout: `MAGIC` (6 bytes) | nonce (12 bytes) | ciphertext. There is no MAC on purpose:
//! integrity comes from the signature check that runs on the decrypted stream.

use crate::RvpError;
use blake2::{
    digest::{consts::U32, KeyInit, Mac},
    Blake2bMac,
};
use std::io::{self, Read, Write};

pub const MAGIC: &[u8; 6] = b"RVPE1\n";
const NO_KEY: &str = "link this car to install paid packages";
const KEY_CONTEXT: &[u8] = b"cmu-revised rvp-paid v1";

/// Per-car package key: BLAKE2b-256 keyed with the 32 car-id bytes over a fixed context string.
pub fn pkg_key(car_id_hex: &str) -> Result<[u8; 32], RvpError> {
    let bad = || RvpError::Seal("car id must be 64 hex characters".into());
    let b = car_id_hex.as_bytes();
    if b.len() != 64 {
        return Err(bad());
    }
    let nib = |c: u8| (c as char).to_digit(16).map(|d| d as u8).ok_or_else(bad);
    let mut id = [0u8; 32];
    for (i, o) in id.iter_mut().enumerate() {
        *o = nib(b[2 * i])? << 4 | nib(b[2 * i + 1])?;
    }
    let mut mac = <Blake2bMac<U32> as KeyInit>::new_from_slice(&id).map_err(|_| bad())?;
    mac.update(KEY_CONTEXT);
    Ok(mac.finalize().into_bytes().into())
}

// Hand-rolled ChaCha20 block function (RFC 8439 §2.3): the vendored chacha20 crate lacks its cipher dependency. Replace with the crate once cipher is vendored.
fn chacha_block(key: &[u8; 32], counter: u32, nonce: &[u8; 12]) -> [u8; 64] {
    let w = |b: &[u8], i: usize| u32::from_le_bytes(b[4 * i..4 * i + 4].try_into().unwrap());
    let mut init = [0u32; 16];
    init[..4].copy_from_slice(&[0x6170_7865, 0x3320_646e, 0x7962_2d32, 0x6b20_6574]);
    for i in 0..8 {
        init[4 + i] = w(key, i);
    }
    init[12] = counter;
    for i in 0..3 {
        init[13 + i] = w(nonce, i);
    }
    let mut s = init;
    fn qr(s: &mut [u32; 16], a: usize, b: usize, c: usize, d: usize) {
        s[a] = s[a].wrapping_add(s[b]);
        s[d] = (s[d] ^ s[a]).rotate_left(16);
        s[c] = s[c].wrapping_add(s[d]);
        s[b] = (s[b] ^ s[c]).rotate_left(12);
        s[a] = s[a].wrapping_add(s[b]);
        s[d] = (s[d] ^ s[a]).rotate_left(8);
        s[c] = s[c].wrapping_add(s[d]);
        s[b] = (s[b] ^ s[c]).rotate_left(7);
    }
    for _ in 0..10 {
        qr(&mut s, 0, 4, 8, 12);
        qr(&mut s, 1, 5, 9, 13);
        qr(&mut s, 2, 6, 10, 14);
        qr(&mut s, 3, 7, 11, 15);
        qr(&mut s, 0, 5, 10, 15);
        qr(&mut s, 1, 6, 11, 12);
        qr(&mut s, 2, 7, 8, 13);
        qr(&mut s, 3, 4, 9, 14);
    }
    let mut out = [0u8; 64];
    for i in 0..16 {
        out[4 * i..4 * i + 4].copy_from_slice(&s[i].wrapping_add(init[i]).to_le_bytes());
    }
    out
}

/// XORs a ChaCha20 keystream over whatever passes through (encrypt and decrypt are the same).
struct Stream<R> {
    inner: R,
    key: [u8; 32],
    nonce: [u8; 12],
    counter: u32,
    pos: usize, // bytes of the current block already used; 64 = need a new block
    block: [u8; 64],
}

impl<R> Stream<R> {
    fn new(inner: R, key: &[u8; 32], nonce: [u8; 12], counter: u32) -> Self {
        Stream { inner, key: *key, nonce, counter, pos: 64, block: [0; 64] }
    }
    fn apply(&mut self, buf: &mut [u8]) {
        for b in buf {
            if self.pos == 64 {
                self.block = chacha_block(&self.key, self.counter, &self.nonce);
                self.counter = self.counter.wrapping_add(1);
                self.pos = 0;
            }
            *b ^= self.block[self.pos];
            self.pos += 1;
        }
    }
}

impl<R: Read> Read for Stream<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.inner.read(buf)?;
        self.apply(&mut buf[..n]);
        Ok(n)
    }
}

/// Writes `MAGIC | nonce | encrypted plain` to `out`; returns the bytes written.
pub fn seal(
    plain: impl Read,
    out: &mut dyn Write,
    key: &[u8; 32],
    nonce: [u8; 12],
) -> Result<u64, RvpError> {
    let io = |e: io::Error| RvpError::Seal(format!("seal: {e}"));
    out.write_all(MAGIC).map_err(io)?;
    out.write_all(&nonce).map_err(io)?;
    let n = io::copy(&mut Stream::new(plain, key, nonce, 0), out).map_err(io)?;
    Ok(18 + n)
}

/// Starts reading a package. Sealed input is decrypted (needs `key`); anything else passes
/// through unchanged. The flag says whether the input was sealed.
pub fn open<'a, R: Read + 'a>(
    mut r: R,
    key: Option<&[u8; 32]>,
) -> Result<(Box<dyn Read + 'a>, bool), RvpError> {
    let io = |e: io::Error| RvpError::Seal(format!("read: {e}"));
    let mut head = [0u8; 6];
    let mut got = 0;
    while got < head.len() {
        match r.read(&mut head[got..]) {
            Ok(0) => break,
            Ok(n) => got += n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
            Err(e) => return Err(io(e)),
        }
    }
    if got < head.len() || &head != MAGIC {
        return Ok((Box::new(io::Cursor::new(head[..got].to_vec()).chain(r)), false));
    }
    let key = key.ok_or_else(|| RvpError::Seal(NO_KEY.into()))?;
    let mut nonce = [0u8; 12];
    r.read_exact(&mut nonce)
        .map_err(|_| RvpError::Seal("sealed package is truncated".into()))?;
    Ok((Box::new(Stream::new(r, key, nonce, 0)), true))
}

#[cfg(test)]
mod tests {
    use super::*;

    // RFC 8439 §2.4.2: counter starts at 1 there.
    #[test]
    fn rfc8439_encryption_vector() {
        let key: [u8; 32] = core::array::from_fn(|i| i as u8);
        let nonce = [0, 0, 0, 0, 0, 0, 0, 0x4a, 0, 0, 0, 0];
        let mut buf = b"Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.".to_vec();
        Stream::new(io::empty(), &key, nonce, 1).apply(&mut buf);
        let hex: String = buf.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            hex,
            "6e2e359a2568f98041ba0728dd0d6981e97e7aec1d4360c20a27afccfd9fae0b\
             f91b65c5524733ab8f593dabcd62b3571639d624e65152ab8f530c359f0861d8\
             07ca0dbf500d6a6156a38e088a22b65e52bc514d16ccf806818ce91ab7793736\
             5af90bbf74a35be6b40b8eedf2785e42874d"
        );
    }
}
