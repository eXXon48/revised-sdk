//! rvp-pack CLI forms.
mod common;
use common::{fixture, tmp};
use std::path::Path;
use std::process::Command;

const PACK: &str = env!("CARGO_BIN_EXE_rvp-pack");

fn pack(args: &[&Path]) -> String {
    let o = Command::new(PACK).args(args).output().unwrap();
    assert!(
        o.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&o.stderr)
    );
    String::from_utf8(o.stdout).unwrap()
}

#[test]
fn extract_core_roundtrip() {
    let d = tmp("pack_cli");
    let p = |n: &str| d.join(n);
    let h = pack(&[Path::new("--emit-core"), &fixture("pkg"), &p("a.core")]);
    pack(&[Path::new("--from-core"), &p("a.core"), &p("x.rvp")]);
    let h2 = pack(&[Path::new("--extract-core"), &p("x.rvp"), &p("b.core")]);
    assert_eq!(h, h2);
    assert_eq!(
        std::fs::read(p("a.core")).unwrap(),
        std::fs::read(p("b.core")).unwrap()
    );
}

#[test]
fn stock_sm_edits_print_warnings_with_reason() {
    let d = tmp("pack_cli_sm");
    std::fs::create_dir_all(d.join("src/payload")).unwrap();
    let ops = serde_json::json!({"ops":[{"set":{"xpath":"//service[@name='blm_ira_aha']/@autorun","value":"no","reason":"Aha is dead"}}]});
    for f in ["sm.json", "wcp.json"] {
        std::fs::write(d.join("src/payload").join(f), ops.to_string()).unwrap();
    }
    let sm = |live: &str, p: &str| serde_json::json!({"live": live, "payload": p, "mode": "0755", "owner": "1000:1000",
        "type": "modify", "apply": "xml-node", "reason": "service off"});
    let m = serde_json::json!({"formatVersion":1,"name":"t","version":"1.0.0","author":"a","targetCMU":"74.00.324A",
        "category":"System mods","description":"d","minDaemon":"0.1.0","depends":"","conflicts":"",
        "files":[sm("/jci/sm/sm.conf","payload/sm.json"), sm("/jci/sm/sm_WCP.conf","payload/wcp.json")]});
    std::fs::write(d.join("src/manifest.json"), m.to_string()).unwrap();
    let o = Command::new(PACK).args([d.join("src"), d.join("t.rvp")]).output().unwrap();
    let err = String::from_utf8_lossy(&o.stderr);
    assert!(o.status.success(), "{err}");
    assert_eq!(err.trim(), "rvp-pack: warning: SM service blm_ira_aha: autorun=\"no\" (SM will not start this stock service at boot). Reason: Aha is dead");
}
