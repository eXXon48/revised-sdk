//! Binary diff of a stock file (`apply=binary`, Package Format §5): git's pack delta encoding,
//! base size, result size, then "copy a range of the base" and "insert these bytes" instructions.
//! It only goes from the stock file to the new one, so a package made with [`make`] carries no
//! stock content.
use std::collections::HashMap;

use crate::RvpError;

/// Largest result: the largest stock file a package has a reason to replace, with room to spare.
const MAX: usize = 64 << 20;
/// Block length [`make`] matches on; shorter repeats travel as inserted bytes.
const BLOCK: usize = 16;
/// Block length [`leaks`] looks for: any run of `2 * LEAK - 1` stock bytes holds one whole block.
const LEAK: usize = 64;
const MAX_COPY: usize = 0xff_ffff;

fn err(m: impl Into<String>) -> RvpError {
    RvpError::Package(format!("binary diff: {}", m.into()))
}

enum Op<'a> {
    Copy(usize, usize),
    Insert(&'a [u8]),
}

fn take<'a>(d: &mut &'a [u8], n: usize) -> Result<&'a [u8], RvpError> {
    let (head, rest) = d.split_at_checked(n).ok_or_else(|| err("cut short"))?;
    *d = rest;
    Ok(head)
}

fn read_size(d: &mut &[u8]) -> Result<usize, RvpError> {
    let mut n = 0u64;
    for shift in (0..35).step_by(7) {
        let b = take(d, 1)?[0];
        n |= u64::from(b & 0x7f) << shift;
        if b & 0x80 == 0 {
            return usize::try_from(n).map_err(|_| err("size out of range"));
        }
    }
    Err(err("size out of range"))
}

/// `(base size, result size, instructions)`.
fn parse(mut d: &[u8]) -> Result<(usize, usize, Vec<Op<'_>>), RvpError> {
    let (from, to) = (read_size(&mut d)?, read_size(&mut d)?);
    let mut ops = vec![];
    while !d.is_empty() {
        let c = take(&mut d, 1)?[0];
        ops.push(match c {
            0 => return Err(err("unknown instruction 0")),
            1..=0x7f => Op::Insert(take(&mut d, c.into())?),
            _ => {
                // bits 0-3: which offset bytes follow, bits 4-6: which length bytes
                let mut v = [0usize; 2];
                for bit in 0..7 {
                    if c & (1 << bit) != 0 {
                        v[bit / 4] |= usize::from(take(&mut d, 1)?[0]) << (8 * (bit % 4));
                    }
                }
                Op::Copy(v[0], if v[1] == 0 { 0x1_0000 } else { v[1] })
            }
        });
    }
    Ok((from, to, ops))
}

/// The new file: `delta` applied to `base`.
pub fn apply(base: &[u8], delta: &[u8]) -> Result<Vec<u8>, RvpError> {
    let (from, to, ops) = parse(delta)?;
    if from != base.len() {
        return Err(err(format!("made for a file of {from} bytes, this one has {} (size)", base.len())));
    }
    if to > MAX {
        return Err(err(format!("result of {to} bytes is over the limit")));
    }
    let mut out = Vec::with_capacity(to);
    for op in ops {
        let part = match op {
            Op::Insert(b) => b,
            Op::Copy(at, n) => at.checked_add(n).and_then(|end| base.get(at..end)).ok_or_else(|| err("copies past the end of the base"))?,
        };
        if part.len() > to - out.len() {
            return Err(err("result is longer than it says"));
        }
        out.extend_from_slice(part);
    }
    if out.len() != to {
        return Err(err("result is shorter than it says"));
    }
    Ok(out)
}

/// The first run of stock bytes (offset in `base`) that travels inside `delta` instead of being
/// copied on the unit; `None` for anything [`make`] built. Blocks of one repeated byte do not count.
pub fn leaks(base: &[u8], delta: &[u8]) -> Result<Option<usize>, RvpError> {
    let blocks: HashMap<&[u8], usize> =
        base.chunks_exact(LEAK).enumerate().filter(|(_, b)| b.iter().any(|x| *x != b[0])).map(|(i, b)| (b, i * LEAK)).collect();
    // inserts come in pieces of at most 127 bytes: neighbours count as one run
    let mut run: Vec<u8> = vec![];
    let mut ops = parse(delta)?.2;
    ops.push(Op::Copy(0, 0));
    for op in ops {
        match op {
            Op::Insert(b) => run.extend_from_slice(b),
            Op::Copy(..) => {
                if let Some(at) = run.windows(LEAK).find_map(|w| blocks.get(w)) {
                    return Ok(Some(*at));
                }
                run.clear();
            }
        }
    }
    Ok(None)
}

fn put_size(out: &mut Vec<u8>, mut n: usize) {
    while n > 0x7f {
        out.push(n as u8 | 0x80);
        n >>= 7;
    }
    out.push(n as u8);
}

fn put_copy(out: &mut Vec<u8>, mut at: usize, mut n: usize) {
    while n > 0 {
        let len = n.min(MAX_COPY);
        let head = out.len();
        out.push(0x80);
        for bit in 0..7 {
            let b = (if bit < 4 { at >> (8 * bit) } else { len >> (8 * (bit - 4)) }) as u8;
            if b != 0 {
                out[head] |= 1 << bit;
                out.push(b);
            }
        }
        at += len;
        n -= len;
    }
}

fn put_insert(out: &mut Vec<u8>, bytes: &[u8]) {
    for c in bytes.chunks(0x7f) {
        out.push(c.len() as u8);
        out.extend_from_slice(c);
    }
}

/// The delta that turns `base` into `new`.
pub fn make(base: &[u8], new: &[u8]) -> Vec<u8> {
    let mut at_block = HashMap::<&[u8], usize>::new();
    for (i, b) in base.chunks_exact(BLOCK).enumerate() {
        at_block.entry(b).or_insert(i * BLOCK);
    }
    let mut out = vec![];
    put_size(&mut out, base.len());
    put_size(&mut out, new.len());
    let (mut i, mut done) = (0, 0);
    while i + BLOCK <= new.len() {
        let Some(&b) = at_block.get(&new[i..i + BLOCK]) else {
            i += 1;
            continue;
        };
        let back = new[done..i].iter().rev().zip(base[..b].iter().rev()).take_while(|(x, y)| x == y).count();
        let ahead = new[i..].iter().zip(&base[b..]).take_while(|(x, y)| x == y).count();
        put_insert(&mut out, &new[done..i - back]);
        put_copy(&mut out, b - back, back + ahead);
        i += ahead;
        done = i;
    }
    put_insert(&mut out, &new[done..]);
    out
}
