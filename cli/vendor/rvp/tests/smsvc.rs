mod common;
use common::fixture;
use rvp::manifest::Manifest;
use rvp::smsvc::{service_names, sm_services, stock_edits, SmService};
use rvp::ustar::UstarEntry;
use rvp::RvpError;

const SM: &str = "/jci/sm/sm.conf";
const WCP: &str = "/jci/sm/sm_WCP.conf";

fn svc(name: &str, autorun: &str) -> String {
    format!(
        "<service type=\"process\" name=\"{name}\" path=\"/x\" autorun=\"{autorun}\"></service>"
    )
}

fn payload(node: &str) -> Vec<u8> {
    let op = serde_json::json!({"ops":[{"insert":{"xpath":"//services","position":"into","node":node}}]});
    op.to_string().into_bytes()
}

/// (live, payload bytes) -> manifest + entries, each payload as `payload/<n>.json`.
fn pkg(files: &[(&str, Vec<u8>)]) -> (Manifest, Vec<UstarEntry>) {
    let fs: Vec<_> = files
        .iter()
        .enumerate()
        .map(|(i, (live, _))| {
            serde_json::json!({"live": live, "payload": format!("payload/{i}.json"), "mode": "0755",
                "owner": "1000:1000", "type": "modify", "apply": "xml-node"})
        })
        .collect();
    let m = serde_json::json!({"formatVersion":1,"name":"t","version":"1.0.0","author":"a",
        "targetCMU":"74.00.324A","category":"System mods","description":"d","minDaemon":"0.1.0",
        "depends":"","conflicts":"","restart":false,"files":fs});
    let e = files
        .iter()
        .enumerate()
        .map(|(i, (_, d))| UstarEntry { name: format!("payload/{i}.json"), data: d.clone(), is_dir: false })
        .collect();
    (Manifest::parse(m.to_string().as_bytes()).unwrap(), e)
}

fn both(sm: Vec<u8>, wcp: Vec<u8>) -> Result<Vec<SmService>, RvpError> {
    let (m, e) = pkg(&[(SM, sm), (WCP, wcp)]);
    sm_services(&m, &e)
}

#[test]
fn aa_touchbridged_payload_gives_one_always_on_service() {
    let rd = |f| std::fs::read(fixture(&format!("smsvc/{f}"))).unwrap();
    let r = both(rd("sm.json"), rd("sm_WCP.json")).unwrap();
    assert_eq!(r, vec![SmService { name: "aa_touchbridged".into(), on_demand: false }]);
}

#[test]
fn autorun_no_is_on_demand() {
    let p = payload(&svc("a", "no"));
    let r = both(p.clone(), p).unwrap();
    assert_eq!(r, vec![SmService { name: "a".into(), on_demand: true }]);
}

#[test]
fn two_services_in_one_node_refused() {
    let p = payload(&format!("{}{}", svc("a", "yes"), svc("b", "yes")));
    assert!(matches!(both(p.clone(), p), Err(RvpError::Package(_))));
}

#[test]
fn non_service_node_refused() {
    let p = payload("<other name=\"a\" autorun=\"yes\"/>");
    assert!(matches!(both(p.clone(), p), Err(RvpError::Package(_))));
}

#[test]
fn sm_and_wcp_disagree_refused() {
    let r = both(payload(&svc("a", "yes")), payload(&svc("a", "no")));
    assert!(matches!(r, Err(RvpError::Package(_))));
}

#[test]
fn missing_wcp_counterpart_refused() {
    let (m, e) = pkg(&[(SM, payload(&svc("a", "yes")))]);
    assert!(matches!(sm_services(&m, &e), Err(RvpError::Package(_))));
}

#[test]
fn missing_autorun_refused() {
    let p = payload("<service name=\"a\"/>");
    assert!(matches!(both(p.clone(), p), Err(RvpError::Package(_))));
}

#[test]
fn package_without_sm_files_gives_empty() {
    let (m, e) = pkg(&[("/etc/foo.xml", payload("<a/>"))]);
    assert_eq!(sm_services(&m, &e).unwrap(), vec![]);
}

