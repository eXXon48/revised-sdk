//! `baseline check`: md5 of every file in the published list against a stock rootfs dir.
//! The embedded list holds Mazda path names and hashes only, never file content.
use crate::engine::{abs_host_path, ensure_image, image_tag, Engine};
use crate::local;
use crate::report::{Finding, Report};
use md5::{Digest, Md5};
use serde_json::json;
use std::io::Read;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub const LIST: &str = include_str!("../../baseline/74.00.324A.md5");
pub const PNG_SIZES: &str = include_str!("../../baseline/74.00.324A.png-sizes");
pub const MODES: &str = include_str!("../../baseline/74.00.324A.modes");
/// `<target> <link>` per line; a relative target is relative to the link's directory.
pub const LINKS: &str = include_str!("../../baseline/74.00.324A.links");

/// Is `path` a regular file of the stock baseline (an entry of the md5 list)?
pub fn in_md5_list(path: &str) -> bool {
    in_md5(LIST, path)
}

/// Is `path` an entry of the md5 list `list` (`<md5>  <path>` lines)?
pub fn in_md5(list: &str, path: &str) -> bool {
    list.lines().filter_map(|l| l.split_once("  ")).any(|(_, p)| p == path)
}

/// Pixel size `(width, height)` of a stock PNG, from the published list.
pub fn png_size(path: &str) -> Option<(u32, u32)> {
    PNG_SIZES.lines().find_map(|l| {
        let mut it = l.split(' ');
        (it.next()? == path).then_some(())?;
        Some((it.next()?.parse().ok()?, it.next()?.parse().ok()?))
    })
}

/// `(mode, "uid:gid")` of a stock file, e.g. `("0644", "1000:1000")`.
pub fn mode_of(path: &str) -> Option<(String, String)> {
    MODES.lines().find_map(|l| {
        let mut it = l.splitn(3, ' ');
        let (m, o) = (it.next()?, it.next()?);
        (it.next()? == path).then(|| (m.to_string(), o.to_string()))
    })
}

