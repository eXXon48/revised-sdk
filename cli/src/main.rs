use revised_sdk::{baseline, build, engine, lint, local, new, preview, report, setup, unit};
use serde_json::json;
use std::path::PathBuf;

fn main() {
    std::process::exit(run(std::env::args().skip(1).collect()));
}

fn run(args: Vec<String>) -> i32 {
    let (mut json, mut eng, mut dir) = (false, None, None);
    let mut rest = Vec::new();
    let mut it = args.iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--json" => json = true,
            "--engine" => eng = it.next().cloned(),
            "-C" => dir = it.next().map(PathBuf::from),
            _ => rest.push(a.clone()),
        }
    }
    let Some(cmd) = rest.first().cloned() else {
        return report::env_error_in(
            json,
            "revised-sdk",
            "usage: revised-sdk [--json] [--engine podman|docker] [-C dir] <command>",
        );
    };
    if cmd == "setup" || cmd == "opera" {
        return host_command(&rest, json, eng.as_deref());
    }
    let project = dir.unwrap_or_else(|| std::env::current_dir().unwrap_or_default());
    if cmd == "preview" {
        return preview_command(&rest, json, eng.as_deref(), &project);
    }
    if cmd == "push" || cmd == "unit" {
        return unit::command(&rest, json, &project);
    }
    if cmd == "baseline" {
        return match rest.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
            ["baseline", "check", d] => baseline::check_cmd(&project, std::path::Path::new(d), baseline::LIST).emit(json),
            ["baseline", "png-size", live] => png_size(live, json),
            ["baseline", "import", f] => import_cmd(&project, f, false, json, eng.as_deref()),
            ["baseline", "import", f, "--replace"] | ["baseline", "import", "--replace", f] => import_cmd(&project, f, true, json, eng.as_deref()),
            _ => report::env_error_in(json, "baseline", "usage: revised-sdk baseline check <dir> | import <rootfs.tar> [--replace] | png-size <live>"),
        };
    }
    if cmd == "delta" {
        return delta_cmd(&rest[1..], json, &project);
    }
    if cmd == "new" || cmd == "build" || cmd == "lint" {
        return project_command(&rest, json, &project);
    }
    report::env_error_in(
        json,
        &cmd,
        &format!("unknown command {cmd:?} (setup, opera, new, build, lint, delta, baseline, preview, push, unit)"),
    )
}

/// `delta <stock-file> <new-file> <out>`: the binary diff a `changes:` entry with `apply: binary` ships.
fn delta_cmd(args: &[String], json: bool, project: &std::path::Path) -> i32 {
    let [stock, new, out] = args else {
        return report::env_error_in(json, "delta", "usage: revised-sdk delta <stock-file> <new-file> <out>");
    };
    let read = |f: &String| std::fs::read(project.join(f)).map_err(|e| format!("{f}: {e}"));
    let made = read(stock).and_then(|s| Ok(rvp::delta::make(&s, &read(new)?)));
    let r = made.and_then(|d| std::fs::write(project.join(out), &d).map(|()| d.len()).map_err(|e| format!("{out}: {e}")));
    match r {
        Ok(n) => {
            if !json {
                println!("{out}: {n} bytes");
            }
            report::Report::new("delta", json!({"path": out, "size": n}), vec![]).emit(json)
        }
        Err(m) => report::env_error_in(json, "delta", &m),
    }
}

/// `baseline import <tar> [--replace]`: unpack the rootfs into the engine volume and verify it.
fn import_cmd(project: &std::path::Path, file: &str, replace: bool, json: bool, eng: Option<&str>) -> i32 {
    let cmd = "baseline import";
    let e = match engine::detect(eng) {
        Ok(e) => e,
        Err(m) => return report::env_error_in(json, cmd, &m),
    };
    let o = baseline::ImportOpts { engine: &e, volume: baseline::BASELINE_VOLUME, file: std::path::Path::new(file), replace, list: baseline::LIST };
    match baseline::import(project, &o) {
        Ok(r) => {
            if r.ok && !json {
                println!("baseline imported into volume {}", baseline::BASELINE_VOLUME);
            }
            r.emit(json)
        }
        Err(m) => report::env_error_in(json, cmd, &m),
    }
}

