use md5_hex_helper::md5_hex;
use revised_sdk::baseline::{check_cmd, ntfs_hint};
use revised_sdk::local;
use std::path::{Path, PathBuf};

mod md5_hex_helper {
    use md5::{Digest, Md5};
    pub fn md5_hex(b: &[u8]) -> String {
        Md5::digest(b).iter().map(|x| format!("{x:02x}")).collect()
    }
}

fn tmp(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("rsdk-b-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

/// rootfs fixture with two files + the matching md5 list.
fn fixture(name: &str) -> (PathBuf, PathBuf, String) {
    let root = tmp(name);
    let (rfs, proj) = (root.join("rootfs"), root.join("proj"));
    std::fs::create_dir_all(rfs.join("etc")).unwrap();
    std::fs::create_dir_all(&proj).unwrap();
    std::fs::write(rfs.join("etc/a"), b"aaa").unwrap();
    std::fs::write(rfs.join("b"), b"bbb").unwrap();
    let list = format!("{}  /etc/a\n{}  /b\n", md5_hex(b"aaa"), md5_hex(b"bbb"));
    (rfs, proj, list)
}

fn paths(r: &revised_sdk::report::Report, k: &str) -> Vec<String> {
    r.data[k]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap().to_string())
        .collect()
}

#[test]
fn all_match_ok() {
    let (rfs, proj, list) = fixture("ok");
    let r = check_cmd(&proj, &rfs, &list);
    assert!(r.ok, "{r:?}");
    assert_eq!(r.data["checked"], 2);
    assert!(paths(&r, "missing").is_empty() && paths(&r, "mismatch").is_empty());
}

#[test]
fn one_mismatch_fails() {
    let (rfs, proj, list) = fixture("mm");
    std::fs::write(rfs.join("b"), b"changed").unwrap();
    let r = check_cmd(&proj, &rfs, &list);
    assert!(!r.ok);
    assert_eq!(r.exit_code(), 1);
    assert_eq!(paths(&r, "mismatch"), ["/b"]);
    assert!(r.errors.iter().any(|f| f.file.as_deref() == Some("/b")));
}

#[test]
fn missing_file_fails() {
    let (rfs, proj, list) = fixture("miss");
    std::fs::remove_file(rfs.join("etc/a")).unwrap();
    let r = check_cmd(&proj, &rfs, &list);
    assert!(!r.ok);
    assert_eq!(paths(&r, "missing"), ["/etc/a"]);
}

#[test]
fn records_path_on_ok() {
    let (rfs, proj, list) = fixture("rec");
    local::save(
        &proj,
        &local::Local {
            unit_host: Some("h".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert!(check_cmd(&proj, &rfs, &list).ok);
    let l = local::load(&proj);
    assert!(l.baseline.is_some());
    assert_eq!(l.unit_host.as_deref(), Some("h"), "other keys survive");
    // failed check does not record
    let (rfs2, proj2, list2) = fixture("rec2");
    std::fs::remove_file(rfs2.join("b")).unwrap();
    assert!(!check_cmd(&proj2, &rfs2, &list2).ok);
    assert!(local::load(&proj2).baseline.is_none());
}

#[test]
fn ntfs_hint_flags_windows_drives() {
    for p in [r"C:\data\rootfs", "c:/data", "/c/data/rootfs", "/mnt/d/x"] {
        let f = ntfs_hint(Path::new(p)).unwrap_or_else(|| panic!("{p}"));
        assert!(f.msg.contains("POSIX file system"), "{}", f.msg);
        assert_eq!(f.level, revised_sdk::report::Level::Warning);
    }
    assert!(ntfs_hint(Path::new("/home/u/rootfs")).is_none());
    assert!(ntfs_hint(Path::new("/mnt/data")).is_none());
}

#[test]
fn local_roundtrip_keeps_unknown_keys() {
    let d = tmp("local");
    std::fs::create_dir_all(d.join(".revised")).unwrap();
    std::fs::write(
        d.join(".revised/local.toml"),
        "# c\nextra = \"keep\"\nunit_host = \"old\"\n",
    )
    .unwrap();
    let mut l = local::load(&d);
    assert_eq!(l.unit_host.as_deref(), Some("old"));
    l.unit_host = Some("new".into());
    l.baseline = Some(PathBuf::from("/a \"q\"/b"));
    local::save(&d, &l).unwrap();
    let s = std::fs::read_to_string(d.join(".revised/local.toml")).unwrap();
    assert!(s.contains("extra = \"keep\"") && s.contains("# c"), "{s}");
    assert_eq!(local::load(&d).baseline, l.baseline);
    assert_eq!(local::load(&d).unit_host.as_deref(), Some("new"));
    assert!(!tmp("nofile").join("x").exists() && local::load(&tmp("nofile")).baseline.is_none());
}

#[test]
fn png_sizes_cover_every_png_in_the_md5_list() {
    use revised_sdk::baseline::{png_size, LIST, PNG_SIZES};
    let want = LIST.lines().filter(|l| l.ends_with(".png")).count();
    assert_eq!(PNG_SIZES.lines().count(), want);
    assert_eq!(png_size("/jci/gui/common/controls/List2/images/ListFocus.png"), Some((732, 64)));
    assert_eq!(png_size("/nope.png"), None);
}

#[test]
fn modes_paths_are_in_the_md5_list() {
    use revised_sdk::baseline::{in_md5_list, mode_of, MODES};
    for l in MODES.lines() {
        let path = l.splitn(3, ' ').nth(2).unwrap();
        assert!(in_md5_list(path), "{path}");
    }
    let (mode, owner) = mode_of("/jci/gui/common/controls/List2/images/ListFocus.png").unwrap();
    assert!(mode.len() == 4 && mode.bytes().all(|b| (b'0'..=b'7').contains(&b)), "{mode}");
    assert!(owner.contains(':'));
    assert!(in_md5_list("/jci/gui/common/controls/List2/images/ListFocus.png"));
    assert!(!in_md5_list("/nope"));
}

#[test]
fn cli_png_size_prints_width_and_height() {
    let run = |args: &[&str]| std::process::Command::new(env!("CARGO_BIN_EXE_revised-sdk")).args(args).output().unwrap();
    let o = run(&["baseline", "png-size", "/jci/gui/common/images/background.png"]);
    assert_eq!((o.status.code(), String::from_utf8_lossy(&o.stdout).as_ref()), (Some(0), "800 480\n"));
    let o = run(&["--json", "baseline", "png-size", "/nope.png"]);
    assert_eq!(o.status.code(), Some(1));
    let v: serde_json::Value = serde_json::from_slice(&o.stdout).unwrap();
    assert_eq!(v["errors"][0]["rule"], "stock-path");
    let o = run(&["--json", "baseline", "png-size", "/jci/gui/common/images/background.png"]);
    let v: serde_json::Value = serde_json::from_slice(&o.stdout).unwrap();
    assert_eq!((v["data"]["width"].as_u64(), v["data"]["height"].as_u64()), (Some(800), Some(480)));
}

mod import {
    use super::*;
    use revised_sdk::baseline::{guard, import_args, parse_md5sum, relative_list, resolve_stock, verify_args, Stock};

    #[test]
    fn import_args_unpack_into_the_volume_keeping_modes_and_numeric_owners() {
        let a = import_args("revised-sdk:0.1.0", "vol", "/d", "rootfs.tar.gz").join(" ");
        assert!(a.starts_with("run --rm -v vol:/stock -v /d:/dl:ro revised-sdk:0.1.0 tar "), "{a}");
        assert!(a.contains(" -xpf /dl/rootfs.tar.gz "), "{a}");
        assert!(a.contains("--numeric-owner"), "{a}");
        assert!(a.ends_with("-C /stock"), "{a}");
    }

    #[test]
    fn verify_runs_md5sum_in_the_read_only_volume() {
        let a = verify_args("img", "vol").join(" ");
        assert!(a.contains("-i -v vol:/stock:ro img"), "{a}");
        assert!(a.ends_with("cd /stock && md5sum -c -"), "{a}");
    }

    #[test]
    fn list_loses_its_leading_slash_and_nothing_else() {
        assert_eq!(relative_list("aa  /etc/a\nbb  /b c\n"), "aa  etc/a\nbb  b c\n");
    }

    #[test]
    fn existing_volume_is_refused_unless_replace_is_given() {
        let m = guard("vol", true, false).unwrap_err();
        assert!(m.contains("vol") && m.contains("--replace"), "{m}");
        assert_eq!(guard("vol", true, true), Ok(true));
        assert_eq!(guard("vol", false, false), Ok(false));
        assert_eq!(guard("vol", false, true), Ok(false), "nothing to delete");
    }

    #[test]
    fn md5sum_output_becomes_the_directory_findings() {
        let out = "etc/a: OK\nb: FAILED\nc/d: FAILED open or read\nmd5sum: WARNING: 2 computed checksums did NOT match\n";
        let r = parse_md5sum(out, "x  /etc/a\ny  /b\nz  /c/d\n");
        assert!(!r.ok);
        assert_eq!(paths(&r, "mismatch"), ["/b"]);
        assert_eq!(paths(&r, "missing"), ["/c/d"]);
        assert_eq!(r.data["checked"], 3);
        let rules: Vec<_> = r.errors.iter().map(|f| (f.rule.as_str(), f.file.clone().unwrap())).collect();
        assert!(rules.contains(&("baseline-mismatch", "/b".into())) && rules.contains(&("baseline-missing", "/c/d".into())), "{rules:?}");
        assert!(parse_md5sum("etc/a: OK\n", "x  /etc/a\n").ok);
    }

    #[test]
    fn both_local_keys_round_trip_and_keep_other_lines() {
        let d = tmp("lt");
        std::fs::create_dir_all(d.join(".revised")).unwrap();
        std::fs::write(d.join(".revised/local.toml"), "# mine\nextra = \"1\"\n").unwrap();
        let l = local::Local { baseline: Some("/s".into()), baseline_volume: Some("v".into()), ..Default::default() };
        local::save(&d, &l).unwrap();
        assert_eq!(local::load(&d), l);
        let t = std::fs::read_to_string(d.join(".revised/local.toml")).unwrap();
        assert!(t.contains("# mine") && t.contains("extra = \"1\"") && t.contains("baseline_volume = \"v\""), "{t}");
    }

    #[test]
    fn stock_resolution_order() {
        let both = local::Local { baseline: Some("/rec".into()), baseline_volume: Some("v".into()), ..Default::default() };
        let dir = local::Local { baseline: Some("/rec".into()), ..Default::default() };
        assert_eq!(resolve_stock(Some("/x".into()), &both), Some(Stock::Dir("/x".into())));
        assert_eq!(resolve_stock(None, &both), Some(Stock::Volume("v".into())));
        assert_eq!(resolve_stock(None, &dir), Some(Stock::Dir("/rec".into())));
        assert_eq!(resolve_stock(None, &local::Local::default()), None);
    }
}

/// The whole `import` sequence against a fake engine: a shell script that logs its arguments.
#[cfg(unix)]
mod flow {
    use super::*;
    use revised_sdk::baseline::{import, ImportOpts};
    use revised_sdk::engine::{Engine, Kind};

    struct Fx {
        proj: PathBuf,
        log: PathBuf,
        exists: PathBuf,
        engine: Engine,
        tar: PathBuf,
    }

    /// `verify_out` is what the fake `md5sum` run prints; `exists` = the volume is there already.
    fn fx(name: &str, exists: bool, verify_out: &str, verify_rc: i32) -> Fx {
        use std::os::unix::fs::PermissionsExt;
        let d = tmp(name);
        let (log, flag, bin) = (d.join("log"), d.join("exists"), d.join("engine"));
        if exists {
            std::fs::write(&flag, "").unwrap();
        }
        std::fs::write(d.join("out"), verify_out).unwrap();
        // mode files in the work dir: inspect_fail (engine error), racy (inspect never sees the
        // volume), idem (create accepts an existing name, docker style), tar_fail (unpack fails)
        let script = format!(
            "#!/bin/sh
echo \"$@\" >> {log:?}
D={d:?}
case \"$1 $2\" in
             \"volume inspect\")
               [ -f $D/inspect_fail ] && {{ echo 'Error: connection refused' >&2; exit 125; }}
               [ \"$3\" = --format ] && {{ cat $D/label 2>/dev/null; exit 0; }}
               [ -f {flag:?} ] && [ ! -f $D/racy ] && exit 0
               echo 'Error: no such volume v' >&2; exit 125;;
             \"volume create\")
               if [ -f {flag:?} ]; then [ -f $D/idem ] && exit 0; echo 'Error: volume already exists' >&2; exit 125; fi
               echo \"${{4#*=}}\" > $D/label; touch {flag:?}; exit 0;;
             \"volume rm\") rm -f {flag:?}; exit 0;;
\"image inspect\") exit 0;;
esac
             if [ \"$3\" = -i ]; then cat >/dev/null; cat {out:?}; exit {verify_rc}; fi
[ -f $D/tar_fail ] && exit 1
exit 0
",
            out = d.join("out")
        );
        std::fs::write(&bin, script).unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let tar = d.join("rootfs.tar");
        std::fs::write(&tar, b"x").unwrap();
        let proj = d.join("proj");
        std::fs::create_dir_all(&proj).unwrap();
        Fx { proj, log, exists: flag, engine: Engine { kind: Kind::Podman, bin }, tar }
    }

    fn mode(f: &Fx, m: &str) {
        std::fs::write(f.proj.parent().unwrap().join(m), "").unwrap();
    }

    fn run(f: &Fx, replace: bool) -> Result<revised_sdk::report::Report, String> {
        import(&f.proj, &ImportOpts { engine: &f.engine, volume: "v", file: &f.tar, replace, list: "x  /etc/a\n" })
    }

    fn calls(f: &Fx) -> String {
        std::fs::read_to_string(&f.log).unwrap_or_default()
    }

    #[test]
    fn existing_volume_is_never_touched_without_replace() {
        let f = fx("keep", true, "", 0);
        let m = run(&f, false).unwrap_err();
        assert!(m.contains("--replace"), "{m}");
        assert!(f.exists.exists(), "volume still there");
        assert!(!calls(&f).contains("volume rm") && !calls(&f).contains("tar"), "{}", calls(&f));
    }

    #[test]
    fn replace_removes_then_unpacks_and_records() {
        let f = fx("repl", true, "etc/a: OK\n", 0);
        let r = run(&f, true).unwrap();
        assert!(r.ok, "{:?}", r.errors);
        let c = calls(&f);
        assert!(c.find("volume rm v").unwrap() < c.find(" tar ").unwrap(), "{c}");
        assert_eq!(local::load(&f.proj).baseline_volume.as_deref(), Some("v"));
    }

    #[test]
    fn genuine_import_into_a_new_volume_is_recorded_and_keeps_the_volume() {
        let f = fx("new", false, "etc/a: OK\n", 0);
        assert!(run(&f, false).unwrap().ok);
        assert!(!calls(&f).contains("volume rm"), "{}", calls(&f));
        assert!(f.exists.exists());
        assert_eq!(local::load(&f.proj).baseline_volume.as_deref(), Some("v"));
    }

    #[test]
    fn mismatch_is_reported_not_recorded_and_the_new_volume_is_dropped() {
        let f = fx("bad", false, "etc/a: FAILED\n", 1);
        let r = run(&f, false).unwrap();
        assert!(!r.ok);
        assert_eq!(paths(&r, "mismatch"), ["/etc/a"]);
        assert!(local::load(&f.proj).baseline_volume.is_none());
        assert!(!f.exists.exists(), "unverified volume removed");
    }

    #[test]
    fn replace_that_fails_verification_forgets_the_old_record() {
        let f = fx("badrepl", true, "etc/a: FAILED open or read\n", 1);
        local::save(&f.proj, &local::Local { baseline_volume: Some("v".into()), ..Default::default() }).unwrap();
        let r = run(&f, true).unwrap();
        assert_eq!(paths(&r, "missing"), ["/etc/a"]);
        assert!(local::load(&f.proj).baseline_volume.is_none());
    }

    #[test]
    fn a_verifier_that_fails_without_naming_a_file_is_an_error_not_a_pass() {
        let f = fx("silent", false, "", 1);
        assert!(run(&f, false).is_err());
        assert!(local::load(&f.proj).baseline_volume.is_none());
    }

    #[test]
    fn an_inspect_failure_is_an_error_not_an_absence() {
        let f = fx("inspfail", true, "etc/a: OK
", 0);
        mode(&f, "inspect_fail");
        let m = run(&f, true).unwrap_err();
        assert!(m.contains("connection refused"), "{m}");
        let c = calls(&f);
        assert!(f.exists.exists(), "the existing volume is untouched");
        assert!(!c.contains("volume rm") && !c.contains("volume create") && !c.contains("tar"), "{c}");
    }

    #[test]
    fn a_failed_unpack_drops_the_volume_this_run_created() {
        let f = fx("untar", false, "", 0);
        mode(&f, "tar_fail");
        assert!(run(&f, false).unwrap_err().contains("unpacking"));
        assert!(calls(&f).contains("volume rm v"));
        assert!(!f.exists.exists());
        assert!(local::load(&f.proj).baseline_volume.is_none());
    }

    #[test]
    fn a_volume_that_appears_between_check_and_create_is_never_removed() {
        // the inspect says "no such volume" although another import created it meanwhile
        let f = fx("race", true, "etc/a: FAILED
", 1);
        mode(&f, "racy");
        assert!(run(&f, false).is_err());
        let c = calls(&f);
        assert!(f.exists.exists(), "the other import's volume survives");
        assert!(!c.contains("volume rm") && !c.contains("tar"), "{c}");
    }

    #[test]
    fn an_engine_that_accepts_an_existing_name_does_not_make_the_volume_ours() {
        let f = fx("idem", true, "etc/a: FAILED
", 1);
        mode(&f, "racy");
        mode(&f, "idem");
        assert!(run(&f, false).unwrap_err().contains("not created by this run"));
        let c = calls(&f);
        assert!(f.exists.exists() && !c.contains("volume rm") && !c.contains("tar"), "{c}");
    }

    #[test]
    fn only_the_engines_not_found_answer_means_absent() {
        use revised_sdk::baseline::volume_exists;
        assert_eq!(volume_exists(true, ""), Ok(true));
        assert_eq!(volume_exists(false, "Error: no such volume v"), Ok(false));
        assert_eq!(volume_exists(false, "Error: No such volume: v"), Ok(false));
        assert!(volume_exists(false, "Cannot connect to Podman").is_err());
        assert!(volume_exists(false, "").is_err());
    }
}
