//! `revised-sdk preview`: a fake unit in one container (`revised-sdk-preview`): the real daemon in
//! test mode, the sim web server, Xvfb and headless Opera 12.10 (from the `revised-sdk-opera`
//! volume). Host side only; the container side is `preview/entry.sh`.
use crate::baseline;
use crate::build;
use crate::engine::{abs_host_path, ensure_image, image_tag, Engine, Kind};
use crate::modyaml;
use crate::report::Finding;
use crate::setup::OPERA_VOLUME;
use crate::unit;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

pub const CONTAINER: &str = "revised-sdk-preview";
pub const URL: &str = "http://127.0.0.1:8750/jci/gui/index.html";
/// The trigger console of the stock simulator: every screen and event of the loaded model, as buttons.
pub const CONSOLE_URL: &str = "http://127.0.0.1:8761/";
/// Local deadline for one ctl write (the in-container `timeout` is 3 s; `exec` itself can take seconds).
const CTL_SECS: u64 = 15;
const EVAL_SECS: u64 = 6;
const UP_SECS: u64 = 90;
/// opera.sh gives up after 20 s; the rest is the engine's `exec` overhead.
const RESTART_SECS: u64 = 30;
/// With `--stock`, Home appears about 21 s after Opera starts (the GUI waits for startup settings).
const HOME_SECS: u64 = 60;
/// What the container prints when the baseline has no stock GUI.
const NO_GUI: &str = "no /jci/gui/index.html in the baseline";
/// Prefix of an `Err` that is an environment problem (exit 2), not a failed check (exit 1).
pub const ENV: &str = "(env)";
const NOT_UP: &str = "preview is not running: `revised-sdk preview up`";

pub struct UpOpts {
    /// Start Opera. Off only for tests of the rest (Opera's license needs the developer's yes).
    pub opera: bool,
    /// Run the stock GUI from this baseline dir (engine mount source, see `stock_source`)
    /// instead of the stub page.
    pub stock: Option<String>,
    /// Publish a live view (VNC, no password) of the preview screen on this loopback port.
    pub vnc: Option<u16>,
}

/// The line `preview up --vnc` prints.
pub fn vnc_line(port: u16) -> String {
    format!("live view: vnc://127.0.0.1:{port} (no password, loopback only)")
}

/// Mount source for the baseline dir. A POSIX absolute path is kept as is: with podman machine
/// or Docker Desktop it can name a path inside the engine's Linux VM (where the rootfs keeps its
/// symlinks and modes). Anything else is resolved on the host.
pub fn stock_source(dir: &Path) -> Result<String, String> {
    let s = dir.to_string_lossy();
    if s.starts_with('/') {
        Ok(s.into_owned())
    } else {
        abs_host_path(dir)
    }
}

/// Warnings for a baseline dir: the same `ntfs` hint as `baseline check`.
pub fn stock_warnings(dir: &Path) -> Vec<Finding> {
    baseline::ntfs_hint(dir).into_iter().collect()
}

/// Stub control path for `preview ctx`: both ids are `[A-Za-z0-9_]+`.
pub fn ctx_path(uia: &str, ctxt: &str) -> Result<String, String> {
    let ok = |x: &str| !x.is_empty() && x.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_');
    if ok(uia) && ok(ctxt) {
        Ok(format!("/ctx/{uia}/{ctxt}"))
    } else {
        Err(format!("uiaId and ctxtId must be letters, digits or _, got {uia:?} {ctxt:?}"))
    }
}

/// Knob/key names -> keycodes the stub page and the HMI SDK understand.
pub fn keycode(name: &str) -> Option<u32> {
    Some(match name {
        "up" => 38,
        "down" => 40,
        "left" => 37,
        "right" => 39,
        "enter" => 13,
        "back" => 8,
        "home" => 72,
        _ => return None,
    })
}