#[test]
fn service_name_outside_charset_refused() {
    for bad in ["-x", "a b", "a;b", "a-b", ""] {
        let p = payload(&svc(bad, "no"));
        assert!(matches!(both(p.clone(), p), Err(RvpError::Package(_))), "{bad:?}");
    }
    let p = payload(&svc("Ok_9", "no"));
    assert!(both(p.clone(), p).is_ok());
}

#[test]
fn service_names_lists_every_service() {
    let doc = format!("<sm><services>{}{}</services><x name=\"no\"/></sm>", svc("a", "yes"), svc("b", "no"));
    assert_eq!(service_names(&doc).unwrap().into_iter().collect::<Vec<_>>(), ["a", "b"]);
}

fn set(xpath: &str, value: &str) -> Vec<u8> {
    serde_json::json!({"ops":[{"set":{"xpath":xpath,"value":value,"reason":"r"}}]}).to_string().into_bytes()
}

#[test]
fn set_without_reason_refused() {
    for op in [
        serde_json::json!({"set":{"xpath":"//service[@name='a']/@autorun","value":"no"}}),
        serde_json::json!({"set":{"xpath":"//service[@name='a']/@autorun","value":"no","reason":"  "}}),
    ] {
        let p = serde_json::json!({"ops":[op]}).to_string().into_bytes();
        let r = both(p.clone(), p);
        assert!(matches!(&r, Err(RvpError::Package(m)) if m.contains("reason missing")), "{r:?}");
    }
}

#[test]
fn stock_autorun_reset_board_and_dependency_sets_allowed() {
    for p in [
        set("//service[@name='blm_ira_pandora']/@autorun", "no"),
        set("//service[@name='blm_ira_pandora']/@autorun", "yes"),
        set("//service[@name='blm_ira_pandora']/@reset_board", "no"),
        set("//service[@name='stage_wifi']/dependency[@value='blm_ira_aha']/@value", "stage_ir"),
        set("//service[@name='jciVBS']/@affinity_mask", "0x01"),
        set("//service[@name='jciVBS']/@affinity_mask", "0x02"),
        set("//service[@name='jciVBS']/@affinity_mask", "0x03"),
    ] {
        assert_eq!(both(p.clone(), p).unwrap(), vec![]);
    }
}

#[test]
fn insert_and_set_together_give_the_inserted_service() {
    let mut v: serde_json::Value = serde_json::from_slice(&payload(&svc("a", "yes"))).unwrap();
    v["ops"].as_array_mut().unwrap().push(serde_json::json!({"set":{"xpath":"//service[@name='b']/@autorun","value":"no","reason":"r"}}));
    let p = v.to_string().into_bytes();
    assert_eq!(both(p.clone(), p).unwrap(), vec![SmService { name: "a".into(), on_demand: false }]);
}

#[test]
fn other_sm_edits_refused() {
    for p in [
        set("//service[@name='a']/@path", "/bin/sh"),
        set("//service[@name='a']/@args", "x"),
        set("//service[@name='a']/@autorun", "maybe"),
        set("//service[@name='a']/@reset_board", "1"),
        set("//service[@name='a']/@retry_count", "0"),
        set("//service[@name='a']/@affinity_mask", "0x00"),
        set("//service[@name='a']/@affinity_mask", "0x04"),
        set("//service[@name='a']/@affinity_mask", "3"),
        set("//service[@name='a']/@affinity_mask", "0x02 "),
        set("//service/@autorun", "no"),
        set("//service[@name='a b']/@autorun", "no"),
        set("//service[@name='a']/dependency[@value='b']/@value", "c;d"),
        set("//service[@name='a']/dependency[@value='b']/@type", "x"),
        set("//service[@name='a']/@autorun/x", "no"),
        serde_json::json!({"ops":[{"remove":{"xpath":"//service[@name='a']"}}]}).to_string().into_bytes(),
    ] {
        assert!(matches!(both(p.clone(), p.clone()), Err(RvpError::Package(_))), "{}", String::from_utf8_lossy(&p));
    }
}

#[test]
fn sets_differ_between_sm_and_wcp_refused() {
    let r = both(set("//service[@name='a']/@autorun", "no"), set("//service[@name='a']/@autorun", "yes"));
    assert!(matches!(r, Err(RvpError::Package(_))));
    let other = serde_json::json!({"ops":[{"set":{"xpath":"//service[@name='a']/@autorun","value":"no","reason":"x"}}]});
    let r = both(set("//service[@name='a']/@autorun", "no"), other.to_string().into_bytes());
    assert!(matches!(r, Err(RvpError::Package(_))), "reasons must match too");
    let r = both(set("//service[@name='a']/@autorun", "no"), payload(&svc("x", "yes")));
    assert!(matches!(r, Err(RvpError::Package(_))));
}