fn md5_file(p: &Path) -> std::io::Result<String> {
    let mut f = std::fs::File::open(p)?;
    let (mut h, mut buf) = (Md5::new(), [0u8; 65536]);
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Warn when `dir` looks like a Windows drive (the rootfs needs symlinks and modes).
pub fn ntfs_hint(dir: &Path) -> Option<Finding> {
    let s = dir.to_string_lossy();
    let b = s.as_bytes();
    let win = b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/');
    let r = s.strip_prefix("/mnt").unwrap_or(&s).as_bytes();
    let posix_mount = r.len() >= 2 && r[0] == b'/' && r[1].is_ascii_alphabetic() && (r.len() == 2 || r[2] == b'/');
    (win || posix_mount).then(|| {
        Finding::warning(
            "ntfs",
            "baseline dir is on a Windows drive; extract the rootfs onto a POSIX file system (symlinks and modes are needed)",
        )
    })
}

/// Hash every `<md5>  /<path>` entry of `list` under `dir`. A symlink is followed only
/// if it stays inside `dir`; otherwise the file counts as missing.
pub fn check(dir: &Path, list: &str) -> Report {
    let root = std::fs::canonicalize(dir).ok();
    let (mut n, mut missing, mut mismatch) = (0, vec![], vec![]);
    for (want, path) in list.lines().filter_map(|l| l.split_once("  ")) {
        n += 1;
        let p = dir.join(path.trim_start_matches('/'));
        let inside = match (&root, std::fs::canonicalize(&p)) {
            (Some(r), Ok(c)) => c.starts_with(r),
            _ => false,
        };
        match if inside { md5_file(&p).ok() } else { None } {
            None => missing.push(path.to_string()),
            Some(got) if got != want => mismatch.push(path.to_string()),
            _ => {}
        }
    }
    findings("baseline check", n, missing, mismatch)
}

fn findings(cmd: &str, n: usize, missing: Vec<String>, mismatch: Vec<String>) -> Report {
    let errs = missing
        .iter()
        .map(|p| ("baseline-missing", p, "file missing from the baseline"))
        .chain(mismatch.iter().map(|p| ("baseline-mismatch", p, "md5 differs from the published baseline")))
        .map(|(rule, p, m)| Finding { file: Some(p.clone()), ..Finding::error(rule, m) })
        .collect();
    Report::new(cmd, json!({"checked": n, "missing": missing, "mismatch": mismatch}), errs)
}

/// `check` + ntfs hint; on ok records the absolute dir in the project's `.revised/local.toml`.
pub fn check_cmd(project: &Path, dir: &Path, list: &str) -> Report {
    let mut r = check(dir, list);
    r.errors.extend(ntfs_hint(dir));
    if r.ok {
        let abs = std::path::absolute(dir).unwrap_or_else(|_| dir.to_path_buf());
        let mut l = local::load(project);
        l.baseline = Some(abs);
        if let Err(e) = local::save(project, &l) {
            r.errors.push(Finding::warning("local-toml", &format!("cannot record baseline path: {e}")));
        }
    }
    r
}

/// Engine volume that `baseline import` fills and `preview up --stock` mounts.
pub const BASELINE_VOLUME: &str = "revised-sdk-baseline";

/// Where the stock GUI comes from.
#[derive(Debug, PartialEq, Eq)]
pub enum Stock {
    Dir(PathBuf),
    Volume(String),
}

/// What `--stock` mounts: an explicit dir wins, then the imported volume, then the dir
/// `baseline check` recorded. None = nothing to use.
pub fn resolve_stock(explicit: Option<PathBuf>, l: &local::Local) -> Option<Stock> {
    explicit
        .map(Stock::Dir)
        .or_else(|| l.baseline_volume.clone().map(Stock::Volume))
        .or_else(|| l.baseline.clone().map(Stock::Dir))
}

/// Unpack a rootfs tarball into the volume. GNU tar detects compression on its own.
pub fn import_args(tag: &str, volume: &str, dl_dir: &str, file: &str) -> Vec<String> {
    let s = String::from;
    vec![
        s("run"),
        s("--rm"),
        s("-v"),
        format!("{volume}:/stock"),
        s("-v"),
        format!("{dl_dir}:/dl:ro"),
        s(tag),
        s("tar"),
        s("-xpf"),
        format!("/dl/{file}"),
        s("--numeric-owner"),
        s("-C"),
        s("/stock"),
    ]
}

/// Check the volume with the image's own `md5sum`; the list comes in on stdin.
pub fn verify_args(tag: &str, volume: &str) -> Vec<String> {
    let s = String::from;
    vec![s("run"), s("--rm"), s("-i"), s("-v"), format!("{volume}:/stock:ro"), s(tag), s("sh"), s("-c"), s("cd /stock && md5sum -c -")]
}

/// The list with paths relative to the volume root (`md5sum -c` runs in `/stock`).
pub fn relative_list(list: &str) -> String {
    list.lines().filter_map(|l| l.split_once("  /")).map(|(h, p)| format!("{h}  {p}\n")).collect()
}

/// `Ok(true)` = delete the existing volume first. Only `--replace` may destroy a volume.
pub fn guard(volume: &str, exists: bool, replace: bool) -> Result<bool, String> {
    if exists && !replace {
        return Err(format!("volume {volume} already exists: pass --replace to delete it and import again"));
    }
    Ok(exists)
}

/// Turn `md5sum -c` output into the same findings `check` gives for a directory.
pub fn parse_md5sum(out: &str, list: &str) -> Report {
    let (mut missing, mut mismatch) = (vec![], vec![]);
    for l in out.lines() {
        if let Some(p) = l.strip_suffix(": FAILED open or read") {
            missing.push(format!("/{p}"));
        } else if let Some(p) = l.strip_suffix(": FAILED") {
            mismatch.push(format!("/{p}"));
        }
    }
    let n = list.lines().filter(|l| l.contains("  /")).count();
    findings("baseline import", n, missing, mismatch)
}

pub struct ImportOpts<'a> {
    pub engine: &'a Engine,
    pub volume: &'a str,
    pub file: &'a Path,
    pub replace: bool,
    pub list: &'a str,
}

fn engine_ok(e: &Engine, args: &[&str]) -> bool {
    Command::new(&e.bin).args(args).output().map(|o| o.status.success()).unwrap_or(false)
}

/// Read the answer of `volume inspect`: only the engine's own not-found message means the
/// volume is absent. Any other failure is an error, never an absence, so the refusal guard
/// cannot be skipped by a flaky engine. podman says "no such volume", docker "No such volume".
pub fn volume_exists(success: bool, stderr: &str) -> Result<bool, String> {
    if success {
        Ok(true)
    } else if stderr.to_lowercase().contains("no such volume") {
        Ok(false)
    } else {
        Err(format!("cannot tell whether the volume exists: {}", stderr.trim()))
    }
}

/// Label that marks a volume as created by this very run.
const OWNER_LABEL: &str = "revised-sdk.import";

