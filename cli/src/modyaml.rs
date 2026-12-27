//! `mod.yaml`: the project description `build` compiles into a `.rvp`.
use crate::report::Finding;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// The only firmware a package may target.
pub const TARGET_CMU: &str = "74.00.324A";

/// Store package, and the first versions of it that know a feature: an older one drops an `xwide`
/// widget, refuses `apply: binary` and ignores `over` and `when`.
const STORE: &str = "cmu-re-store";
const STORE_XWIDE: &str = "1.19.0";
const STORE_LAYERS: &str = "1.22.0";

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Row {
    Apps,
    Entertainment,
}

/// Overlay chrome of an app. Absent = the HMI SDK's own 48 px header.
#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Chrome {
    /// Full screen under the stock StatusBarCtrl: the app draws its own title area.
    Statusbar,
}

impl Chrome {
    pub fn as_str(self) -> &'static str {
        match self {
            Chrome::Statusbar => "statusbar",
        }
    }
}

/// A stock menu entry this app answers for while it is installed.
#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Takeover {
    /// The Navigation entry: selecting it opens this app instead of the stock screen.
    Navigation,
}

impl Takeover {
    pub fn as_str(self) -> &'static str {
        match self {
            Takeover::Navigation => "navigation",
        }
    }
}

#[derive(Deserialize, Clone, Debug)]
pub struct App {
    pub title: String,
    pub entry: String,
    pub rows: Vec<Row>,
    #[serde(default)]
    pub background: bool,
    /// `statusbar` for a full-screen app under the stock status bar; absent = the SDK's own header.
    #[serde(default)]
    pub chrome: Option<Chrome>,
    /// Stock entry to answer for; one package per value, the daemon drops a second claim.
    #[serde(default)]
    pub takeover: Option<Takeover>,
}

/// How a change is applied to the stock file on the unit.
#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ChangeApply {
    WholeFile,
    ThreeWay,
    /// `file` is a binary diff from the stock file, made by `revised-sdk delta`.
    Binary,
}

/// One edit to a stock file: `file` (project path) replaces or patches `live` (absolute path on the unit).
#[derive(Deserialize, Clone, Debug)]
pub struct Change {
    pub live: String,
    pub file: String,
    pub apply: ChangeApply,
    pub reason: String,
    /// Lie over the package that owns the file instead of replacing that package.
    #[serde(default)]
    pub over: bool,
    /// With `over`: use this entry while an installed package meets the relation.
    #[serde(default)]
    pub when: Option<String>,
}

/// A native service (`native:` item): an executable of the project run by the system manager.
#[derive(Deserialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Native {
    /// System manager service name, `[A-Za-z0-9_]+`, claimed with `RevisedHMI.service(name)`.
    pub service: String,
    /// Project path of the executable (32-bit ARM ELF), shipped at mode 0755.
    pub bin: String,
    /// Start at boot after the HMI stage (`autorun="yes"`) instead of on demand.
    #[serde(default)]
    pub autorun: bool,
}

/// A Home widget (`home:` item): key `"<name>/<id>"`, drawn by the Home host in the listed shapes.
#[derive(Deserialize, Clone, Debug)]
pub struct Widget {
    pub id: String,
    pub title: String,
    /// Main-menu entry the widget belongs to, one of [`COINS`].
    #[serde(default)]
    pub coin: Option<String>,
    /// Slot shapes the widget can draw, a subset of [`SHAPES`].
    pub sizes: Vec<String>,
    /// Script under `ui/`, loaded at HMI start.
    pub main: String,
}

/// A Home layout (`layout:` block): replaces the stock Home screen while installed.
#[derive(Deserialize, Clone, Debug)]
pub struct LayoutDef {
    pub id: String,
    pub title: String,
    pub main: String,
}

/// Skin colours (`palette:` block), each `#RRGGBB`.
#[derive(Deserialize, Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Palette {
    pub accent: String,
    pub accent_dark: String,
    pub accent_light: String,
    pub accent_deep: String,
    pub focus: String,
    pub glow: String,
}