#[test]
fn stock_edits_warn_once_per_set() {
    let v = serde_json::json!({"ops":[
        {"set":{"xpath":"//service[@name='a']/@autorun","value":"no","reason":"a is dead"}},
        {"set":{"xpath":"//service[@name='a']/@reset_board","value":"no","reason":"a may not reset"}},
        {"set":{"xpath":"//service[@name='s']/dependency[@value='a']/@value","value":"b","reason":"s waited for a"}},
        {"insert":{"xpath":"//services","position":"into","node":svc("own", "yes")}}]});
    let p = v.to_string().into_bytes();
    let (m, e) = pkg(&[(SM, p.clone()), (WCP, p)]);
    assert_eq!(stock_edits(&m, &e).unwrap(), vec![
        "SM service a: autorun=\"no\" (SM will not start this stock service at boot). Reason: a is dead".to_string(),
        "SM service a: reset_board=\"no\" (its failure will no longer reset the head unit). Reason: a may not reset".to_string(),
        "SM service s: dependency a -> b (changes when this stock service starts). Reason: s waited for a".to_string(),
    ]);
    let (m, e) = pkg(&[(SM, payload(&svc("own", "yes"))), (WCP, payload(&svc("own", "yes")))]);
    assert_eq!(stock_edits(&m, &e).unwrap(), Vec::<String>::new());
}

const TRANLOGO_60: &str = "-q -r 60 -p /var/run/tranlogo_ready_flag -t TRANLOGO_SURFACE -z 700 /jci/resources/TranLogo.ivf";

#[test]
fn tranlogo_60fps_args_is_the_only_args_edit_allowed() {
    let p = set("//service[@name='tranlogo']/@args", TRANLOGO_60);
    assert_eq!(both(p.clone(), p.clone()).unwrap(), vec![]);
    let (m, e) = pkg(&[(SM, p.clone()), (WCP, p)]);
    assert_eq!(stock_edits(&m, &e).unwrap(), vec![
        "SM service tranlogo: args=\"-q -r 60 -p /var/run/tranlogo_ready_flag -t TRANLOGO_SURFACE -z 700 /jci/resources/TranLogo.ivf\" (boot logo animation plays at 60 fps). Reason: r".to_string(),
    ]);
    for p in [
        set("//service[@name='tranlogo']/@args", "-q -r 60 /tmp/x.ivf"),
        set("//service[@name='tranlogo']/@args", &format!("{TRANLOGO_60};reboot")),
        set("//service[@name='tranlogo']/@path", "/bin/sh"),
        set("//service[@name='splashlogo']/@args", TRANLOGO_60),
    ] {
        assert!(matches!(both(p.clone(), p.clone()), Err(RvpError::Package(_))), "{}", String::from_utf8_lossy(&p));
    }
}

const AM_PROMPT: &str = "-m /usr/share/audio_management/audioMgr_SourceMatrix_JCI.lua -g unix:path=/tmp/dbus_service_socket --app unix:path=/tmp/dbus_service_socket --hmi unix:path=/tmp/dbus_hmi_socket -l /data_persist/cmu-re/pkg/cmu-re-prompt-audio/control_logic.lua -vvv";

#[test]
fn audio_manager_prompt_audio_args_is_the_only_audio_manager_args_edit_allowed() {
    let p = set("//service[@name='audio_manager']/@args", AM_PROMPT);
    assert_eq!(both(p.clone(), p.clone()).unwrap(), vec![]);
    let (m, e) = pkg(&[(SM, p.clone()), (WCP, p)]);
    assert_eq!(stock_edits(&m, &e).unwrap(), vec![format!(
        "SM service audio_manager: args=\"{AM_PROMPT}\" (audio manager loads the control logic of cmu-re-prompt-audio). Reason: r"
    )]);
    for p in [
        set("//service[@name='audio_manager']/@args", &AM_PROMPT.replace("cmu-re-prompt-audio", "other")),
        set("//service[@name='audio_manager']/@args", &format!("{AM_PROMPT};reboot")),
        set("//service[@name='audio_manager']/@args", TRANLOGO_60),
        set("//service[@name='tranlogo']/@args", AM_PROMPT),
        set("//service[@name='audio_manager']/@path", "/bin/sh"),
    ] {
        assert!(matches!(both(p.clone(), p.clone()), Err(RvpError::Package(_))), "{}", String::from_utf8_lossy(&p));
    }
}

