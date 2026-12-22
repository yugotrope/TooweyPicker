use super::super::fake_csp::FakeCsp;
use super::*;

#[test]
fn dropping_the_link_ends_the_connection_even_while_the_other_half_lives() {
    let csp = FakeCsp::start();
    let port = csp.port();
    let opening = std::thread::spawn(move || {
        Link::open(Ipv4Addr::LOCALHOST, port, &Command::log_in("g", "aa", "bb"))
    });
    let mut peer = csp.accept_login();
    let (link, _incoming) = opening.join().unwrap().unwrap();
    drop(link);
    peer.wait_until_closed();
}
