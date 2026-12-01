//! SM (system manager) service declarations of a package: which `<service>` nodes its
//! `/jci/sm/sm.conf` + `/jci/sm/sm_WCP.conf` xml-node payloads insert, plus the only edits
//! allowed on services already there: `autorun`, `reset_board`, `affinity_mask` (0x01|0x02|0x03),
//! a `dependency` value, and the one fixed `tranlogo` args string in `TRANLOGO_60FPS`.

use std::collections::{BTreeMap, BTreeSet};

use crate::manifest::{Apply, FileType, Manifest};
use crate::ustar::UstarEntry;
use crate::RvpError;

/// Stock `tranlogo` args plus `-r 60`: the boot logo animation at 60 fps instead of 30.
/// The only `args` edit allowed: exact string, so no package can make SM run anything else.
pub const TRANLOGO_60FPS: &str =
    "-q -r 60 -p /var/run/tranlogo_ready_flag -t TRANLOGO_SURFACE -z 700 /jci/resources/TranLogo.ivf";

pub const SM_FILES: [&str; 2] = ["/jci/sm/sm.conf", "/jci/sm/sm_WCP.conf"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SmService {
    pub name: String,
    /// `autorun="no"`: the daemon starts/stops it on demand instead of SM at boot.
    pub on_demand: bool,
}

fn err(m: String) -> RvpError {
    RvpError::Package(m)
}

/// `[A-Za-z0-9_]+`: an SM service name (reaches `smctl -n` as an argument: no leading '-',
/// no shell/xml surprises).
fn sm_name(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

/// A `set` on a service already in the file: `//service[@name='N']/@autorun` or `/@reset_board`
/// to yes|no, or
/// `//service[@name='N']/dependency[@value='D']/@value` to another service name.
fn allowed_set(xpath: &str, value: &str) -> bool {
    let Some((n, rest)) = xpath.strip_prefix("//service[@name='").and_then(|r| r.split_once("']/")) else {
        return false;
    };
    sm_name(n)
        && match rest {
            "@autorun" | "@reset_board" => value == "yes" || value == "no",
            // which CPU core(s) of the 2 the service may run on
            "@affinity_mask" => matches!(value, "0x01" | "0x02" | "0x03"),
            "@args" => n == "tranlogo" && value == TRANLOGO_60FPS,
            _ => rest
                .strip_prefix("dependency[@value='")
                .and_then(|d| d.strip_suffix("']/@value"))
                .is_some_and(|d| sm_name(d) && sm_name(value)),
        }
}

/// Inserted services (name -> on_demand) and allowed sets (xpath, value, reason) of one SM payload.
type Decl = (BTreeMap<String, bool>, BTreeSet<(String, String, String)>);

/// One SM payload: insert ops of one `<service>` each, or sets that pass `allowed_set` and say
/// why in a non-empty `reason` (like a file override's `reason`).
fn parse_file(live: &str, data: &[u8]) -> Result<Decl, RvpError> {
    let v: serde_json::Value =
        serde_json::from_slice(data).map_err(|e| err(format!("{live}: payload not JSON: {e}")))?;
    let ops = v["ops"].as_array().ok_or_else(|| err(format!("{live}: payload has no ops")))?;
    let (mut out, mut sets) = (BTreeMap::new(), BTreeSet::new());
    for op in ops {
        if let (Some(xp), Some(val)) = (op["set"]["xpath"].as_str(), op["set"]["value"].as_str()) {
            if !allowed_set(xp, val) {
                return Err(err(format!("{live}: set {xp} = {val:?} is not an allowed SM edit")));
            }
            let why = op["set"]["reason"].as_str().map(str::trim).unwrap_or_default();
            if why.is_empty() {
                return Err(err(format!("{live}: set {xp}: reason missing (say why this stock service changes)")));
            }
            sets.insert((xp.to_string(), val.to_string(), why.to_string()));
            continue;
        }
        let node = op["insert"]["node"].as_str().ok_or_else(|| {
            err(format!("{live}: only insert ops and autorun/dependency sets are allowed in an SM file"))
        })?;
        let doc = roxmltree::Document::parse(node)
            .map_err(|e| err(format!("{live}: node is not one well-formed element: {e}")))?;
        let r = doc.root_element();
        if r.tag_name().name() != "service" {
            return Err(err(format!("{live}: inserted node is not a <service>")));
        }
        if r.descendants().any(|n| n != r && n.has_tag_name("service")) {
            return Err(err(format!("{live}: more than one <service> in one node")));
        }
        let name = r.attribute("name").ok_or_else(|| err(format!("{live}: service has no name")))?;
        if !sm_name(name) {
            return Err(err(format!("{live}: service name {name:?} must match [A-Za-z0-9_]+")));
        }
        let on_demand = match r.attribute("autorun") {
            Some("yes") => false,
            Some("no") => true,
            other => {
                return Err(err(format!("{live}: service {name}: autorun must be yes|no, got {other:?}")))
            }
        };
        if out.insert(name.to_string(), on_demand).is_some() {
            return Err(err(format!("{live}: service {name} inserted twice")));
        }
    }
    Ok((out, sets))
}

/// Both SM payloads of `m`, parsed; they must agree. `None` when it touches neither SM file.
fn decl(m: &Manifest, entries: &[UstarEntry]) -> Result<Option<Decl>, RvpError> {
    let mut per_file: Vec<Decl> = Vec::new();
    for live in SM_FILES {
        let Some(f) = m.files.iter().find(|f| {
            f.live == live && f.r#type == FileType::Modify && f.apply == Apply::XmlNode
        }) else {
            continue;
        };
        let p = f.payload.as_deref().ok_or_else(|| err(format!("{live}: payload missing")))?;
        let e = entries
            .iter()
            .find(|e| e.name == p)
            .ok_or_else(|| err(format!("{live}: payload entry missing: {p}")))?;
        per_file.push(parse_file(live, &e.data)?);
    }
    match per_file.as_slice() {
        [] => Ok(None),
        [_] => Err(err("SM services must be declared in both sm.conf and sm_WCP.conf".into())),
        [a, b] if a.0 != b.0 => Err(err(
            "sm.conf and sm_WCP.conf declare different services or autorun".into(),
        )),
        [a, b] if a.1 != b.1 => Err(err("sm.conf and sm_WCP.conf make different sets".into())),
        [_, _] => Ok(per_file.pop()),
        _ => unreachable!(),
    }
}

/// SM services the package declares, sorted by name; empty when it touches neither SM file.
/// Both files must declare the same services with the same `autorun`, and the same sets.
pub fn sm_services(m: &Manifest, entries: &[UstarEntry]) -> Result<Vec<SmService>, RvpError> {
    Ok(decl(m, entries)?
        .map(|(a, _)| a.into_iter().map(|(name, on_demand)| SmService { name, on_demand }).collect())
        .unwrap_or_default())
}

/// One warning per edit of a service already in the SM files, with its effect and the package's
/// reason (pack/lint output: the curator reads them before signing).
pub fn stock_edits(m: &Manifest, entries: &[UstarEntry]) -> Result<Vec<String>, RvpError> {
    let Some((_, sets)) = decl(m, entries)? else { return Ok(vec![]) };
    Ok(sets
        .iter()
        .map(|(xp, v, why)| {
            // allowed_set already checked the shape
            let (n, rest) = xp["//service[@name='".len()..].split_once("']/").unwrap_or_default();
            let what = match rest {
                "@autorun" => format!("autorun=\"{v}\" (SM will not start this stock service at boot)"),
                "@reset_board" => format!("reset_board=\"{v}\" (its failure will no longer reset the head unit)"),
                "@args" => format!("args=\"{v}\" (boot logo animation plays at 60 fps)"),
                "@affinity_mask" => format!("affinity_mask=\"{v}\" (changes which CPU core runs this stock service)"),
                _ => {
                    let d = &rest["dependency[@value='".len()..rest.len() - "']/@value".len()];
                    format!("dependency {d} -> {v} (changes when this stock service starts)")
                }
            };
            format!("SM service {n}: {what}. Reason: {why}")
        })
        .collect())
}

/// Every `<service name=...>` in an SM config file (`sm.conf` / `sm_WCP.conf` text).
pub fn service_names(doc: &str) -> Result<BTreeSet<String>, RvpError> {
    let d = roxmltree::Document::parse(doc).map_err(|e| err(format!("SM config not well-formed: {e}")))?;
    Ok(d.descendants()
        .filter(|n| n.has_tag_name("service"))
        .filter_map(|n| n.attribute("name").map(String::from))
        .collect())
}
