//! `apply=binary`, `over` and `when` (Package Format §5): the delta codec and the manifest rules.
use rvp::delta::{apply, leaks, make};
use rvp::manifest::Manifest;
use rvp::pack::{gzip, unpack_mem};
use rvp::ustar::{ustar_write, UstarEntry};
use serde_json::{json, Value};

/// Deterministic bytes without repeats.
fn noise(seed: u32, n: usize) -> Vec<u8> {
    let mut x = seed;
    (0..n)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            x as u8
        })
        .collect()
}

#[test]
fn delta_round_trip() {
    let base = noise(1, 300_000);
    let (tail, big) = (noise(2, 5000), noise(3, 20));
    let cases: Vec<Vec<u8>> = vec![
        vec![],
        base.clone(),
        [&base[..193_480], &tail[..]].concat(),
        [&big[..], &base[70_001..200_333], &tail[..], &base[..77]].concat(),
        tail.clone(),
        b"x".to_vec(),
    ];
    for new in cases {
        let d = make(&base, &new);
        assert_eq!(apply(&base, &d).unwrap(), new);
        assert_eq!(leaks(&base, &d).unwrap(), None);
    }
    assert_eq!(apply(b"", &make(b"", b"abc")).unwrap(), b"abc");
    // only our bytes travel
    assert!(make(&base, &[&base[..193_480], &tail[..]].concat()).len() < tail.len() + 200);
}

#[test]
fn delta_refuses_bad_input() {
    let base = noise(1, 1000);
    let d = make(&base, &[&base[..500], b"new"].concat());
    assert!(apply(&base[..999], &d).unwrap_err().to_string().contains("size"));
    for n in 0..d.len() {
        assert!(apply(&base, &d[..n]).is_err(), "cut at {n}");
    }
    // copy past the end of the base, opcode 0, a size that does not add up
    assert!(apply(b"ab", &[2, 5, 0x90, 5]).is_err());
    assert!(apply(b"ab", &[2, 1, 0]).is_err());
    assert!(apply(b"ab", &[2, 3, 1, b'x']).is_err());
    // an endless varint, and a result far over the limit
    assert!(apply(b"ab", &[0xff; 20]).is_err());
    assert!(apply(b"ab", &[2, 0xff, 0xff, 0xff, 0xff, 0x7f, 1, b'x']).is_err());
}

#[test]
fn delta_carrying_stock_bytes_is_found() {
    let base = noise(1, 10_000);
    let lit = &base[333..333 + 127];
    let d = [&[0x90, 0x4e, 127, 127][..], lit].concat();
    assert_eq!(apply(&base, &d).unwrap(), lit);
    assert!(leaks(&base, &d).unwrap().is_some());
}

fn entry(live: &str, payload: &str, apply: &str) -> Value {
    json!({"live": live, "payload": payload, "mode": "0644", "owner": "1000:1000", "type": "modify", "apply": apply, "reason": "r"})
}

fn with(mut f: Value, k: &str, v: Value) -> Value {
    f[k] = v;
    f
}

fn read(files: Vec<Value>) -> Result<Manifest, String> {
    let m = json!({"formatVersion": 1, "name": "demo", "version": "1.0.0", "author": "t", "targetCMU": "74.00.324A",
        "category": "c", "description": "d", "minDaemon": "1.0.0", "files": files});
    let mut members = vec![UstarEntry { name: "manifest.json".into(), data: serde_json::to_vec(&m).unwrap(), is_dir: false }];
    let mut ps: Vec<String> = files.iter().filter_map(|f| f["payload"].as_str().map(String::from)).collect();
    ps.sort();
    members.extend(ps.into_iter().map(|name| UstarEntry { name, data: b"x".to_vec(), is_dir: false }));
    unpack_mem(&gzip(&ustar_write(&members).unwrap()).unwrap()).map(|r| r.0).map_err(|e| e.to_string())
}

const V: &str = "/jci/resources/a.ivf";

#[test]
fn variants_of_one_file() {
    let v = |p: &str, when: Option<&str>| {
        let f = with(entry(V, p, "whole-file"), "over", json!(true));
        when.map_or(f.clone(), |w| with(f, "when", json!(w)))
    };
    let m = read(vec![v("payload/a", Some("skin-red")), v("payload/b", Some("skin-green (>= 2)")), v("payload/c", None)]).unwrap();
    // round trip: the fields survive, and stay out of entries that do not use them
    let j = String::from_utf8(m.to_canonical_json().unwrap()).unwrap();
    assert_eq!((j.matches("\"over\":true").count(), j.matches("\"when\"").count()), (3, 2));
    let plain = read(vec![entry(V, "payload/a", "binary")]).unwrap().to_canonical_json().unwrap();
    assert!(!String::from_utf8(plain).unwrap().contains("over"));

    let bad = |files: Vec<Value>, want: &str| {
        let e = read(files).unwrap_err();
        assert!(e.contains(want), "{e} / {want}");
    };
    bad(vec![v("payload/a", Some("skin-red"))], "fallback");
    bad(vec![v("payload/a", None), v("payload/b", None)], "listed twice");
    bad(vec![entry(V, "payload/a", "whole-file"), v("payload/b", Some("x"))], "listed twice");
    bad(vec![v("payload/a", Some("a | b")), v("payload/c", None)], "when");
    bad(vec![v("payload/a", Some("a, b")), v("payload/c", None)], "when");
    bad(vec![v("payload/a", Some("")), v("payload/c", None)], "when");
    bad(vec![with(entry(V, "payload/a", "whole-file"), "when", json!("x"))], "over");
    bad(vec![with(entry(V, "payload/a", "3way"), "over", json!(true))], "over");
    bad(vec![with(with(entry("www/a", "payload/a", "whole-file"), "type", json!("new")), "over", json!(true))], "over");
    bad(vec![with(entry(V, "payload/a", "binary"), "type", json!("new"))], "whole-file");
}