const AA_HUD: &str = "<environ_var env_name=\"LD_PRELOAD\" env_value=\"/data_persist/cmu-re/pkg/cmu-re-aa-hud/lib/libaahud.so\"/>";

fn into_aapa(xpath: &str, position: &str, node: &str, reason: &str) -> Vec<u8> {
    serde_json::json!({"ops":[{"insert":{"xpath":xpath,"position":position,"node":node,"reason":reason}}]})
        .to_string()
        .into_bytes()
}

#[test]
fn aa_hud_preload_is_allowed_into_jciaapa() {
    let p = into_aapa("//service[@name='jciAAPA']", "into", AA_HUD, "r");
    assert_eq!(both(p.clone(), p.clone()).unwrap(), vec![]);
    let (m, e) = pkg(&[(SM, p.clone()), (WCP, p)]);
    assert_eq!(stock_edits(&m, &e).unwrap(), vec![format!(
        "SM service jciAAPA: {AA_HUD} (the Android Auto service loads the navigation bridge of cmu-re-aa-hud). Reason: r"
    )]);
    for p in [
        into_aapa("//service[@name='jciAAPA']", "into", AA_HUD, " "),
        into_aapa("//service[@name='jciAAPA']", "after", AA_HUD, "r"),
        into_aapa("//service[@name='jciAAPA']", "into", &AA_HUD.replace("cmu-re-aa-hud", "other"), "r"),
        into_aapa("//service[@name='jciAAPA']", "into", &AA_HUD.replace("LD_PRELOAD", "LD_LIBRARY_PATH"), "r"),
        into_aapa("//service[@name='jciAAPA']", "into", &svc("x", "yes"), "r"),
        into_aapa("//service[@name='aap_service']", "into", AA_HUD, "r"),
    ] {
        assert!(matches!(both(p.clone(), p.clone()), Err(RvpError::Package(_))), "{}", String::from_utf8_lossy(&p));
    }
}

const AA_RETRY: &str =
    "<environ_var env_name=\"LD_PRELOAD\" env_value=\"/data_persist/cmu-re/pkg/cmu-re-boot-order/lib/libcmure-aa-retry.so\"/>";

#[test]
fn aa_retry_preload_is_allowed_only_into_jciaapa() {
    let aapa = "//service[@name='jciAAPA']";
    let p = into_aapa(aapa, "into", AA_RETRY, "r");
    assert_eq!(both(p.clone(), p.clone()).unwrap(), vec![]);
    let (m, e) = pkg(&[(SM, p.clone()), (WCP, p)]);
    assert_eq!(stock_edits(&m, &e).unwrap(), vec![format!(
        "SM service jciAAPA: {AA_RETRY} (cmu-re-boot-order makes the Android Auto service repeat a session request lost during start-up). Reason: r"
    )]);
    for p in [
        into_aapa(aapa, "into", AA_RETRY, " "),
        into_aapa(aapa, "after", AA_RETRY, "r"),
        into_aapa(aapa, "into", &AA_RETRY.replace("aa-retry", "other"), "r"),
        into_aapa("//service[@name='jciBCA']", "into", AA_RETRY, "r"),
    ] {
        assert!(matches!(both(p.clone(), p.clone()), Err(RvpError::Package(_))), "{}", String::from_utf8_lossy(&p));
    }
}

const CARPLAY_HUD: &str =
    "<environ_var env_name=\"LD_PRELOAD\" env_value=\"/data_persist/cmu-re/pkg/cmu-re-carplay-hud/lib/libcarplayhud.so\"/>";

