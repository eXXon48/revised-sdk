//! `revised-sdk build`: `mod.yaml` + `ui/**` + `changes:` files -> `dist/<name>-<version>.rvp` (unsigned).
use crate::baseline;
use crate::modyaml::{self, App, ChangeApply, ModYaml, Row};
use crate::report::Finding;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

/// The optional entry keys, written only when the project set them: the daemon refuses any
/// other value and carries these two into the HMI registry (`chrome`, `takeover`).
fn with_options(e: &mut Value, app: &App) {
    if let Some(c) = app.chrome {
        e["chrome"] = json!(c.as_str());
    }
    if let Some(t) = app.takeover {
        e["takeover"] = json!(t.as_str());
    }
}

/// `entries` of `ui/hmi.json` (HMI SDK 4.1): one per row. `main` is relative to the package `ui/` dir.
fn app_rows(m: &ModYaml) -> Vec<Value> {
    let Some(app) = &m.app else { return vec![] };
    let both = app.rows.len() > 1;
    let main = app.entry.strip_prefix("ui/").unwrap_or(&app.entry);
    if app.rows.is_empty() && app.background {
        // background-only mod: no menu row, sdk.js only loads `main` at HMI start
        let mut e = json!({"id": m.name, "section": "none", "label": app.title, "main": main, "listen": true});
        with_options(&mut e, app);
        return vec![e];
    }
    app.rows
        .iter()
        .map(|r| {
            let (suffix, section) = match r {
                Row::Apps => ("apps", "applications"),
                Row::Entertainment => ("entertainment", "entertainment"),
            };
            let id = if both { format!("{}-{suffix}", m.name) } else { m.name.clone() };
            let mut e = json!({"id": id, "section": section, "label": app.title, "main": main, "listen": app.background});
            with_options(&mut e, app);
            e
        })
        .collect()
}

/// True when the project uses Home API v2 (widgets, a layout or a palette).
fn home_v2(m: &ModYaml) -> bool {
    !m.home.is_empty() || m.layout.is_some() || m.palette.is_some()
}

/// `ui/hmi.json`: `apiVersion` 1 with the app rows, or 2 when `home`, `layout` or `palette` is set.
pub fn hmi_entries(m: &ModYaml) -> Value {
    let entries = app_rows(m);
    if !home_v2(m) {
        return json!({"apiVersion": 1, "entries": entries});
    }
    let rel = |p: &str| modyaml::ui_rel(p).unwrap_or(p).to_string();
    let mut v = json!({"apiVersion": 2, "entries": entries});
    if !m.home.is_empty() {
        let home: Vec<Value> = m
            .home
            .iter()
            .map(|w| {
                let mut e = json!({"id": w.id, "title": w.title, "sizes": w.sizes, "main": rel(&w.main)});
                if let Some(c) = &w.coin {
                    e["coin"] = json!(c);
                }
                e
            })
            .collect();
        v["home"] = home.into();
    }
    if let Some(l) = &m.layout {
        v["layout"] = json!({"id": l.id, "title": l.title, "main": rel(&l.main)});
    }
    if let Some(p) = &m.palette {
        v["palette"] = serde_json::to_value(p).expect("json serializes");
    }
    v
}

fn io(p: &Path, e: impl std::fmt::Display) -> Vec<Finding> {
    vec![Finding::error("io", &format!("{}: {e}", p.display()))]
}

/// Every non-directory under `dir` as `/`-joined relative paths.
fn walk(dir: &Path, rel: &str, out: &mut Vec<String>) -> Result<(), Vec<Finding>> {
    for e in std::fs::read_dir(dir).map_err(|e| io(dir, e))? {
        let e = e.map_err(|e| io(dir, e))?;
        let name = e.file_name().to_string_lossy().into_owned();
        let r = if rel.is_empty() { name } else { format!("{rel}/{name}") };
        if e.file_type().map_err(|x| io(dir, x))?.is_dir() {
            walk(&e.path(), &r, out)?;
        } else {
            out.push(r);
        }
    }
    Ok(())
}