/// `baseline png-size <live>`: the stock PNG's pixel size, `W H` in plain mode.
fn png_size(live: &str, json: bool) -> i32 {
    let cmd = "baseline png-size";
    match baseline::png_size(live) {
        Some((w, h)) if !json => {
            println!("{w} {h}");
            0
        }
        Some((w, h)) => report::Report::new(cmd, json!({"width": w, "height": h}), vec![]).emit(true),
        None => {
            let f = report::Finding::error("stock-path", &format!("{live} is not a PNG of the stock baseline list"));
            report::Report::new(cmd, json!({}), vec![f]).emit(json)
        }
    }
}

/// Commands that run on the host (they manage the image itself).
fn host_command(rest: &[String], json: bool, eng: Option<&str>) -> i32 {
    let val = |flag: &str| rest.iter().position(|a| a == flag).and_then(|i| rest.get(i + 1)).map(PathBuf::from);
    let has = |flag: &str| rest.iter().any(|a| a == flag);
    let engine = engine::detect(eng).ok();
    if rest[0] == "setup" {
        let (store, sdk) = (val("--store"), val("--sdk"));
        return setup::setup(&setup::SetupOpts {
            store: store.as_deref(),
            sdk: sdk.as_deref(),
            engine: engine.as_ref(),
            dry_run: has("--dry-run"),
            json,
        });
    }
    if rest.get(1).map(String::as_str) != Some("install") {
        return report::env_error_in(json, "opera", "usage: revised-sdk opera install [--host|--image]");
    }
    let os = std::env::consts::OS;
    let dir = match setup::host_dir(os, &|k| std::env::var(k).ok()) {
        Ok(d) => d,
        Err(m) => return report::env_error_in(json, "opera install", &m),
    };
    setup::opera_install(&setup::OperaOpts {
        manifest: setup::OPERA_MANIFEST,
        os,
        image: !has("--host"),
        host_dir: dir,
        engine: engine.as_ref(),
        json,
        fetch: &setup::curl_fetch,
    })
}

/// Commands that read and write the project on the host (no container needed).
fn project_command(rest: &[String], json: bool, project: &std::path::Path) -> i32 {
    let (cmd, result) = match rest.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        ["new", tpl, name] => ("new", new::new_project(project, tpl, name)),
        ["new", ..] => return report::env_error_in(json, "new", "usage: revised-sdk new <template> <name>"),
        ["build"] => ("build", build::build(project)),
        ["lint"] => return report::Report::new("lint", json!({}), lint::run(project)).emit(json),
        _ => return report::env_error_in(json, "build", "usage: revised-sdk build"),
    };
    match result {
        Ok(p) => {
            let shown = p.strip_prefix(project).unwrap_or(&p).to_string_lossy().replace(std::path::MAIN_SEPARATOR, "/");
            report::Report::new(cmd, json!({"path": shown}), vec![]).emit(json)
        }
        Err(f) => report::Report::new(cmd, json!({}), f).emit(json),
    }
}

/// How to read the Opera license (`/opera/*/LICENSE` = the `LICENSE` file in the unpacked Opera dir of the volume).
fn opera_license_help(detected: Option<&engine::Engine>) -> String {
    let name = match detected.map(|e| e.kind) {
        Some(engine::Kind::Docker) => "docker",
        _ => "podman",
    };
    format!(
        "Opera 12.10 comes under its own license. Read it with `{name} run --rm -v {}:/opera:ro {} sh -c 'cat /opera/*/LICENSE'`, then add --accept-opera-license to accept it on this machine",
        revised_sdk::setup::OPERA_VOLUME,
        engine::image_tag()
    )
}