fn run_token() -> String {
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("{}-{t}", std::process::id())
}

/// Create the volume as its own step and prove it is ours: the create must succeed (podman
/// refuses an existing name) and the volume must carry this run's token (docker accepts an
/// existing name and keeps its old labels). Only after this may the run delete the volume.
fn create_owned(e: &Engine, vol: &str) -> Result<(), String> {
    let token = run_token();
    let label = format!("{OWNER_LABEL}={token}");
    let out = Command::new(&e.bin).args(["volume", "create", "--label", &label, vol]).output();
    match out {
        Ok(o) if o.status.success() => {}
        Ok(o) => return Err(format!("cannot create volume {vol} (it may have appeared meanwhile): {}", String::from_utf8_lossy(&o.stderr).trim())),
        Err(x) => return Err(format!("cannot run {}: {x}", e.bin.display())),
    }
    let fmt = format!("{{{{index .Labels \"{OWNER_LABEL}\"}}}}");
    let got = Command::new(&e.bin).args(["volume", "inspect", "--format", &fmt, vol]).output();
    match got {
        Ok(o) if o.status.success() && String::from_utf8_lossy(&o.stdout).trim() == token => Ok(()),
        _ => Err(format!("volume {vol} was not created by this run, leaving it alone")),
    }
}

/// Unpack `file` into the volume, verify it against the list, record it only if genuine.
/// Err = environment problem (exit 2); Ok(report) carries the findings. The volume is
/// removed beforehand only on `--replace`. A volume is removed afterwards only if this run
/// created it (see `create_owned`) and could not verify it; that is best effort, so a failed
/// removal can leave an unrecorded volume, which the next import refuses until `--replace`.
pub fn import(project: &Path, o: &ImportOpts) -> Result<Report, String> {
    let (e, vol) = (o.engine, o.volume);
    let probe = Command::new(&e.bin).args(["volume", "inspect", vol]).output().map_err(|x| format!("cannot run {}: {x}", e.bin.display()))?;
    let remove = guard(vol, volume_exists(probe.status.success(), &String::from_utf8_lossy(&probe.stderr))?, o.replace)?;
    if !o.file.is_file() {
        return Err(format!("{} is not a file", o.file.display()));
    }
    let abs = std::path::absolute(o.file).map_err(|x| format!("cannot resolve {}: {x}", o.file.display()))?;
    let dir = abs_host_path(abs.parent().ok_or("file has no directory")?)?;
    let name = abs.file_name().and_then(|n| n.to_str()).ok_or("file name is not UTF-8")?;
    let tag = image_tag();
    ensure_image(e, &tag)?;
    if remove {
        let mut l = local::load(project);
        if l.baseline_volume.as_deref() == Some(vol) {
            l.baseline_volume = None;
            local::save(project, &l).map_err(|x| format!("cannot clear the recorded baseline, keeping volume {vol}: {x}"))?;
        }
        if !engine_ok(e, &["volume", "rm", vol]) {
            return Err(format!("cannot remove volume {vol} (is a container using it?)"));
        }
    }
    create_owned(e, vol)?;
    let drop_new = || {
        engine_ok(e, &["volume", "rm", vol]);
    };
    if !matches!(Command::new(&e.bin).args(import_args(&tag, vol, &dir, name)).status(), Ok(s) if s.success()) {
        drop_new();
        return Err(format!("unpacking {} into volume {vol} failed", o.file.display()));
    }
    let mut child = Command::new(&e.bin)
        .args(verify_args(&tag, vol))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|x| format!("cannot run {}: {x}", e.bin.display()))?;
    let mut stdin = child.stdin.take().expect("piped");
    let input = relative_list(o.list);
    // md5sum reads the whole list before it prints anything, so writing first cannot deadlock
    stdin.write_all(input.as_bytes()).map_err(|x| x.to_string())?;
    drop(stdin);
    let out = child.wait_with_output().map_err(|x| x.to_string())?;
    let mut r = parse_md5sum(&String::from_utf8_lossy(&out.stdout), o.list);
    if r.ok && !out.status.success() {
        drop_new();
        return Err("the verification run failed without naming a file".into());
    }
    r.command = "baseline import".into();
    if r.ok {
        let mut l = local::load(project);
        l.baseline_volume = Some(vol.to_string());
        if let Err(x) = local::save(project, &l) {
            r.errors.push(Finding::warning("local-toml", &format!("cannot record baseline volume: {x}")));
        }
    } else {
        drop_new();
    }
    Ok(r)
}
