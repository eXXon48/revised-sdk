use rvp::ustar::{ustar_read, ustar_stream, ustar_write, UstarEntry};

fn file(name: &str, data: &[u8]) -> UstarEntry {
    UstarEntry {
        name: name.into(),
        data: data.to_vec(),
        is_dir: false,
    }
}

#[test]
fn test_write_deterministic() {
    let a = vec![file("manifest.json", b"{}"), file("payload/x", b"hello")];
    let b = vec![file("payload/x", b"hello"), file("manifest.json", b"{}")];
    let wa = ustar_write(&a).unwrap();
    let wb = ustar_write(&b).unwrap();
    assert_eq!(wa, wb);
    assert_eq!(wa.len() % 512, 0);
    // POSIX ustar magic + version, uid/gid/mtime zero, mode normalized
    assert_eq!(&wa[257..265], b"ustar\x0000");
    assert_eq!(&wa[100..108], b"0000644\0");
    assert_eq!(&wa[108..116], b"0000000\0");
    assert_eq!(&wa[136..148], b"00000000000\0");
}

#[test]
fn test_roundtrip() {
    let entries = vec![
        file("manifest.json", b"{}"),
        file("payload/a/b.sh", &[7u8; 1000]),
        file("payload/empty", b""),
    ];
    let back = ustar_read(&ustar_write(&entries).unwrap()).unwrap();
    assert_eq!(back, entries);
}

#[test]
fn test_reject_long_name() {
    // no '/' to split at: the last component alone must fit the 100-byte name field
    let e = ustar_write(&[file(&"a".repeat(120), b"x")])
        .unwrap_err()
        .to_string();
    assert!(e.contains("100"), "{e}");
    // over the 255-byte prefix + name limit
    let deep = format!("payload/{}/f", "d".repeat(260));
    assert!(ustar_write(&[file(&deep, b"x")]).is_err());
}

const LONG: &str = "payload/stock/jci/gui/apps/ecoenergy/controls/FuelConsumption/images/GeneratedEnergy_NarrowGreenCurrent.png";

#[test]
fn test_long_name_goes_to_prefix_field() {
    assert!(LONG.len() > 100);
    let w = ustar_write(&[file(LONG, b"png")]).unwrap();
    let name = &w[..100];
    let prefix = &w[345..500];
    let cut = |f: &[u8]| {
        String::from_utf8(f[..f.iter().position(|&b| b == 0).unwrap_or(f.len())].to_vec()).unwrap()
    };
    // POSIX: full name = prefix + "/" + name; shortest prefix that lets the rest fit
    assert_eq!(format!("{}/{}", cut(prefix), cut(name)), LONG);
    assert_eq!(cut(prefix), "payload");
    // short names keep the prefix field empty, so existing archives stay byte-identical
    let short = ustar_write(&[file("payload/x", b"x")]).unwrap();
    assert!(short[345..500].iter().all(|&b| b == 0));
}

#[test]
fn test_long_name_roundtrip_read_and_stream() {
    let entries = vec![file("manifest.json", b"{}"), file(LONG, &[3u8; 700])];
    let w = ustar_write(&entries).unwrap();
    assert_eq!(ustar_read(&w).unwrap(), entries);
    let mut seen = Vec::new();
    ustar_stream(&mut &w[..], &mut |name, _dir, r| {
        let mut d = Vec::new();
        r.read_to_end(&mut d).unwrap();
        seen.push((name.to_string(), d.len()));
        Ok(())
    })
    .unwrap();
    assert_eq!(seen, vec![("manifest.json".into(), 2), (LONG.into(), 700)]);
}

#[test]
fn test_read_rejects_truncated_and_bad_checksum() {
    let w = ustar_write(&[file("payload/x", &[1u8; 600])]).unwrap();
    // data runs past the end
    assert!(ustar_read(&w[..700]).is_err());
    // header byte flipped -> checksum mismatch
    let mut bad = w.clone();
    bad[0] ^= 1;
    assert!(ustar_read(&bad).is_err());
    // not a multiple of 512 / garbage
    assert!(ustar_read(&[0u8; 100]).is_err());
}

#[test]
fn test_empty_name_is_an_error_not_a_panic() {
    assert!(ustar_write(&[file("", b"x")]).is_err());
    // a header with a valid checksum but an empty name field must be refused on read too
    let mut w = ustar_write(&[file("payload/x", b"x")]).unwrap();
    w[..100].fill(0);
    w[148..156].fill(b' ');
    let sum: u32 = w[..512].iter().map(|&b| b as u32).sum();
    w[148..156].copy_from_slice(format!("{sum:06o}\0 ").as_bytes());
    assert!(ustar_stream(&mut &w[..], &mut |_, _, _| Ok(())).is_err());
}
