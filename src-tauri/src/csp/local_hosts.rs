use std::net::Ipv4Addr;

#[derive(Debug, PartialEq, Eq)]
pub struct LocalHosts {
    pub hosts: Vec<Ipv4Addr>,
    /// Whether anything was left out for not being a local address.
    pub skipped: bool,
}

/// This PC first, because CSP usually runs on it, then the other addresses that are on the local
/// network.
pub fn local_hosts(addresses: &[String]) -> LocalHosts {
    let mut hosts = vec![Ipv4Addr::LOCALHOST];
    let mut skipped = false;
    for address in addresses {
        match address.parse::<Ipv4Addr>() {
            Ok(ip) if ip.is_loopback() || ip.is_private() || ip.is_link_local() => {
                if !hosts.contains(&ip) {
                    hosts.push(ip);
                }
            }
            _ => skipped = true,
        }
    }
    LocalHosts { hosts, skipped }
}

#[cfg(test)]
#[path = "tests/local_hosts.rs"]
mod tests;