/// Checks the `app:` block.
fn check_app(dir: &Path, m: &ModYaml, app: &App) -> Result<(), Vec<Finding>> {
    let err = |rule: &str, msg: String| vec![Finding::error(rule, &msg)];
    if app.rows.is_empty() && !app.background {
        return Err(err("rows", "`app.rows` is empty: list apps and/or entertainment, or set background: true".into()));
    }
    let main = app.entry.strip_prefix("ui/").filter(|r| !r.is_empty() && !r.contains("..") && !r.starts_with('/'));
    let Some(main) = main else {
        return Err(err("entry", format!("app.entry {:?} must be a path under ui/", app.entry)));
    };
    if !dir.join("ui").join(main).is_file() {
        return Err(err("entry-missing", format!("app.entry {} does not exist", app.entry)));
    }
    for e in app_rows(m) {
        let id = e["id"].as_str().unwrap_or("");
        if id.len() > 32 {
            return Err(err("hmi-id", format!("HMI id {id:?} is longer than 32 chars: shorten `name`")));
        }
    }
    Ok(())
}

/// Stages `payload/ui/**` (hmi.json always regenerated) and adds one jailed `new` entry per file.
/// A project without a `ui/` directory (a palette-only skin) ships just `hmi.json`.
fn ui_entries(dir: &Path, m: &ModYaml, stage: &Path, entries: &mut Vec<Value>) -> Result<(), Vec<Finding>> {
    let hmi = hmi_entries(m);
    let ui = dir.join("ui");
    let mut files = Vec::new();
    if ui.is_dir() {
        walk(&ui, "", &mut files)?;
    }
    files.retain(|f| f != "hmi.json");
    files.push("hmi.json".into());
    files.sort();
    for f in &files {
        let dst = stage.join("payload/ui").join(f);
        std::fs::create_dir_all(dst.parent().unwrap_or(stage)).map_err(|e| io(&dst, e))?;
        if f == "hmi.json" {
            let text = serde_json::to_vec(&hmi).expect("json serializes");
            std::fs::write(&dst, text).map_err(|e| io(&dst, e))?;
        } else {
            std::fs::copy(ui.join(f), &dst).map_err(|e| io(&dst, e))?;
        }
        entries.push(json!({"live": format!("ui/{f}"), "payload": format!("payload/ui/{f}"),
            "mode": "0644", "owner": "1000:1000", "type": "new", "apply": "whole-file"}));
    }
    Ok(())
}

/// `native:`: each bin ships at 0755, and both SM files get one identical `<service>` per entry,
/// inserted after `jcixmad`. On demand by default (the Store starts it while the HMI part claims
/// it); with `autorun: true` the system manager starts it at boot, after the HMI stage.
fn native_entries(dir: &Path, m: &ModYaml, stage: &Path, entries: &mut Vec<Value>) -> Result<(), Vec<Finding>> {
    if m.native.is_empty() {
        return Ok(());
    }
    let mut ops = Vec::new();
    for n in &m.native {
        let payload = format!("payload/{}", n.bin);
        let dst = stage.join(&payload);
        std::fs::create_dir_all(dst.parent().unwrap_or(stage)).map_err(|e| io(&dst, e))?;
        std::fs::copy(dir.join(&n.bin), &dst).map_err(|e| io(&dst, e))?;
        entries.push(json!({"live": n.bin, "payload": payload,
            "mode": "0755", "owner": "1000:1000", "type": "new", "apply": "whole-file"}));
        let (autorun, tail) = if n.autorun {
            ("yes", "><dependency type=\"service\" value=\"stage_3\"/></service>")
        } else {
            ("no", "/>")
        };
        let node = format!(
            "<service type=\"process\" name=\"{}\" path=\"/data_persist/cmu-re/pkg/{}/{}\" autorun=\"{autorun}\" reset_board=\"no\" retry_count=\"3\"{tail}",
            n.service, m.name, n.bin
        );
        ops.push(json!({"insert": {"xpath": "//services/service[@name='jcixmad']", "position": "after", "node": node}}));
    }
    let body = serde_json::to_vec(&json!({"ops": ops})).expect("json serializes");
    for live in rvp::smsvc::SM_FILES {
        let Some((mode, owner)) = baseline::mode_of(live) else {
            return Err(vec![Finding::error("stock-path", &format!("{live} has no mode in the stock baseline list"))]);
        };
        let payload = format!("payload/stock{live}.json");
        let dst = stage.join(&payload);
        std::fs::create_dir_all(dst.parent().unwrap_or(stage)).map_err(|e| io(&dst, e))?;
        std::fs::write(&dst, &body).map_err(|e| io(&dst, e))?;
        entries.push(json!({"live": live, "payload": payload, "mode": mode, "owner": owner,
            "type": "modify", "apply": "xml-node", "reason": "registers the package's background service"}));
    }
    Ok(())
}

