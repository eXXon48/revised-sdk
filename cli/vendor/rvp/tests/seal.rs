use rvp::seal::{open, pkg_key, seal, MAGIC};
use std::io::Read;

fn key() -> [u8; 32] {
    core::array::from_fn(|i| i as u8)
}
fn nonce() -> [u8; 12] {
    core::array::from_fn(|i| i as u8)
}
fn sealed(plain: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let n = seal(plain, &mut out, &key(), nonce()).unwrap();
    assert_eq!(n as usize, out.len());
    out
}
fn read_all(mut r: Box<dyn Read + '_>) -> Vec<u8> {
    let mut v = Vec::new();
    r.read_to_end(&mut v).unwrap();
    v
}

#[test]
fn round_trip() {
    let mut x = 12345u32;
    let plain: Vec<u8> = (0..200_000)
        .map(|_| {
            x = x.wrapping_mul(1664525).wrapping_add(1013904223);
            (x >> 24) as u8
        })
        .collect();
    let s = sealed(&plain);
    assert_eq!(&s[..6], MAGIC);
    assert_eq!(s.len(), 18 + plain.len());
    let (r, was_sealed) = open(&s[..], Some(&key())).unwrap();
    assert!(was_sealed);
    assert_eq!(read_all(r), plain);
}

#[test]
fn plain_passes_through() {
    let data = b"RVP-not-sealed plain bytes".to_vec();
    let (r, was_sealed) = open(&data[..], None).unwrap();
    assert!(!was_sealed);
    assert_eq!(read_all(r), data);
}

#[test]
fn sealed_without_key_is_refused() {
    let e = open(&sealed(b"hello")[..], None).err().unwrap();
    assert_eq!(e.to_string(), "link this car to install paid packages");
}

#[test]
fn short_files() {
    for n in [0usize, 5, 6, 17] {
        let data = vec![b'x'; n];
        let (r, s) = open(&data[..], None).unwrap();
        assert!(!s);
        assert_eq!(read_all(r), data);
    }
    for n in [6usize, 17] {
        let mut data = MAGIC.to_vec();
        data.resize(n, 0);
        assert!(open(&data[..], Some(&key())).is_err());
    }
    let mut ok = MAGIC.to_vec();
    ok.resize(18, 0);
    let (r, s) = open(&ok[..], Some(&key())).unwrap();
    assert!(s);
    assert!(read_all(r).is_empty());
}

#[test]
fn pkg_key_is_stable_and_per_car() {
    assert_eq!(pkg_key(&"00".repeat(32)).unwrap(), pkg_key(&"00".repeat(32)).unwrap());
    assert_ne!(pkg_key(&"00".repeat(32)).unwrap(), pkg_key(&"01".repeat(32)).unwrap());
    // pinned against an independent implementation (BLAKE2b keyed hash)
    let want = "ba087000052efec51938f7bd30d490e5681db038478385100f8c20b5d6032562";
    let got: String = pkg_key(&"ab".repeat(32)).unwrap().iter().map(|b| format!("{b:02x}")).collect();
    assert_eq!(got, want);
    assert!(pkg_key("zz").is_err());
    assert!(pkg_key(&"00".repeat(31)).is_err());
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

#[test]
fn matches_vector() {
    let v: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/rvpe-vector.json")).unwrap();
    assert_eq!(v["key"], hex(&key()));
    assert_eq!(v["nonce"], hex(&nonce()));
    assert_eq!(v["plain"], hex(b"revised paid vector"));
    assert_eq!(v["sealed"], hex(&sealed(b"revised paid vector")));
}
