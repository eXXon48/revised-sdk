//! SM (system manager) service declarations of a package: which `<service>` nodes its
//! `/jci/sm/sm.conf` + `/jci/sm/sm_WCP.conf` xml-node payloads insert, plus the only edits
//! allowed on services already there: `autorun`, `reset_board`, `affinity_mask` (0x01|0x02|0x03),
//! a `dependency` value, the fixed args strings `TRANLOGO_60FPS` (`tranlogo`) and
//! `AUDIO_MANAGER_PROMPT_AUDIO` (`audio_manager`), and the fixed `<environ_var>` nodes of
//! `PRELOADS`, each inserted into its one stock service.

use std::collections::{BTreeMap, BTreeSet};

use crate::manifest::{Apply, FileType, Manifest};
use crate::ustar::UstarEntry;
use crate::RvpError;

/// Stock `tranlogo` args plus `-r 60`: the boot logo animation at 60 fps instead of 30.
/// The only `args` edit allowed: exact string, so no package can make SM run anything else.
pub const TRANLOGO_60FPS: &str =
    "-q -r 60 -p /var/run/tranlogo_ready_flag -t TRANLOGO_SURFACE -z 700 /jci/resources/TranLogo.ivf";

/// Stock `audio_manager` args with `-l` pointing at the control logic of package
/// `cmu-re-prompt-audio`, which loads the stock control logic and changes only how media is
/// lowered while a navigation prompt plays. Exact string, like `TRANLOGO_60FPS`.
pub const AUDIO_MANAGER_PROMPT_AUDIO: &str = "-m /usr/share/audio_management/audioMgr_SourceMatrix_JCI.lua -g unix:path=/tmp/dbus_service_socket --app unix:path=/tmp/dbus_service_socket --hmi unix:path=/tmp/dbus_hmi_socket -l /data_persist/cmu-re/pkg/cmu-re-prompt-audio/control_logic.lua -vvv";

/// The stock Android Auto service whose process may get `AAPA_AA_HUD_PRELOAD` or `AAPA_RETRY_PRELOAD`.
pub const AAPA_SERVICE: &str = "//service[@name='jciAAPA']";

/// `LD_PRELOAD` of the navigation bridge of package `cmu-re-aa-hud` into `jciAAPA`, which
/// registers the stock Android Auto navigation callback and forwards turn data to that
/// package's daemon. Exact node, inserted `into` `AAPA_SERVICE`.
pub const AAPA_AA_HUD_PRELOAD: &str =
    "<environ_var env_name=\"LD_PRELOAD\" env_value=\"/data_persist/cmu-re/pkg/cmu-re-aa-hud/lib/libaahud.so\"/>";

/// `LD_PRELOAD` of a library of package `cmu-re-boot-order` into `jciAAPA`, which lets the stock
/// retry loop repeat an Android Auto session request lost during start-up. Exact node, inserted
/// `into` `AAPA_SERVICE`.
pub const AAPA_RETRY_PRELOAD: &str =
    "<environ_var env_name=\"LD_PRELOAD\" env_value=\"/data_persist/cmu-re/pkg/cmu-re-boot-order/lib/libcmure-aa-retry.so\"/>";

/// The stock CarPlay service whose process may get `CARPLAY_HUD_PRELOAD`.
pub const CARPLAY_SERVICE: &str = "//service[@name='jciCARPLAY']";

/// `LD_PRELOAD` of the navigation bridge of package `cmu-re-carplay-hud` into `jciCARPLAY`, which
/// requests route guidance from the iPhone and forwards it to that package's daemon. Exact node,
/// inserted `into` `CARPLAY_SERVICE`; no other node is allowed there.
pub const CARPLAY_HUD_PRELOAD: &str =
    "<environ_var env_name=\"LD_PRELOAD\" env_value=\"/data_persist/cmu-re/pkg/cmu-re-carplay-hud/lib/libcarplayhud.so\"/>";

/// The stock Bluetooth connection manager whose process may get `BCA_NO_AUTOCALL_PRELOAD`.
pub const BCA_SERVICE: &str = "//service[@name='jciBCA']";

/// `LD_PRELOAD` of a library of package `cmu-re-multidevice-bt` into `jciBCA`, which keeps the
/// connection manager from calling paired phones by itself. Exact node, inserted `into`
/// `BCA_SERVICE`; no other node is allowed there.
pub const BCA_NO_AUTOCALL_PRELOAD: &str =
    "<environ_var env_name=\"LD_PRELOAD\" env_value=\"/data_persist/cmu-re/pkg/cmu-re-multidevice-bt/lib/libno-autocall.so\"/>";

