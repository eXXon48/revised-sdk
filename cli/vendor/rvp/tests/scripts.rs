//! Package scripts (manifest `scripts`): install / uninstall jail scripts.
use rvp::manifest::Manifest;
use rvp::pack::{gzip, unpack_mem};
use rvp::ustar::{ustar_write, UstarEntry};
use serde_json::{json, Value};

fn manifest(scripts: Option<Value>) -> Value {
    let mut m = json!({
        "formatVersion": 1, "name": "demo", "version": "1.0.0", "author": "t",
        "targetCMU": "74.00.324A", "category": "c", "description": "d", "minDaemon": "1.0.0",
        "files": [
            {"live": "bin/install.sh", "payload": "payload/bin/install.sh", "mode": "0755", "owner": "0:0", "type": "new", "apply": "whole-file"},
            {"live": "bin/uninstall.sh", "payload": "payload/bin/uninstall.sh", "mode": "0755", "owner": "0:0", "type": "new", "apply": "whole-file"},
            {"live": "www/app.js", "payload": "payload/www/app.js", "mode": "0644", "owner": "1000:1000", "type": "new", "apply": "whole-file"}
        ]
    });
    if let Some(s) = scripts {
        m["scripts"] = s;
    }
    m
}

fn parsed(m: &Value) -> Result<Manifest, String> {
    let mut members = vec![UstarEntry { name: "manifest.json".into(), data: serde_json::to_vec(m).unwrap(), is_dir: false }];
    for p in ["payload/bin/install.sh", "payload/bin/uninstall.sh", "payload/www/app.js"] {
        members.push(UstarEntry { name: p.into(), data: b"x".to_vec(), is_dir: false });
    }
    unpack_mem(&gzip(&ustar_write(&members).unwrap()).unwrap()).map(|r| r.0).map_err(|e| e.to_string())
}

#[test]
fn scripts_roundtrip() {
    let m = parsed(&manifest(Some(json!({"install": "bin/install.sh", "uninstall": "bin/uninstall.sh"})))).unwrap();
    let s = m.scripts.as_ref().unwrap();
    assert_eq!(s.install.as_deref(), Some("bin/install.sh"));
    assert_eq!(s.uninstall.as_deref(), Some("bin/uninstall.sh"));
    let canon = m.to_canonical_json().unwrap();
    assert_eq!(Manifest::parse(&canon).unwrap(), m);
    let only = parsed(&manifest(Some(json!({"uninstall": "bin/uninstall.sh"})))).unwrap();
    assert!(only.scripts.unwrap().install.is_none());
    let plain = parsed(&manifest(None)).unwrap();
    assert!(plain.scripts.is_none());
    assert!(!String::from_utf8(plain.to_canonical_json().unwrap()).unwrap().contains("\"scripts\""));
}

#[test]
fn bad_scripts_rejected() {
    let cases = [
        ("empty block", json!({})),
        ("not a package file", json!({"install": "bin/other.sh"})),
        ("not executable", json!({"install": "www/app.js"})),
        ("absolute", json!({"install": "/jci/scripts/x.sh"})),
        ("unknown key", json!({"postinst": "bin/install.sh"})),
    ];
    for (what, s) in cases {
        let e = parsed(&manifest(Some(s))).expect_err(what);
        assert!(e.contains("scripts") || e.contains("postinst"), "{what}: {e}");
    }
}
