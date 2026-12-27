use revised_sdk::{build::build, new::new_project};
use std::path::{Path, PathBuf};

fn tmp(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("rsdk-b-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

#[test]
fn build_template_app() {
    let base = tmp("tpl");
    let proj = new_project(&base, "app", "t1").unwrap();
    let rvp = build(&proj).unwrap();
    assert_eq!(rvp, proj.join("dist").join("t1-0.1.0.rvp"));
    let bytes = std::fs::read(&rvp).unwrap();
    assert_eq!(&bytes[..3], b"RVP");
    assert_eq!(bytes[4], 0, "unsigned: flags 0");
    let core = &bytes[7..]; // magic(3) cver(1) flags(1) hlen(2), no sig block
    let tar = rvp::pack::gunzip(core).unwrap();
    assert!(!tar.is_empty());
    let (m, entries) = rvp::pack::unpack_mem(core).unwrap();
    assert_eq!((m.name.as_str(), m.target_cmu.as_str()), ("t1", "74.00.324A"));
    let live: Vec<_> = m.files.iter().map(|f| f.live.as_str()).collect();
    assert!(live.contains(&"ui/hmi.json") && live.contains(&"ui/main.js"), "{live:?}");
    assert!(m.files.iter().all(|f| !f.live.starts_with('/')), "everything inside the jail");
    let hmi = entries.iter().find(|e| e.name == "payload/ui/hmi.json").unwrap();
    let v: serde_json::Value = serde_json::from_slice(&hmi.data).unwrap();
    assert_eq!(v["entries"][0]["id"], "t1");
    assert_eq!(v["entries"][0]["main"], "main.js");
}

#[test]
fn build_overwrites_handwritten_hmi_and_reports_missing_entry() {
    let base = tmp("hand");
    let proj = new_project(&base, "app", "t2").unwrap();
    std::fs::write(proj.join("ui/hmi.json"), "{\"bogus\":1}").unwrap();
    let rvp = build(&proj).unwrap();
    let bytes = std::fs::read(rvp).unwrap();
    let (_, entries) = rvp::pack::unpack_mem(&bytes[7..]).unwrap();
    let hmi = entries.iter().find(|e| e.name == "payload/ui/hmi.json").unwrap();
    assert!(String::from_utf8_lossy(&hmi.data).contains("apiVersion"));
    let y = std::fs::read_to_string(proj.join("mod.yaml")).unwrap().replace("ui/main.js", "ui/nope.js");
    std::fs::write(proj.join("mod.yaml"), y).unwrap();
    let f = build(&proj).unwrap_err();
    assert_eq!(f[0].rule, "entry-missing");
}

#[test]
fn new_refuses_nonempty() {
    let base = tmp("ne");
    std::fs::create_dir_all(base.join("t3")).unwrap();
    std::fs::write(base.join("t3/x"), "x").unwrap();
    let f = new_project(&base, "app", "t3").unwrap_err();
    assert_eq!(f[0].rule, "exists");
    // empty existing dir is fine
    std::fs::create_dir_all(base.join("t4")).unwrap();
    assert!(new_project(&base, "app", "t4").is_ok());
    // bad names / templates
    assert_eq!(new_project(&base, "app", "../x").unwrap_err()[0].rule, "name");
    assert_eq!(new_project(&base, "nope", "t5").unwrap_err()[0].rule, "template");
}

#[test]
fn new_substitutes_name_and_binary_survives() {
    let base = tmp("sub");
    let p = new_project(&base, "app", "mydash").unwrap();
    let y = std::fs::read_to_string(p.join("mod.yaml")).unwrap();
    assert!(y.starts_with("name: mydash\n"), "{y}");
    assert!(std::fs::read_to_string(p.join("ui/main.js")).unwrap().contains("register(\"mydash/mydash\""));
    assert_eq!(&std::fs::read(p.join("ui/icon.png")).unwrap()[1..4], b"PNG");
    assert_eq!(std::fs::read_to_string(p.join(".gitignore")).unwrap(), "dist/\n.revised/\n");
}

#[test]
fn cli_new_exit_codes() {
    let base = tmp("cli");
    let bin = env!("CARGO_BIN_EXE_revised-sdk");
    let run = |args: &[&str]| {
        std::process::Command::new(bin).arg("-C").arg(&base).args(args).output().unwrap()
    };
    assert_eq!(run(&["new", "app", "c1"]).status.code(), Some(0));
    let o = run(&["--json", "new", "app", "c1"]);
    assert_eq!(o.status.code(), Some(1));
    let v: serde_json::Value = serde_json::from_slice(&o.stdout).unwrap();
    assert_eq!((v["ok"].clone(), v["errors"][0]["rule"].clone()), (false.into(), "exists".into()));
    assert_eq!(run(&["new", "app"]).status.code(), Some(2));
    let o = std::process::Command::new(bin).arg("-C").arg(base.join("c1")).arg("build").output().unwrap();
    assert_eq!(o.status.code(), Some(0));
    assert!(base.join("c1/dist/c1-0.1.0.rvp").is_file());
}

#[test]
fn new_leading_digit_name_gives_valid_css() {
    // Package Format allows a leading digit (`1app`); CSS class names must not start with one.
    let p = new_project(&tmp("digit"), "app", "1app").unwrap();
    let css = std::fs::read_to_string(p.join("ui/style.css")).unwrap();
    let js = std::fs::read_to_string(p.join("ui/main.js")).unwrap();
    for sel in css.lines().filter_map(|l| l.trim().strip_prefix('.')) {
        assert!(sel.as_bytes()[0].is_ascii_alphabetic(), "invalid class selector: .{sel}");
    }
    assert!(css.contains(".app-1app-title") && js.contains("\"app-1app-title\""), "{css}\n{js}");
}

#[test]
fn unknown_command_exits_2_without_an_engine() {
    let o = std::process::Command::new(env!("CARGO_BIN_EXE_revised-sdk"))
        .args(["--json", "lnit"])
        .env("PATH", "")
        .output()
        .unwrap();
    assert_eq!(o.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&o.stdout).contains("unknown command"));
}

#[test]
fn build_passes_config_through() {
    let base = tmp("cfg");
    let proj = new_project(&base, "app", "t9").unwrap();
    std::fs::write(proj.join("ui/settings.js.tpl"), "var S = { n: {{ n }} };\n").unwrap();
    let cfg = "config:\n  fields:\n    - { key: n, type: number, label: Rows, default: 3, min: 1, max: 9 }\n  outputs:\n    - { template: ui/settings.js.tpl, path: ui/settings.js }\n  apply: none\n";
    let y = std::fs::read_to_string(proj.join("mod.yaml")).unwrap();
    std::fs::write(proj.join("mod.yaml"), format!("{y}{cfg}")).unwrap();
    let bytes = std::fs::read(build(&proj).unwrap()).unwrap();
    let (m, _) = rvp::pack::unpack_mem(&bytes[7..]).unwrap();
    let c = m.config.expect("config in the manifest");
    assert_eq!((c.fields[0].key.as_str(), c.outputs[0].path.as_str()), ("n", "ui/settings.js"));
    // a bad block is refused by the package checks, not silently dropped
    std::fs::write(proj.join("mod.yaml"), format!("{y}{}", cfg.replace("default: 3", "default: 30"))).unwrap();
    let f = build(&proj).unwrap_err();
    assert!(f[0].msg.contains("config:"), "{:?}", f[0].msg);
}

#[test]
fn build_accepts_widgets_field() {
    let base = tmp("cfgw");
    let proj = new_project(&base, "app", "t10").unwrap();
    std::fs::write(proj.join("ui/settings.js.tpl"), "S({ a: \"{{ slot1 }}\", b: \"{{ slot2 }}\" });\n").unwrap();
    let cfg = "config:\n  fields:\n    - { key: slot2, type: widgets, label: Widget 2, shapes: [small], default: [p/w] }\n    - { key: slot1, type: widgets, label: Widget 1, shapes: [xwide, wide, small] }\n  outputs:\n    - { template: ui/settings.js.tpl, path: ui/settings.js }\n  apply: none\n";
    let y = std::fs::read_to_string(proj.join("mod.yaml")).unwrap();
    std::fs::write(proj.join("mod.yaml"), format!("{y}{cfg}")).unwrap();
    let bytes = std::fs::read(build(&proj).unwrap()).unwrap();
    let (m, _) = rvp::pack::unpack_mem(&bytes[7..]).unwrap();
    let c = serde_json::to_value(m.config.expect("config in the manifest")).unwrap();
    assert_eq!(
        c["fields"][1],
        serde_json::json!({"key":"slot1","type":"widgets","label":"Widget 1","shapes":["xwide","wide","small"],"max":8})
    );
    assert_eq!(c["fields"][0]["default"], serde_json::json!(["p/w"]));
    std::fs::write(proj.join("mod.yaml"), format!("{y}{}", cfg.replace("[xwide, wide, small]", "[huge]"))).unwrap();
    assert!(build(&proj).is_err(), "an unknown shape is refused");
}

fn set_rows(proj: &std::path::Path, rows: &str, background: bool) {
    let y = std::fs::read_to_string(proj.join("mod.yaml")).unwrap();
    let mut out: Vec<String> = y.lines().filter(|l| !l.trim_start().starts_with("background:"))
        .map(|l| if l.trim_start().starts_with("rows:") { format!("  rows: {rows}") } else { l.to_string() }).collect();
    let i = out.iter().position(|l| l.trim_start().starts_with("rows:")).unwrap();
    out.insert(i + 1, format!("  background: {background}"));
    std::fs::write(proj.join("mod.yaml"), out.join("\n") + "\n").unwrap();
}

#[test]
fn build_background_without_rows() {
    let proj = new_project(&tmp("bg"), "app", "t5").unwrap();
    set_rows(&proj, "[]", true);
    let bytes = std::fs::read(build(&proj).unwrap()).unwrap();
    let (_, entries) = rvp::pack::unpack_mem(&bytes[7..]).unwrap();
    let hmi = entries.iter().find(|e| e.name == "payload/ui/hmi.json").unwrap();
    let v: serde_json::Value = serde_json::from_slice(&hmi.data).unwrap();
    assert_eq!((v["entries"][0]["section"].as_str(), v["entries"][0]["listen"].as_bool()), (Some("none"), Some(true)));
}

#[test]
fn build_rejects_empty_rows_without_background() {
    let proj = new_project(&tmp("nobg"), "app", "t6").unwrap();
    set_rows(&proj, "[]", false);
    assert_eq!(build(&proj).unwrap_err()[0].rule, "rows");
}

// Stock paths and modes come from the published baseline lists; the bytes are our own fixtures.
const FOCUS: &str = "/jci/gui/apps/xmdata/controls/xmdataList2/images/ListFocus.png";
const CSS: &str = "/jci/gui/apps/amradio/css/amradioApp.css";

fn fixture(f: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/skin-changes/changes").join(f)
}

/// Copies the fixture PNG and diff into `proj` and lists them as the `changes:` of `yaml`.
fn add_changes(proj: &Path, yaml: &str) {
    std::fs::create_dir_all(proj.join("skin")).unwrap();
    std::fs::copy(fixture("focus.png"), proj.join("skin/focus.png")).unwrap();
    std::fs::copy(fixture("clean.css.diff"), proj.join("skin/am.css.diff")).unwrap();
    let chg = format!(
        "changes:\n  - live: {FOCUS}\n    file: skin/focus.png\n    apply: whole-file\n    reason: new focus bar\n  \
         - live: {CSS}\n    file: skin/am.css.diff\n    apply: three-way\n    reason: red accent\n"
    );
    std::fs::write(proj.join("mod.yaml"), yaml.replace("changes: []\n", &chg)).unwrap();
}

const SKIN: &str = "name: s1\nversion: 1.0.0\ntargetCMU: \"74.00.324A\"\ncategory: Skins\nchanges: []\n";

fn unpack(rvp: &Path) -> (rvp::manifest::Manifest, Vec<rvp::ustar::UstarEntry>) {
    rvp::pack::unpack_mem(&std::fs::read(rvp).unwrap()[7..]).unwrap()
}

fn modify_json(m: &rvp::manifest::Manifest) -> Vec<serde_json::Value> {
    let v = serde_json::to_value(m).unwrap();
    v["files"].as_array().unwrap().iter().filter(|f| f["type"] == "modify").cloned().collect()
}

#[test]
fn build_skin_packages_changes() {
    let proj = tmp("skin");
    add_changes(&proj, SKIN);
    let (m, entries) = unpack(&build(&proj).unwrap());
    assert_eq!((m.category.as_str(), m.description.as_str(), m.restart), ("Skins", "s1", true));
    let mods = modify_json(&m);
    assert_eq!(mods.len(), m.files.len(), "no app: only modify entries");
    let png = serde_json::json!({"live": FOCUS, "payload": format!("payload/stock{FOCUS}"), "mode": "0755",
        "owner": "1000:1000", "type": "modify", "apply": "whole-file", "reason": "new focus bar", "revert": {}});
    let css = serde_json::json!({"live": CSS, "payload": format!("payload/stock{CSS}"), "mode": "0755",
        "owner": "1000:1000", "type": "modify", "apply": "3way", "reason": "red accent", "revert": {}});
    assert_eq!(mods, vec![png, css]);
    assert!(!entries.iter().any(|e| e.name.starts_with("payload/ui/")), "no ui/ walk, no hmi.json");
    let data = |p: String| entries.iter().find(|e| e.name == p).unwrap().data.clone();
    assert_eq!(data(format!("payload/stock{FOCUS}")), std::fs::read(fixture("focus.png")).unwrap());
    assert_eq!(data(format!("payload/stock{CSS}")), std::fs::read(fixture("clean.css.diff")).unwrap());
}

#[test]
fn build_app_with_changes_has_both_kinds() {
    let proj = new_project(&tmp("appchg"), "app", "t7").unwrap();
    add_changes(&proj, &std::fs::read_to_string(proj.join("mod.yaml")).unwrap());
    let (m, entries) = unpack(&build(&proj).unwrap());
    assert_eq!((m.category.as_str(), m.description.as_str(), m.restart), ("Apps", "t7", true));
    assert_eq!(modify_json(&m).len(), 2);
    assert!(m.files.iter().any(|f| f.live == "ui/main.js" && f.r#type == rvp::manifest::FileType::New));
    assert!(entries.iter().any(|e| e.name == "payload/ui/hmi.json"));
}

#[test]
fn build_app_without_changes_needs_no_restart() {
    let proj = new_project(&tmp("norestart"), "app", "t8").unwrap();
    assert!(!unpack(&build(&proj).unwrap()).0.restart);
}

#[test]
fn build_app_with_restart_key_asks_for_restart() {
    let proj = new_project(&tmp("restartkey"), "app", "t9").unwrap();
    let y = std::fs::read_to_string(proj.join("mod.yaml")).unwrap();
    std::fs::write(proj.join("mod.yaml"), format!("{y}restart: true\n")).unwrap();
    assert!(unpack(&build(&proj).unwrap()).0.restart);
}

#[test]
fn build_refuses_a_change_outside_the_baseline() {
    let proj = tmp("nostock");
    add_changes(&proj, &SKIN.replace("s1", "s2"));
    let y = std::fs::read_to_string(proj.join("mod.yaml")).unwrap().replace(CSS, "/jci/gui/apps/amradio/css/none.css");
    std::fs::write(proj.join("mod.yaml"), y).unwrap();
    let f = build(&proj).unwrap_err();
    assert_eq!(f[0].rule, "stock-path", "{:?}", f[0].msg);
    assert!(!proj.join("dist").exists());
}

const BG: &str = "/jci/gui/common/images/background.png";
const LIST_CSS: &str = "/jci/gui/common/controls/List2/css/List2Ctrl.css";

#[test]
fn new_skin_writes_the_template_with_the_name() {
    let p = new_project(&tmp("skintpl"), "skin", "demo").unwrap();
    for f in [
        "mod.yaml",
        "README.md",
        ".gitignore",
        ".gitattributes",
        ".github/workflows/build.yml",
        "assets.tsv",
        "src/background.svg",
        "skin/common/images/background.png",
        "skin/common/controls/List2/css/List2Ctrl.css.diff",
        "tools/render.sh",
    ] {
        let b = std::fs::read(p.join(f)).unwrap_or_else(|e| panic!("{f}: {e}"));
        assert!(!String::from_utf8_lossy(&b).contains("{{name}}"), "{f} still has {{{{name}}}}");
    }
    let y = std::fs::read_to_string(p.join("mod.yaml")).unwrap();
    assert!(y.starts_with("name: demo\n") && y.contains("category: Skins"), "{y}");
    assert!(!p.join("ui").exists() && !p.join("AGENTS.md").exists());
    let ci = std::fs::read_to_string(p.join(".github/workflows/build.yml")).unwrap();
    assert!(ci.contains("dist/demo-$VER.rvp") && ci.contains("${{ env.VER }}"), "{ci}");
}

#[test]
fn lint_refuses_bad_relations() {
    let p = new_project(&tmp("rellint"), "app", "rel3").unwrap();
    let mut y = std::fs::read_to_string(p.join("mod.yaml")).unwrap();
    y.push_str("depends: \"a (> 1)\"\nconflicts: \"b,\"\nprovides: \"c | d\"\n");
    std::fs::write(p.join("mod.yaml"), y).unwrap();
    let f = revised_sdk::lint::run(&p);
    let rules: Vec<_> = f.iter().map(|x| x.rule.as_str()).collect();
    assert_eq!(rules, ["depends", "conflicts", "provides"], "{f:?}");
}

#[test]
fn fresh_skin_lints_with_only_the_no_baseline_warning() {
    let p = new_project(&tmp("skinlint"), "skin", "demo").unwrap();
    let f = revised_sdk::lint::run(&p);
    let rules: Vec<_> = f.iter().map(|x| x.rule.as_str()).collect();
    assert_eq!(rules, ["no-baseline"], "{f:?}");
}

#[test]
fn fresh_skin_builds_two_modify_entries() {
    let p = new_project(&tmp("skinbuild"), "skin", "demo").unwrap();
    let (m, _) = unpack(&build(&p).unwrap());
    assert_eq!((m.category.as_str(), m.restart), ("Skins", true));
    let mods = modify_json(&m);
    let got: Vec<_> = mods.iter().map(|f| (f["live"].as_str().unwrap(), f["apply"].as_str().unwrap())).collect();
    assert_eq!(got, [(BG, "whole-file"), (LIST_CSS, "3way")]);
    assert_eq!(mods.len(), m.files.len());
}

#[test]
fn build_carries_chrome_and_takeover_into_hmi_json() {
    let base = tmp("chrome");
    let proj = new_project(&base, "app", "t9").unwrap();
    let y = proj.join("mod.yaml");
    let text = std::fs::read_to_string(&y).unwrap();
    assert!(text.contains("  rows: [apps]"), "{text}");
    std::fs::write(&y, text.replace("  rows: [apps]", "  rows: [apps]
  chrome: statusbar
  takeover: navigation")).unwrap();
    let rvp = build(&proj).unwrap();
    let bytes = std::fs::read(rvp).unwrap();
    let (_, entries) = rvp::pack::unpack_mem(&bytes[7..]).unwrap();
    let hmi = entries.iter().find(|e| e.name == "payload/ui/hmi.json").unwrap();
    let v: serde_json::Value = serde_json::from_slice(&hmi.data).unwrap();
    assert_eq!(v["entries"][0]["chrome"], "statusbar");
    assert_eq!(v["entries"][0]["takeover"], "navigation");
}

#[test]
fn build_omits_chrome_and_takeover_when_unset() {
    let base = tmp("nochrome");
    let proj = new_project(&base, "app", "t10").unwrap();
    let rvp = build(&proj).unwrap();
    let bytes = std::fs::read(rvp).unwrap();
    let (_, entries) = rvp::pack::unpack_mem(&bytes[7..]).unwrap();
    let hmi = entries.iter().find(|e| e.name == "payload/ui/hmi.json").unwrap();
    let v: serde_json::Value = serde_json::from_slice(&hmi.data).unwrap();
    assert!(v["entries"][0].get("chrome").is_none(), "{v}");
    assert!(v["entries"][0].get("takeover").is_none(), "{v}");
}

#[test]
fn build_passes_relations() {
    let base = tmp("rel");
    let proj = new_project(&base, "app", "rel1").unwrap();
    let mut y = std::fs::read_to_string(proj.join("mod.yaml")).unwrap();
    y.push_str("depends: \"other-lib (>= 1)\"\nconflicts: \"other-skin\"\nprovides: \"revised-home (= 2)\"\n");
    std::fs::write(proj.join("mod.yaml"), y).unwrap();
    let bytes = std::fs::read(build(&proj).unwrap()).unwrap();
    let (m, _) = rvp::pack::unpack_mem(&bytes[7..]).unwrap();
    assert_eq!(m.depends, "other-lib (>= 1)");
    assert_eq!(m.conflicts, "other-skin");
    assert_eq!(m.provides, "revised-home (= 2)");
}

#[test]
fn build_bad_provides_refused() {
    let base = tmp("badprov");
    let proj = new_project(&base, "app", "rel2").unwrap();
    let mut y = std::fs::read_to_string(proj.join("mod.yaml")).unwrap();
    y.push_str("provides: \"a | b\"\n");
    std::fs::write(proj.join("mod.yaml"), y).unwrap();
    let e = format!("{:?}", build(&proj).unwrap_err());
    assert!(e.contains("provides"), "{e}");
}

const PALETTE: &str = "palette:\n  accent: \"#1E88E5\"\n  accentDark: \"#0D47A1\"\n  accentLight: \"#64B5F6\"\n  accentDeep: \"#0A2A5C\"\n  focus: \"#2196F3\"\n  glow: \"#1565C0\"\n";

#[test]
fn build_writes_hmi_v2_with_home_and_palette() {
    let proj = tmp("homev2");
    std::fs::create_dir_all(proj.join("ui/home")).unwrap();
    std::fs::write(proj.join("ui/home/np.js"), "RevisedHMI.home(\"w1/np\", { render: function (ctx) {} });\n").unwrap();
    let y = format!(
        "name: w1\nversion: 1.0.0\ntargetCMU: \"74.00.324A\"\ndepends: \"revised-home (>= 2)\"\n\
         home:\n  - id: np\n    title: \"Now playing\"\n    coin: entertainment\n    sizes: [tall, line]\n    main: ui/home/np.js\n{PALETTE}"
    );
    std::fs::write(proj.join("mod.yaml"), y).unwrap();
    let (m, entries) = unpack(&build(&proj).unwrap());
    assert_eq!((m.category.as_str(), m.restart), ("System mods", false));
    let live: Vec<_> = m.files.iter().map(|f| f.live.as_str()).collect();
    assert_eq!(live, ["ui/hmi.json", "ui/home/np.js"]);
    let hmi = entries.iter().find(|e| e.name == "payload/ui/hmi.json").unwrap();
    let v: serde_json::Value = serde_json::from_slice(&hmi.data).unwrap();
    let want = serde_json::json!({"apiVersion": 2, "entries": [],
        "home": [{"id": "np", "title": "Now playing", "coin": "entertainment", "sizes": ["tall", "line"], "main": "home/np.js"}],
        "palette": {"accent": "#1E88E5", "accentDark": "#0D47A1", "accentLight": "#64B5F6", "accentDeep": "#0A2A5C",
            "focus": "#2196F3", "glow": "#1565C0"}});
    assert_eq!(v, want);
}

#[test]
fn build_writes_layout_and_palette_only_skin() {
    // a layout package: no app, `layout:` with its main
    let proj = tmp("layoutv2");
    std::fs::create_dir_all(proj.join("ui")).unwrap();
    std::fs::write(proj.join("ui/layout.js"), "var a = 1;\n").unwrap();
    std::fs::write(proj.join("mod.yaml"), "name: l1\nversion: 1.0.0\ntargetCMU: \"74.00.324A\"\n\
        depends: \"revised-home (>= 2)\"\nprovides: \"revised-home-layout\"\nconflicts: \"revised-home-layout\"\n\
        layout:\n  id: ribbon\n  title: \"Card ribbon\"\n  main: ui/layout.js\n").unwrap();
    let (_, entries) = unpack(&build(&proj).unwrap());
    let hmi = entries.iter().find(|e| e.name == "payload/ui/hmi.json").unwrap();
    let v: serde_json::Value = serde_json::from_slice(&hmi.data).unwrap();
    assert_eq!(v, serde_json::json!({"apiVersion": 2, "entries": [], "layout": {"id": "ribbon", "title": "Card ribbon", "main": "layout.js"}}));

    // a skin with changes and a palette but no ui/ directory still ships hmi.json for the palette
    let proj = tmp("palskin");
    add_changes(&proj, &format!("{}provides: \"revised-home (= 2)\"\n{PALETTE}", SKIN.replace("s1", "s3")));
    let (m, entries) = unpack(&build(&proj).unwrap());
    assert!(m.files.iter().any(|f| f.live == "ui/hmi.json"));
    let hmi = entries.iter().find(|e| e.name == "payload/ui/hmi.json").unwrap();
    let v: serde_json::Value = serde_json::from_slice(&hmi.data).unwrap();
    assert_eq!((v["apiVersion"].as_u64(), v["palette"]["glow"].as_str()), (Some(2), Some("#1565C0")));
    assert!(v.get("home").is_none() && v.get("layout").is_none(), "{v}");
}

#[test]
fn build_keeps_hmi_v1_without_home() {
    let proj = new_project(&tmp("v1"), "app", "t11").unwrap();
    let (_, entries) = unpack(&build(&proj).unwrap());
    let hmi = entries.iter().find(|e| e.name == "payload/ui/hmi.json").unwrap();
    let v: serde_json::Value = serde_json::from_slice(&hmi.data).unwrap();
    assert_eq!(v["apiVersion"], 1);
    assert!(v.get("home").is_none() && v.get("layout").is_none() && v.get("palette").is_none(), "{v}");
}

/// The first bytes of a 32-bit little-endian ARM executable (ELF header up to e_machine).
fn arm_elf() -> Vec<u8> {
    let mut b = vec![0x7f, b'E', b'L', b'F', 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 40, 0];
    b.resize(64, 0);
    b
}

fn add_native(proj: &Path, bin: &[u8]) {
    std::fs::create_dir_all(proj.join("bin")).unwrap();
    std::fs::write(proj.join("bin/svcd"), bin).unwrap();
    let y = std::fs::read_to_string(proj.join("mod.yaml")).unwrap();
    std::fs::write(proj.join("mod.yaml"), format!("{y}native:\n  - service: t_svc\n    bin: bin/svcd\n")).unwrap();
}

#[test]
fn build_ships_a_native_service() {
    let proj = new_project(&tmp("native"), "app", "t10").unwrap();
    add_native(&proj, &arm_elf());
    let (m, entries) = unpack(&build(&proj).unwrap());
    assert!(m.restart, "a new SM service runs after the next start");
    let v = serde_json::to_value(&m).unwrap();
    let files = v["files"].as_array().unwrap();
    let bin = files.iter().find(|f| f["live"] == "bin/svcd").unwrap();
    assert_eq!((&bin["mode"], &bin["type"], &bin["apply"]), (&"0755".into(), &"new".into(), &"whole-file".into()));
    let data = |p: &str| entries.iter().find(|e| e.name == p).unwrap().data.clone();
    assert_eq!(data("payload/bin/svcd"), arm_elf());
    let sm: Vec<_> = files.iter().filter(|f| f["apply"] == "xml-node").collect();
    let lives: Vec<_> = sm.iter().map(|f| f["live"].as_str().unwrap()).collect();
    assert_eq!(lives, ["/jci/sm/sm.conf", "/jci/sm/sm_WCP.conf"]);
    let ops = |f: &serde_json::Value| -> serde_json::Value { serde_json::from_slice(&data(f["payload"].as_str().unwrap())).unwrap() };
    assert_eq!(ops(sm[0]), ops(sm[1]), "both SM files get the identical set");
    let ins = &ops(sm[0])["ops"][0]["insert"];
    assert_eq!((&ins["xpath"], &ins["position"]), (&"//services/service[@name='jcixmad']".into(), &"after".into()));
    assert_eq!(
        ins["node"],
        "<service type=\"process\" name=\"t_svc\" path=\"/data_persist/cmu-re/pkg/t10/bin/svcd\" \
         autorun=\"no\" reset_board=\"no\" retry_count=\"3\"/>"
    );
}

#[test]
fn build_ships_an_autorun_service() {
    let proj = new_project(&tmp("native-autorun"), "app", "t12").unwrap();
    add_native(&proj, &arm_elf());
    let y = std::fs::read_to_string(proj.join("mod.yaml")).unwrap();
    std::fs::write(proj.join("mod.yaml"), format!("{y}    autorun: true
")).unwrap();
    let (m, entries) = unpack(&build(&proj).unwrap());
    let v = serde_json::to_value(&m).unwrap();
    let sm = v["files"].as_array().unwrap().iter().find(|f| f["apply"] == "xml-node").unwrap();
    let p = sm["payload"].as_str().unwrap();
    let ops: serde_json::Value = serde_json::from_slice(&entries.iter().find(|e| e.name == p).unwrap().data).unwrap();
    let ins = &ops["ops"][0]["insert"];
    assert_eq!((&ins["xpath"], &ins["position"]), (&"//services/service[@name='jcixmad']".into(), &"after".into()));
    assert_eq!(
        ins["node"],
        "<service type=\"process\" name=\"t_svc\" path=\"/data_persist/cmu-re/pkg/t12/bin/svcd\" autorun=\"yes\" reset_board=\"no\" retry_count=\"3\"><dependency type=\"service\" value=\"stage_3\"/></service>"
    );
}

#[test]
fn build_refuses_a_native_bin_that_is_not_arm() {
    let proj = new_project(&tmp("native-x86"), "app", "t11").unwrap();
    let mut x86 = arm_elf();
    x86[18] = 62; // EM_X86_64
    add_native(&proj, &x86);
    let f = build(&proj).unwrap_err();
    assert_eq!(f[0].rule, "native-bin", "{:?}", f[0].msg);
    std::fs::remove_file(proj.join("bin/svcd")).unwrap();
    assert_eq!(build(&proj).unwrap_err()[0].rule, "native-bin");
}

/// Variants of one stock file: distinct payloads, `over`/`when` in the manifest, and the rules around them.
#[test]
fn build_file_variants() {
    let d = tmp("variants");
    let live = "/jci/resources/TranLogoEnd.ivf";
    for f in ["red", "white"] {
        std::fs::write(d.join(f), f).unwrap();
    }
    let yaml = |depends: &str, red: &str, white: &str| {
        format!("name: v\nversion: 1.0.0\ntargetCMU: \"74.00.324A\"\ncategory: Skins\ndepends: \"{depends}\"\nchanges:\n\
            \x20 - {{ live: {live}, file: red, reason: r, apply: whole-file, {red} }}\n  - {{ live: {live}, file: white, reason: r, apply: whole-file, {white} }}\n")
    };
    let (dep, red, white) = ("cmu-re-store (>= 1.22.0)", "over: true, when: my-skin-red", "over: true");
    std::fs::write(d.join("mod.yaml"), yaml(dep, red, white)).unwrap();
    let bytes = std::fs::read(build(&d).unwrap()).unwrap();
    let (m, entries) = rvp::pack::unpack_mem(&bytes[7..]).unwrap();
    let got: Vec<_> = m.files.iter().map(|f| {
        let p = f.payload.as_deref().unwrap();
        (f.when.as_deref(), f.over, String::from_utf8(entries.iter().find(|e| e.name == p).unwrap().data.clone()).unwrap())
    }).collect();
    assert_eq!(got, [(Some("my-skin-red"), true, "red".to_string()), (None, true, "white".to_string())]);

    for (dep, red, white, rule) in [
        ("cmu-re-store (>= 1.21.0)", red, white, "store-version"),
        (dep, "over: true, when: a", "over: true, when: b", "change-over"),
        (dep, "over: true, when: \"a, b\"", white, "change-over"),
        (dep, "when: a", white, "change-over"),
        (dep, "over: true", white, "change-live"),
        (dep, red, "over: false", "change-live"),
    ] {
        std::fs::write(d.join("mod.yaml"), yaml(dep, red, white)).unwrap();
        let f = build(&d).unwrap_err();
        assert!(f.iter().any(|f| f.rule == rule), "{red} / {white}: {f:?}");
    }
}