/// Nodes that may be inserted `into` a stock service, each exactly as written here: (service
/// xpath, node, effect shown to the curator).
pub const PRELOADS: [(&str, &str, &str); 4] = [
    (AAPA_SERVICE, AAPA_AA_HUD_PRELOAD, "the Android Auto service loads the navigation bridge of cmu-re-aa-hud"),
    (AAPA_SERVICE, AAPA_RETRY_PRELOAD, "cmu-re-boot-order makes the Android Auto service repeat a session request lost during start-up"),
    (CARPLAY_SERVICE, CARPLAY_HUD_PRELOAD, "the CarPlay service loads the navigation bridge of cmu-re-carplay-hud"),
    (BCA_SERVICE, BCA_NO_AUTOCALL_PRELOAD, "cmu-re-multidevice-bt stops the unit from calling phones over Bluetooth by itself"),
];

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
            "@args" => match n {
                "tranlogo" => value == TRANLOGO_60FPS,
                "audio_manager" => value == AUDIO_MANAGER_PROMPT_AUDIO,
                _ => false,
            },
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
    let payload: serde_json::Value =
        serde_json::from_slice(data).map_err(|e| err(format!("{live}: payload not JSON: {e}")))?;
    let ops = payload["ops"].as_array().ok_or_else(|| err(format!("{live}: payload has no ops")))?;
    let (mut services, mut sets) = (BTreeMap::new(), BTreeSet::new());
    for op in ops {
        if let (Some(xpath), Some(value)) = (op["set"]["xpath"].as_str(), op["set"]["value"].as_str()) {
            sets.insert(stock_set(live, op, xpath, value)?);
            continue;
        }
        if let Some(p) = PRELOADS.iter().find(|p| op["insert"]["xpath"].as_str() == Some(p.0)) {
            sets.insert(stock_preload(live, op, p.0)?);
            continue;
        }
        let (name, on_demand) = new_service(live, op)?;
        if services.insert(name.clone(), on_demand).is_some() {
            return Err(err(format!("{live}: service {name} inserted twice")));
        }
    }
    Ok((services, sets))
}

/// A `set` op on a stock service: `(xpath, value, reason)` when the edit is allowed and reasoned.
fn stock_set(live: &str, op: &serde_json::Value, xpath: &str, value: &str) -> Result<(String, String, String), RvpError> {
    if !allowed_set(xpath, value) {
        return Err(err(format!("{live}: set {xpath} = {value:?} is not an allowed SM edit")));
    }
    let why = op["set"]["reason"].as_str().map(str::trim).unwrap_or_default();
    if why.is_empty() {
        return Err(err(format!("{live}: set {xpath}: reason missing (say why this stock service changes)")));
    }
    Ok((xpath.to_string(), value.to_string(), why.to_string()))
}

/// An insert into one of the `PRELOADS` services: only its exact nodes, with a reason. Recorded
/// like a set so the curator sees it among the stock edits.
fn stock_preload(live: &str, op: &serde_json::Value, svc: &str) -> Result<(String, String, String), RvpError> {
    let name = &svc["//service[@name='".len()..svc.len() - 2];
    let allowed: Vec<&str> = PRELOADS.iter().filter(|p| p.0 == svc).map(|p| p.1).collect();
    let node = op["insert"]["node"].as_str().unwrap_or_default();
    if op["insert"]["position"].as_str() != Some("into") || !allowed.contains(&node) {
        return Err(err(format!("{live}: the only nodes allowed into {name}: {}", allowed.join(" or "))));
    }
    let why = op["insert"]["reason"].as_str().map(str::trim).unwrap_or_default();
    if why.is_empty() {
        return Err(err(format!("{live}: insert into {name}: reason missing (say why this stock service changes)")));
    }
    Ok((format!("{svc}/environ_var"), node.to_string(), why.to_string()))
}

/// An insert op adding the package's own `<service>`: `(name, on_demand)`.
fn new_service(live: &str, op: &serde_json::Value) -> Result<(String, bool), RvpError> {
    let node = op["insert"]["node"].as_str().ok_or_else(|| {
        err(format!("{live}: only insert ops and autorun/dependency sets are allowed in an SM file"))
    })?;
    // a new service goes only into the service list or next to a service in it, never inside one
    let (xp, pos) = (op["insert"]["xpath"].as_str().unwrap_or(""), op["insert"]["position"].as_str().unwrap_or(""));
    let next_to = xp
        .strip_prefix("//services/service[@name='")
        .and_then(|r| r.strip_suffix("']"))
        .is_some_and(sm_name);
    if !((xp == "//services" && pos == "into") || (next_to && matches!(pos, "before" | "after"))) {
        return Err(err(format!(
            "{live}: a <service> goes into //services or before/after //services/service[@name='..'], not {pos} {xp}"
        )));
    }
    let doc = roxmltree::Document::parse(node)
        .map_err(|e| err(format!("{live}: node is not one well-formed element: {e}")))?;
    let service = doc.root_element();
    if service.tag_name().name() != "service" {
        return Err(err(format!("{live}: inserted node is not a <service>")));
    }
    if service.descendants().any(|n| n != service && n.has_tag_name("service")) {
        return Err(err(format!("{live}: more than one <service> in one node")));
    }
    let name = service.attribute("name").ok_or_else(|| err(format!("{live}: service has no name")))?;
    if !sm_name(name) {
        return Err(err(format!("{live}: service name {name:?} must match [A-Za-z0-9_]+")));
    }
    let on_demand = match service.attribute("autorun") {
        Some("yes") => false,
        Some("no") => true,
        other => {
            return Err(err(format!("{live}: service {name}: autorun must be yes|no, got {other:?}")))
        }
    };
    Ok((name.to_string(), on_demand))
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
                "@args" if n == "audio_manager" => {
                    format!("args=\"{v}\" (audio manager loads the control logic of cmu-re-prompt-audio)")
                }
                "@args" => format!("args=\"{v}\" (boot logo animation plays at 60 fps)"),
                "@affinity_mask" => format!("affinity_mask=\"{v}\" (changes which CPU core runs this stock service)"),
                "environ_var" => {
                    let effect = PRELOADS.iter().find(|p| p.1 == v).map_or("", |p| p.2);
                    format!("{v} ({effect})")
                }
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