pub fn build(dir: &Path) -> Result<PathBuf, Vec<Finding>> {
    let found = crate::lint::run(dir);
    if crate::lint::has_errors(&found) {
        return Err(found);
    }
    let m = modyaml::load(dir)?;
    let err = |rule: &str, msg: String| vec![Finding::error(rule, &msg)];
    let stage = dir.join(".revised").join("stage");
    let _ = std::fs::remove_dir_all(&stage);
    let mut entries = Vec::new();
    // `parse` refuses a project with no app, changes, widgets, layout or native services.
    if let Some(app) = &m.app {
        check_app(dir, &m, app)?;
    }
    if m.app.is_some() || home_v2(&m) {
        ui_entries(dir, &m, &stage, &mut entries)?;
    }
    for (i, c) in m.changes.iter().enumerate() {
        // lint already refused a live outside the md5 list; never fall back to a default mode
        let Some((mode, owner)) = baseline::mode_of(&c.live) else {
            return Err(err("stock-path", format!("{} has no mode in the stock baseline list", c.live)));
        };
        // variants of one file share the live path, so they are told apart by their place in the list
        let nth = c.when.as_ref().map_or(String::new(), |_| format!(".{i}"));
        let payload = format!("payload/stock{}{nth}", c.live);
        let dst = stage.join(&payload);
        std::fs::create_dir_all(dst.parent().unwrap_or(&stage)).map_err(|e| io(&dst, e))?;
        std::fs::copy(dir.join(&c.file), &dst).map_err(|e| io(&dst, e))?;
        let apply = match c.apply {
            ChangeApply::WholeFile => "whole-file",
            ChangeApply::ThreeWay => "3way",
            ChangeApply::Binary => "binary",
        };
        let mut e = json!({"live": c.live, "payload": payload, "mode": mode, "owner": owner,
            "type": "modify", "apply": apply, "reason": c.reason});
        if c.over {
            e["over"] = true.into();
        }
        if let Some(w) = &c.when {
            e["when"] = w.as_str().into();
        }
        entries.push(e);
    }
    native_entries(dir, &m, &stage, &mut entries)?;
    let description = m.app.as_ref().map_or(&m.name, |a| &a.title);
    // note: author/minDaemon are fixed until mod.yaml grows those keys.
    let mut manifest = json!({"formatVersion": 1, "name": m.name, "version": m.version, "author": "unknown",
        "targetCMU": m.target_cmu, "category": m.category(), "description": description, "minDaemon": "0.1.0",
        "depends": m.depends, "conflicts": m.conflicts, "provides": m.provides, "files": entries});
    // the HMI reads stock files and the widget registry at start only
    if m.restart || !m.changes.is_empty() || !m.native.is_empty() {
        manifest["restart"] = true.into();
    }
    if let Some(c) = &m.config {
        manifest["config"] = c.clone();
    }
    let rv = |e: rvp::RvpError| err("pack", e.to_string());
    let parsed = rvp::manifest::Manifest::parse(&serde_json::to_vec(&manifest).expect("json serializes")).map_err(rv)?;
    let mj = stage.join("manifest.json");
    std::fs::write(&mj, parsed.to_canonical_json().map_err(rv)?).map_err(|e| io(&mj, e))?;

    // same as `rvp-pack <src> <out>` without --sig. The daemon runs the stock-path check
    // (`check_stock`) against the unit's file list at install.
    let core = rvp::pack::pack_dir(&stage).map_err(rv)?;
    rvp::pack::check_signable(&core).map_err(rv)?;
    let bytes = rvp::container::container_write(&core, None).map_err(rv)?;
    let out = dir.join("dist").join(format!("{}-{}.rvp", m.name, m.version));
    std::fs::create_dir_all(out.parent().unwrap_or(dir)).map_err(|e| io(&out, e))?;
    std::fs::write(&out, bytes).map_err(|e| io(&out, e))?;
    let _ = std::fs::remove_dir_all(&stage);
    Ok(out)
}