impl Palette {
    pub fn colors(&self) -> [(&'static str, &str); 6] {
        [
            ("accent", &self.accent),
            ("accentDark", &self.accent_dark),
            ("accentLight", &self.accent_light),
            ("accentDeep", &self.accent_deep),
            ("focus", &self.focus),
            ("glow", &self.glow),
        ]
    }
}

pub const COINS: [&str; 5] = ["navigation", "entertainment", "communication", "applications", "settings"];
/// The store's slot shapes, so lint and the widgets settings accept the same list.
pub use rvp::config::SHAPES;
/// The virtual package of the Home API host, and the version that has widgets, layouts and the palette.
pub const REVISED_HOME: &str = "revised-home";
pub const HOME_API: &str = "2";
/// The virtual package every layout provides and conflicts with: one layout at a time.
pub const HOME_LAYOUT: &str = "revised-home-layout";

/// Catalog categories a package may declare.
pub const CATEGORIES: [&str; 3] = ["Apps", "Skins", "System mods"];

#[derive(Deserialize, Clone, Debug)]
pub struct ModYaml {
    pub name: String,
    pub version: String,
    #[serde(rename = "targetCMU")]
    pub target_cmu: String,
    pub app: Option<App>,
    /// Native services: one SM service per entry, started on demand by the package's HMI code.
    #[serde(default)]
    pub native: Vec<Native>,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub changes: Vec<Change>,
    /// Catalog category; see [`ModYaml::category`] for the default.
    pub category: Option<String>,
    /// Package settings, copied as is into the manifest's `config` (the package checks validate it).
    pub config: Option<serde_json::Value>,
    /// Relations, Debian syntax (`name (>= 1), other`); checked by the manifest parser at build.
    #[serde(default)]
    pub depends: String,
    #[serde(default)]
    pub conflicts: String,
    #[serde(default)]
    pub provides: String,
    /// Ask for a head unit restart after install or update (implied by `changes:`).
    #[serde(default)]
    pub restart: bool,
    /// Home widgets (Home API v2).
    #[serde(default)]
    pub home: Vec<Widget>,
    /// Home layout (Home API v2).
    pub layout: Option<LayoutDef>,
    /// Skin colours (Home API v2).
    pub palette: Option<Palette>,
}

impl ModYaml {
    /// The declared category, or `Apps` for a project with an app and `System mods` without.
    pub fn category(&self) -> &str {
        match &self.category {
            Some(c) => c,
            None if self.app.is_some() => "Apps",
            None => "System mods",
        }
    }
}

/// A relative project path outside `ui/`. Checked by segment, so `./ui/x` or `ui/./x` cannot slip
/// into ui/; `/abs` and `a//b` give an empty segment.
fn project_path_outside_ui(f: &str) -> bool {
    !f.contains('\\') &&!f.split('/').any(|s| matches!(s, "" | "." | "..")) && f.split('/').next() != Some("ui")
}

/// Project names are package names and HMI ids: `[a-z0-9][a-z0-9-]{0,31}`.
pub fn valid_name(n: &str) -> bool {
    (1..=32).contains(&n.len())
        && n.as_bytes()[0] != b'-'
        && n.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// `main` of a widget or layout as a path relative to `ui/`, or `None` when it is not under `ui/`.
pub fn ui_rel(main: &str) -> Option<&str> {
    main.strip_prefix("ui/")
        .filter(|r| !r.contains('\\') && !r.split('/').any(|s| matches!(s, "" | "." | "..")))
}

fn home_id_ok(id: &str) -> bool {
    (1..=32).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Field rules shared by widgets and the layout; `what` names the item in the message.
fn item_errs(what: &str, id: &str, title: &str, main: &str) -> Vec<String> {
    let mut e = Vec::new();
    if !home_id_ok(id) {
        e.push(format!("{what} id {id:?} must be [a-z0-9-], 1 to 32 chars"));
    }
    if !(1..=24).contains(&title.chars().count()) {
        e.push(format!("{what} title {title:?} must be 1 to 24 chars"));
    }
    if ui_rel(main).is_none() {
        e.push(format!("{what} main {main:?} must be a path under ui/"));
    }
    e
}

/// True when `rel` is `revised-home` at Home API version 2 or later, with operator `op`.
fn home_rel(rel: &rvp::deps::Rel, op: rvp::deps::RelOp) -> bool {
    rel.name == REVISED_HOME && rel.ver.as_ref().is_some_and(|(o, v)| *o == op && rvp::deps::cmp_version(v, HOME_API).is_ge())
}

/// Versions end up in file names, remote paths and JSON: a strict charset keeps all three safe.
pub fn valid_version(v: &str) -> bool {
    (1..=64).contains(&v.len())
        && !v.starts_with(['.', '-'])
        && !v.contains("..")
        && v.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'+' | b'-'))
}

/// Parse and validate the shape.
pub fn parse(text: &str) -> Result<ModYaml, Vec<Finding>> {
    let m: ModYaml = serde_yaml::from_str(text).map_err(|e| {
        let f = Finding::error("mod-yaml", &e.to_string());
        vec![match e.location() {
            Some(l) => f.at("mod.yaml", l.line() as u32, l.column() as u32),
            None => f,
        }]
    })?;
    let mut errs = Vec::new();
    if !valid_name(&m.name) {
        errs.push(Finding::error("name", &format!("invalid name {:?}: use [a-z0-9][a-z0-9-]*, at most 32 chars", m.name)));
    }
    if !valid_version(&m.version) {
        errs.push(Finding::error(
            "version",
            &format!("invalid version {:?}: use [0-9A-Za-z.+-], at most 64 chars, not starting with `.` or `-`, no `..`", m.version),
        ));
    }
    if m.target_cmu != TARGET_CMU {
        errs.push(Finding::error(
            "target-cmu",
            &format!("targetCMU {:?} is not supported; the only supported value is {TARGET_CMU:?}", m.target_cmu),
        ));
    }
    for (i, n) in m.native.iter().enumerate() {
        let s = &n.service;
        if s.is_empty() || s.len() > 64 || !s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
            errs.push(Finding::error("native", &format!("native[{i}].service {s:?} must be [A-Za-z0-9_]+, at most 64 chars")));
        }
        if m.native[..i].iter().any(|p| p.service == *s) {
            errs.push(Finding::error("native", &format!("native[{i}].service {s:?} is listed twice")));
        }
        if !project_path_outside_ui(&n.bin) {
            errs.push(Finding::error(
                "native",
                &format!("native[{i}].bin {:?} must be a relative project path outside ui/, with `/` separators and no empty, `.` or `..` segments", n.bin),
            ));
        }
    }
    // an autorun service starts at boot; only on-demand ones need HMI code to claim them
    if m.native.iter().any(|n| !n.autorun) && m.app.is_none() {
        errs.push(Finding::error("native", "an on-demand `native:` service needs an `app:` block: the package's HMI code starts and stops it"));
    }
    if m.app.is_none() && m.changes.is_empty() && m.home.is_empty() && m.layout.is_none() && m.native.is_empty() {
        errs.push(Finding::error("no-app", "mod.yaml needs an `app:` block, a `changes:` list, `home:` widgets or a `layout:`"));
    }
    if let Some(c) = &m.category {
        if !CATEGORIES.contains(&c.as_str()) {
            errs.push(Finding::error("category", &format!("category {c:?} is not supported; use one of {CATEGORIES:?}")));
        }
    }
    for (field, v) in [("depends", &m.depends), ("conflicts", &m.conflicts)] {
        if let Err(e) = rvp::deps::parse_rels(v) {
            errs.push(Finding::error(field, &e.to_string()));
        }
    }
    if let Err(e) = rvp::deps::parse_provides(&m.provides) {
        errs.push(Finding::error("provides", &e.to_string()));
    }
    for (i, w) in m.home.iter().enumerate() {
        let what = format!("home[{i}]");
        let mut e = item_errs(&what, &w.id, &w.title, &w.main);
        if m.home[..i].iter().any(|p| p.id == w.id) {
            e.push(format!("{what} id {:?} is used by an earlier widget", w.id));
        }
        if let Some(c) = w.coin.as_deref().filter(|c| !COINS.contains(c)) {
            e.push(format!("{what} coin {c:?} must be one of {COINS:?}"));
        }
        let bad_size = w.sizes.iter().enumerate().any(|(j, s)| !SHAPES.contains(&s.as_str()) || w.sizes[..j].contains(s));
        if w.sizes.is_empty() || bad_size {
            e.push(format!("{what} sizes {:?} must be a non-empty list of distinct {SHAPES:?}", w.sizes));
        }
        errs.extend(e.iter().map(|x| Finding::error("home", x)));
    }
    if let Some(l) = &m.layout {
        let mut e = item_errs("layout", &l.id, &l.title, &l.main);
        let names = |s: &str| rvp::deps::parse_rels(s).unwrap_or_default().into_iter().flatten().any(|r| r.name == HOME_LAYOUT);
        if !names(&m.provides) || !names(&m.conflicts) {
            e.push(format!("a layout must list {HOME_LAYOUT:?} in both `provides` and `conflicts`: one layout is installed at a time"));
        }
        errs.extend(e.iter().map(|x| Finding::error("layout", x)));
    }
    if !m.home.is_empty() || m.layout.is_some() {
        let dep = rvp::deps::parse_rels(&m.depends).unwrap_or_default().iter().any(|c| c.len() == 1 && home_rel(&c[0], rvp::deps::RelOp::Ge));
        let prov = rvp::deps::parse_provides(&m.provides).unwrap_or_default().iter().any(|r| home_rel(r, rvp::deps::RelOp::Eq));
        if !dep && !prov {
            errs.push(Finding::error(
                "home-depends",
                &format!("`home:` and `layout:` need the Home API: add `depends: \"{REVISED_HOME} (>= {HOME_API})\"`"),
            ));
        }
    }
    if let Some(p) = &m.palette {
        for (role, c) in p.colors() {
            if !(c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit())) {
                errs.push(Finding::error("palette", &format!("palette.{role} {c:?} must be #RRGGBB")));
            }
        }
    }
    for (i, c) in m.changes.iter().enumerate() {
        if !c.live.starts_with('/') {
            errs.push(Finding::error("change-live", &format!("changes[{i}].live {:?} must be an absolute path on the unit", c.live)));
        }
        // Exact match is enough: lint accepts only paths exactly as they appear in the baseline list.
        let variants = |p: &Change| p.over && c.over && p.when != c.when;
        if let Some(j) = m.changes[..i].iter().position(|p| p.live == c.live && !variants(p)) {
            errs.push(Finding::error(
                "change-live",
                &format!("changes[{j}] and changes[{i}] both change {}: one change per stock file", c.live),
            ));
        }
        if c.over && c.apply == ChangeApply::ThreeWay {
            errs.push(Finding::error("change-over", &format!("changes[{i}]: `over` needs `apply: whole-file` or `apply: binary`; three-way diffs stack by themselves")));
        }
        if let Some(w) = &c.when {
            if !c.over {
                errs.push(Finding::error("change-over", &format!("changes[{i}]: `when` needs `over: true`")));
            }
            if let Err(e) = rvp::pack::when_rel(w) {
                errs.push(Finding::error("change-over", &format!("changes[{i}]: {e}")));
            }
            if !m.changes.iter().any(|o| o.live == c.live && o.when.is_none()) {
                errs.push(Finding::error("change-over", &format!("changes[{i}]: {} needs one more entry without `when`, for when no `when` is met", c.live)));
            }
        }
        let f = &c.file;
        if !project_path_outside_ui(f) {
            errs.push(Finding::error(
                "change-file",
                &format!("changes[{i}].file {f:?} must be a relative project path outside ui/, with `/` separators and no empty, `.` or `..` segments"),
            ));
        }
        if c.reason.trim().is_empty() {
            errs.push(Finding::error("change-reason", &format!("changes[{i}].reason is empty: say why the stock file is changed")));
        }
    }
    let layers = m.changes.iter().any(|c| c.over || c.when.is_some() || c.apply == ChangeApply::Binary);
    let xwide = m.home.iter().any(|w| w.sizes.iter().any(|s| s == "xwide"));
    let need = [(layers, STORE_LAYERS, "`apply: binary`, `over` and `when`"), (xwide, STORE_XWIDE, "the `xwide` size")];
    if let Some((_, v, what)) = need.iter().find(|n| n.0 && !needs_store(&m.depends, n.1)) {
        errs.push(Finding::error("store-version", &format!("{what} need a newer Store: add `{STORE} (>= {v})` to `depends`")));
    }
    if errs.is_empty() {
        Ok(m)
    } else {
        Err(errs)
    }
}

/// `depends` admits no Store older than `min`.
fn needs_store(depends: &str, min: &str) -> bool {
    use rvp::deps::{cmp_version, parse_rels, RelOp};
    parse_rels(depends).unwrap_or_default().iter().any(|c| {
        matches!(&c[..], [r] if r.name == STORE
            && matches!(&r.ver, Some((RelOp::Ge | RelOp::Gt | RelOp::Eq, v)) if cmp_version(v, min).is_ge()))
    })
}

pub fn load(dir: &Path) -> Result<ModYaml, Vec<Finding>> {
    let text = std::fs::read_to_string(dir.join("mod.yaml"))
        .map_err(|e| vec![Finding::error("mod-yaml", &format!("cannot read mod.yaml in {}: {e}", dir.display()))])?;
    parse(&text)
}
