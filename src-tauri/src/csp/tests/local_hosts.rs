use super::*;

fn hosts(addresses: &[&str]) -> (Vec<String>, bool) {
    let addresses: Vec<String> = addresses.iter().map(|a| a.to_string()).collect();
    let LocalHosts { hosts, skipped } = local_hosts(&addresses);
    (hosts.iter().map(Ipv4Addr::to_string).collect(), skipped)
}

#[test]
fn this_pc_comes_first_and_only_once() {
    assert_eq!(hosts(&[]), (vec!["127.0.0.1".to_string()], false));
    let (list, skipped) = hosts(&["192.168.7.2", "127.0.0.1", "10.9.8.7", "192.168.7.2"]);
    assert_eq!(list, ["127.0.0.1", "192.168.7.2", "10.9.8.7"]);
    assert!(!skipped);
}

#[test]
fn anything_outside_the_local_network_is_skipped() {
    for address in ["203.0.113.5", "172.32.0.1", "example.com", "::1", "10.0.0.1:80", ""] {
        assert_eq!(hosts(&[address]), (vec!["127.0.0.1".to_string()], true), "{address}");
    }
    for address in ["172.16.0.1", "172.31.255.1", "169.254.3.4", "127.0.0.8"] {
        assert_eq!(hosts(&[address]).0, ["127.0.0.1", address]);
    }
}