#[test]
fn carplay_hud_preload_is_the_only_node_allowed_into_jcicarplay() {
    let p = into_aapa("//service[@name='jciCARPLAY']", "into", CARPLAY_HUD, "r");
    assert_eq!(both(p.clone(), p.clone()).unwrap(), vec![]);
    let (m, e) = pkg(&[(SM, p.clone()), (WCP, p)]);
    assert_eq!(stock_edits(&m, &e).unwrap(), vec![format!(
        "SM service jciCARPLAY: {CARPLAY_HUD} (the CarPlay service loads the navigation bridge of cmu-re-carplay-hud). Reason: r"
    )]);
    for p in [
        into_aapa("//service[@name='jciCARPLAY']", "into", CARPLAY_HUD, " "),
        into_aapa("//service[@name='jciCARPLAY']", "before", CARPLAY_HUD, "r"),
        into_aapa("//service[@name='jciCARPLAY']", "into", AA_HUD, "r"),
        into_aapa("//service[@name='jciAAPA']", "into", CARPLAY_HUD, "r"),
        into_aapa("//service[@name='jciCARPLAY']", "into", &CARPLAY_HUD.replace("carplay-hud", "other"), "r"),
    ] {
        assert!(matches!(both(p.clone(), p.clone()), Err(RvpError::Package(_))), "{}", String::from_utf8_lossy(&p));
    }
}

const NO_AUTOCALL: &str =
    "<environ_var env_name=\"LD_PRELOAD\" env_value=\"/data_persist/cmu-re/pkg/cmu-re-multidevice-bt/lib/libno-autocall.so\"/>";

#[test]
fn no_autocall_preload_is_the_only_node_allowed_into_jcibca() {
    let bca = "//service[@name='jciBCA']";
    let p = into_aapa(bca, "into", NO_AUTOCALL, "r");
    assert_eq!(both(p.clone(), p.clone()).unwrap(), vec![]);
    let (m, e) = pkg(&[(SM, p.clone()), (WCP, p)]);
    assert_eq!(stock_edits(&m, &e).unwrap(), vec![format!(
        "SM service jciBCA: {NO_AUTOCALL} (cmu-re-multidevice-bt stops the unit from calling phones over Bluetooth by itself). Reason: r"
    )]);
    for p in [
        into_aapa(bca, "into", NO_AUTOCALL, " "),
        into_aapa(bca, "before", NO_AUTOCALL, "r"),
        into_aapa(bca, "into", AA_HUD, "r"),
        into_aapa("//service[@name='jciAAPA']", "into", NO_AUTOCALL, "r"),
        into_aapa(bca, "into", &NO_AUTOCALL.replace("multidevice-bt", "other"), "r"),
    ] {
        assert!(matches!(both(p.clone(), p.clone()), Err(RvpError::Package(_))), "{}", String::from_utf8_lossy(&p));
    }
}

#[test]
fn service_insert_only_into_the_list_or_next_to_a_service() {
    let at = |xpath: &str, position: &str| {
        let node = svc("a", "yes");
        serde_json::json!({"ops":[{"insert":{"xpath":xpath,"position":position,"node":node}}]}).to_string().into_bytes()
    };
    for (x, p) in [("//services", "into"), ("//services/service[@name='jcixmad']", "after"), ("//services/service[@name='b']", "before")] {
        assert!(both(at(x, p), at(x, p)).is_ok(), "{p} {x}");
    }
    for (x, p) in [
        ("//services/service[@name='jcixmad']", "into"),
        ("//services", "after"),
        ("//service[@name='jcixmad']", "after"),
        ("//services/service[@name='a b']", "after"),
        ("/", "into"),
    ] {
        assert!(matches!(both(at(x, p), at(x, p)), Err(RvpError::Package(_))), "{p} {x}");
    }
}

/// `stage_wifi` waits for the Bluetooth service: with Bluetooth down the store would never start,
/// and the package that broke it could not be removed.
#[test]
fn store_daemon_starts_without_bluetooth() {
    for payload in [include_str!("../ui/deploy/sm.json"), include_str!("../ui/deploy/sm_WCP.json")] {
        let v: serde_json::Value = serde_json::from_str(payload).unwrap();
        let node = v["ops"][0]["insert"]["node"].as_str().unwrap();
        let deps: Vec<_> = node.split("<dependency ").skip(1).collect();
        assert_eq!(deps.len(), 1, "{node}");
        assert!(deps[0].contains("value=\"start_network\""), "{node}");
    }
}