pub fn b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16
            | (*c.get(1).unwrap_or(&0) as u32) << 8
            | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= c.len() {
                out.push(T[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// The ctl FIFO line the injector evals (`js:` prefix = DEV eval bridge).
pub fn eval_line(js: &str) -> String {
    format!("js:eval(atob(\"{}\"))", b64(js.as_bytes()))
}

fn is_reply(line: &str) -> bool {
    line.contains("\"control\":\"eval\"")
}

pub fn count_replies(log: &str) -> usize {
    log.lines().filter(|l| is_reply(l)).count()
}

/// The `n`th (0-based) eval reply in the log: `Ok(value)` / `Err(js error text)`.
pub fn reply(log: &str, n: usize) -> Option<Result<String, String>> {
    let l = log.lines().filter(|l| is_reply(l)).nth(n)?;
    let v: serde_json::Value = serde_json::from_str(&l[l.find('{')?..]).ok()?;
    let val = v["value"].as_str().unwrap_or("").to_string();
    Some(if v["action"] == "ok" {
        Ok(val)
    } else {
        Err(val)
    })
}

pub fn run_args(tag: &str, project: &str, rvp_rel: &str, o: &UpOpts) -> Vec<String> {
    let s = |x: &str| x.to_string();
    let mut a = vec![
        s("run"),
        s("-d"),
        s("--name"),
        s(CONTAINER),
        s("-p"),
        s("127.0.0.1:2777:2777"),
        s("-p"),
        s("127.0.0.1:8750:8750"),
        s("-p"),
        // the trigger console; it drives the simulator, so loopback only
        s("127.0.0.1:8761:8761"),
        s("-v"),
        format!("{project}:/work"),
        s("-v"),
        format!("{OPERA_VOLUME}:/opera:ro"),
        s("-e"),
        format!("RVP=/work/{rvp_rel}"),
        s("-e"),
        format!("START_OPERA={}", o.opera as u8),
    ];
    if let Some(dir) = &o.stock {
        // read-only: the container copies /jci/gui into its own writable layer
        a.extend([s("-v"), format!("{dir}:/stock:ro"), s("-e"), s("STOCK=1")]);
    }
    if let Some(port) = o.vnc {
        // loopback only: the view takes mouse and keyboard input and has no password
        a.extend([s("-p"), format!("127.0.0.1:{port}:5900"), s("-e"), s("VNC=1")]);
    }
    a.extend([s(tag), s("sh"), s("/opt/revised/preview/entry.sh")]);
    a
}

/// `shot` target: a `.png` path inside the project.
pub fn shot_target(rel: &str) -> Result<String, String> {
    // normalise first: on a POSIX host `..\x.png` is one file name, but the container shell sees `..`
    let rel = rel.replace('\\', "/");
    let p = Path::new(&rel);
    let bad = p.is_absolute()
        || p.components()
            .any(|c| matches!(c, std::path::Component::ParentDir));
    if bad || p.extension().is_none_or(|x| x != "png") || rel.contains('\'') {
        return Err(format!(
            "shot target must be a .png path inside the project, got {rel:?}"
        ));
    }
    Ok(rel)
}

fn engine_out(e: &Engine, args: &[&str]) -> Result<(bool, String), String> {
    let o = Command::new(&e.bin)
        .args(args)
        .output()
        .map_err(|x| format!("{ENV}cannot run {}: {x}", e.bin.display()))?;
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&o.stdout),
        String::from_utf8_lossy(&o.stderr)
    );
    Ok((o.status.success(), text))
}

fn running(e: &Engine) -> bool {
    matches!(engine_out(e, &["inspect", "-f", "{{.State.Running}}", CONTAINER]), Ok((true, t)) if t.trim() == "true")
}

fn logs_text(e: &Engine) -> String {
    engine_out(e, &["logs", CONTAINER])
        .map(|x| x.1)
        .unwrap_or_default()
}

fn tail_lines(text: &str, n: usize) -> String {
    let l: Vec<_> = text.lines().collect();
    l[l.len().saturating_sub(n)..].join("\n")
}

/// Build the project, replace the container, wait until it serves. Returns the page URL.
pub fn up(e: &Engine, project: &Path, o: &UpOpts) -> Result<String, String> {
    let tag = image_tag();
    ensure_image(e, &tag).map_err(|m| format!("{ENV}{m}"))?;
    if o.opera && !engine_out(e, &["volume", "inspect", OPERA_VOLUME])?.0 {
        return Err(format!(
            "{ENV}Opera is not installed: run `revised-sdk opera install --image`"
        ));
    }
    let rvp = build::build(project).map_err(|f| {
        f.iter()
            .map(|x| x.msg.clone())
            .collect::<Vec<_>>()
            .join("; ")
    })?;
    let rel = rvp
        .strip_prefix(project)
        .unwrap_or(&rvp)
        .to_string_lossy()
        .replace('\\', "/");
    // one sim per machine: replace whatever a crash or an earlier `up` left
    let _ = engine_out(e, &["rm", "-f", CONTAINER]);
    let mut args = run_args(
        &tag,
        &abs_host_path(project).map_err(|m| format!("{ENV}{m}"))?,
        &rel,
        o,
    );
    if e.kind == Kind::Podman {
        // `logs` is how eval replies are read: do not depend on journald being reachable
        args.splice(2..2, ["--log-driver".to_string(), "k8s-file".to_string()]);
    }
    let (ok, out) = engine_out(e, &args.iter().map(String::as_str).collect::<Vec<_>>())?;
    if !ok {
        return Err(format!(
            "{ENV}cannot start {CONTAINER} (is another sim on 127.0.0.1:2777, :8750 or :8761?): {}",
            out.trim()
        ));
    }
    let t0 = Instant::now();
    while t0.elapsed() < Duration::from_secs(UP_SECS) {
        std::thread::sleep(Duration::from_millis(500));
        let l = logs_text(e);
        if !running(e) {
            if l.contains(NO_GUI) {
                return Err(NO_GUI.into());
            }
            return Err(format!(
                "preview container stopped:\n{}",
                tail_lines(&l, 15)
            ));
        }
        if l.contains("[preview] installed") && (!o.opera || eval(e, "1").is_ok()) {
            return if o.stock.is_some() && o.opera { wait_home(e) } else { Ok(URL.into()) };
        }
    }
    Err(format!(
        "preview not ready after {UP_SECS}s:\n{}",
        tail_lines(&logs_text(e), 15)
    ))
}

/// The stock GUI is up once its framework reports the Home context.
fn wait_home(e: &Engine) -> Result<String, String> {
    let t0 = Instant::now();
    let mut last = String::new();
    while t0.elapsed() < Duration::from_secs(HOME_SECS) {
        match eval(e, "framework.getCurrCtxtId()") {
            Ok(v) if v == "HomeScreen" => return Ok(URL.into()),
            Ok(v) => last = v,
            Err(m) => last = m,
        }
        std::thread::sleep(Duration::from_secs(1));
    }
    Err(format!("stock GUI did not reach Home within {HOME_SECS}s (last: {last})"))
}

/// Switch the stock GUI to `<uiaId>/<ctxtId>` through the stub control port.
pub fn ctx(e: &Engine, uia: &str, ctxt: &str) -> Result<(), String> {
    let path = ctx_path(uia, ctxt)?;
    if !running(e) {
        return Err(NOT_UP.into());
    }
    let js = "require('http').request({host:'127.0.0.1',port:8761,path:process.argv[1],method:'POST'},\
              function(r){r.pipe(process.stdout)}).on('error',function(){console.log('no stub')}).end()";
    let (_, out) = engine_out(e, &["exec", CONTAINER, "node", "-e", js, &path])?;
    match out.trim() {
        "ok" => Ok(()),
        "no stub" => Err("preview is not running the stock GUI: `revised-sdk preview up --stock <dir>`".into()),
        "no mmui" => Err("the stock GUI is not connected to the stub sockets yet".into()),
        o => Err(format!("ctx failed: {o}")),
    }
}

/// Engine args for `preview restart`, in order: replace the installed package `name` with the one built at `rvp_rel` (the HMI SDK
/// reads its registry at page load, so the install must land before Opera starts), then restart Opera.
pub fn restart_steps(rvp_rel: &str, name: &str) -> [Vec<String>; 2] {
    let exec = |script: &[&str]| -> Vec<String> {
        ["exec", CONTAINER, "sh"].iter().chain(script).map(|x| x.to_string()).collect()
    };
    [
        exec(&["/opt/revised/preview/install.sh", &format!("/work/{rvp_rel}"), name]),
        exec(&["/opt/revised/preview/opera.sh", "restart"]),
    ]
}

/// Build the project, install the package into the running container, then restart Opera (a new
/// process, empty image cache; never a page reload). The stub keeps its state and the shown screen.
/// Returns once the GUI has reconnected to the stub. A failed build or install restarts nothing.
pub fn restart(e: &Engine, project: &Path) -> Result<(), String> {
    if !running(e) {
        return Err(NOT_UP.into());
    }
    let rvp = build::build(project).map_err(|f| {
        f.iter().map(|x| x.msg.clone()).collect::<Vec<_>>().join("; ")
    })?;
    let rel = rvp.strip_prefix(project).unwrap_or(&rvp).to_string_lossy().replace('\\', "/");
    let name = modyaml::load(project).map_err(|f| f[0].msg.clone())?.name;
    for args in restart_steps(&rel, &name) {
        unit::run(&e.bin.to_string_lossy(), &args, RESTART_SECS)?;
    }
    Ok(())
}

pub fn down(e: &Engine) -> Result<(), String> {
    engine_out(e, &["rm", "-f", CONTAINER]).map(|_| ())
}

pub fn url(e: &Engine) -> Result<String, String> {
    if running(e) {
        Ok(URL.into())
    } else {
        Err(NOT_UP.into())
    }
}

fn ctl(e: &Engine, line: &str) -> Result<(), String> {
    if !running(e) {
        return Err(NOT_UP.into());
    }
    // the FIFO open blocks while nobody reads it (daemon gone): GNU `timeout` ends it inside the
    // container, the local deadline ends the exec client if even that hangs
    let sh = "printf '%s\\n' \"$1\" > /tmp/rvp-ctl";
    let args: Vec<String> = ["exec", CONTAINER, "timeout", "3", "sh", "-c", sh, "sh", line]
        .map(String::from)
        .into();
    match unit::run(&e.bin.to_string_lossy(), &args, CTL_SECS) {
        Ok(_) => Ok(()),
        Err(m) if m.contains("failed (124)") || m.contains(unit::TIMED_OUT) => Err(
            "no reply from the page: the control pipe is not being read (is the preview daemon running?)".into(),
        ),
        Err(m) => Err(m),
    }
}

pub fn key(e: &Engine, name: &str) -> Result<u32, String> {
    let c = keycode(name)
        .ok_or_else(|| format!("unknown key {name:?} (up down left right enter back home)"))?;
    ctl(e, &c.to_string())?;
    Ok(c)
}

fn eval_within(e: &Engine, js: &str, secs: u64) -> Result<String, String> {
    let before = count_replies(&logs_text(e));
    ctl(e, &eval_line(js))?;
    let t0 = Instant::now();
    while t0.elapsed() < Duration::from_secs(secs) {
        if let Some(r) = reply(&logs_text(e), before) {
            return r.map_err(|m| format!("script error: {m}"));
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    Err(format!(
        "no reply from the page within {secs}s (is Opera running?)"
    ))
}

/// Eval `js` in the HMI page through the DEV eval bridge.
pub fn eval(e: &Engine, js: &str) -> Result<String, String> {
    // a page reload in the HMI reboots a real unit; `restart` is the way to get a fresh page
    if js.contains(".reload(") {
        return Err("refused: reloading the HMI page reboots a unit; use `preview restart`".into());
    }
    eval_within(e, js, EVAL_SECS)
}

/// Screenshot of the Xvfb screen, written to `<project>/<rel>` through the /work mount.
pub fn shot(e: &Engine, project: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel = shot_target(rel)?;
    if !running(e) {
        return Err(NOT_UP.into());
    }
    let dest = format!("/work/{rel}");
    let dir = dest.rsplit_once('/').map_or("/work", |d| d.0);
    let cmd = format!(
        "mkdir -p '{dir}' && import -display :99 -window root -crop 800x480+0+0 +repage '{dest}'"
    );
    let (ok, out) = engine_out(e, &["exec", CONTAINER, "sh", "-c", &cmd])?;
    if ok {
        Ok(project.join(rel))
    } else {
        Err(out.trim().to_string())
    }
}

/// Last `n` lines of daemon/sim output, then (when the page answers) the HMI log panel.
pub fn logs(e: &Engine, n: usize) -> Result<Vec<String>, String> {
    if !running(e) {
        return Err(NOT_UP.into());
    }
    let mut v: Vec<String> = tail_lines(&logs_text(e), n)
        .lines()
        .map(String::from)
        .collect();
    if let Ok(h) = eval_within(e, "document.getElementById('log').textContent", 2) {
        v.push("--- HMI log ---".into());
        v.extend(tail_lines(&h, n).lines().map(String::from));
    }
    Ok(v)
}