/// `preview up|restart|down|url|eval|shot|logs|key|ctx`: drives the preview container from the host.
fn preview_command(rest: &[String], json: bool, eng: Option<&str>, project: &std::path::Path) -> i32 {
    const USAGE: &str = "usage: revised-sdk preview up [--accept-opera-license] [--stock [dir]] [--vnc [--vnc-port n]] | restart | down | url | eval '<js>' | shot <file.png> | logs [n] | key <name> | ctx <uiaId> <ctxtId>";
    let sub = rest.get(1).map(String::as_str).unwrap_or("");
    let cmd = format!("preview {sub}");
    let arg = rest.get(2).map(String::as_str);
    let accept = rest.iter().any(|a| a == "--accept-opera-license");
    if !matches!(sub, "up" | "restart" | "down" | "url" | "eval" | "shot" | "logs" | "key" | "ctx")
        || (arg.is_none() && matches!(sub, "eval" | "shot" | "key"))
        || (sub == "ctx" && rest.len() != 4)
    {
        return report::env_error_in(json, "preview", USAGE);
    }
    // --stock [dir]: the dir, else what `baseline import` / `baseline check` recorded in .revised/local.toml
    let stock_flag = rest.iter().position(|a| a == "--stock");
    let stock_pick = stock_flag.map(|i| {
        let explicit = rest.get(i + 1).filter(|d| !d.starts_with("--")).map(PathBuf::from);
        baseline::resolve_stock(explicit, &local::load(project))
    });
    let stock = match stock_pick {
        None => None,
        Some(None) => {
            return report::env_error_in(json, &cmd, "--stock needs a baseline: `--stock <dir>`, or run `revised-sdk baseline import <rootfs.tar>` or `baseline check <dir>` first");
        }
        Some(Some(s)) => Some(s),
    };
    let vnc_port = match rest.iter().position(|a| a == "--vnc-port").map(|i| rest.get(i + 1).and_then(|p| p.parse::<u16>().ok())) {
        None => 5900,
        Some(Some(p)) if p > 0 => p,
        Some(_) => return report::env_error_in(json, &cmd, "--vnc-port needs a port number (1-65535)"),
    };
    let vnc = rest.iter().any(|a| a == "--vnc").then_some(vnc_port);
    let warnings = match &stock {
        Some(baseline::Stock::Dir(d)) => preview::stock_warnings(d),
        _ => vec![],
    };
    let stock_src = match &stock {
        None => None,
        Some(baseline::Stock::Volume(v)) => Some(v.clone()),
        Some(baseline::Stock::Dir(d)) => match preview::stock_source(d) {
            Ok(s) => Some(s),
            Err(m) => return report::env_error_in(json, &cmd, &m),
        },
    };
    if sub == "up" && !accept {
        return report::env_error_in(json, &cmd, &opera_license_help(engine::detect(eng).ok().as_ref()));
    }
    let e = match engine::detect(eng) {
        Ok(e) => e,
        Err(m) => return report::env_error_in(json, &cmd, &m),
    };
    let arg = arg.unwrap_or("");
    // (text for plain mode, data for --json)
    let r: Result<(String, serde_json::Value), String> = match sub {
        "up" => preview::up(&e, project, &preview::UpOpts { opera: true, stock: stock_src, vnc }).map(|u| {
            let c = format!("triggers: {}", preview::CONSOLE_URL);
            match vnc {
                Some(p) => (
                    format!("{u}\n{}\n{c}", preview::vnc_line(p)),
                    json!({"url": u, "vnc": format!("vnc://127.0.0.1:{p}"), "console": preview::CONSOLE_URL}),
                ),
                None => (format!("{u}\n{c}"), json!({"url": u, "console": preview::CONSOLE_URL})),
            }
        }),
        "ctx" => preview::ctx(&e, arg, &rest[3]).map(|_| (format!("ctx {arg} {}", rest[3]), json!({"uiaId": arg, "ctxtId": rest[3]}))),
        "restart" => preview::restart(&e, project).map(|_| ("preview restart".into(), json!({}))),
        "down" => preview::down(&e).map(|_| ("preview down".into(), json!({}))),
        "url" => preview::url(&e).map(|u| (u.clone(), json!({"url": u}))),
        "eval" => preview::eval(&e, arg).map(|v| (v.clone(), json!({"result": v}))),
        "shot" => preview::shot(&e, project, arg).map(|p| {
            let p = p.to_string_lossy().replace(std::path::MAIN_SEPARATOR, "/");
            (p.clone(), json!({"path": p}))
        }),
        "logs" => preview::logs(&e, arg.parse().unwrap_or(30)).map(|l| (l.join("\n"), json!({"lines": l}))),
        _ => preview::key(&e, arg).map(|c| (format!("key {arg} ({c})"), json!({"key": arg, "code": c}))),
    };
    match r {
        Ok((text, data)) => {
            if json {
                report::Report::new(&cmd, data, warnings).emit(true)
            } else {
                for w in &warnings {
                    eprintln!("warning[{}]: {}", w.rule, w.msg);
                }
                println!("{text}");
                0
            }
        }
        Err(m) => match m.strip_prefix(preview::ENV) {
            Some(env) => report::env_error_in(json, &cmd, env),
            None => {
                let mut f = warnings;
                f.insert(0, report::Finding::error(sub, &m));
                report::Report::new(&cmd, json!({}), f).emit(json)
            }
        },
    }
}
