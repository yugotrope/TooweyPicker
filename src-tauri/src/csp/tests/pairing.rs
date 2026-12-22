use super::*;
use crate::csp::fake_csp::web_address;

const EXAMPLE: &str = "https://companion.clip-studio.com/rc/fr?s=458ba0757b17e25a80a2757910f64582bc6a6413f447bba76b7910eb7dc3a5093d139619e89b1c6916e04682a06f6411ef";

fn example() -> Pairing {
    Pairing {
        addresses: vec!["192.168.20.31".to_string(), "10.1.2.3".to_string()],
        port: 50311,
        password: "q7Rw2LmZ".to_string(),
        generation: "G#7:2024.05".to_string(),
    }
}

#[test]
fn reads_a_companion_mode_address() {
    assert_eq!(Pairing::from_web_address(EXAMPLE), Ok(example()));
}

#[test]
fn tolerates_how_people_paste() {
    let code = EXAMPLE.split_once("?s=").unwrap().1;
    for address in [
        format!("  {EXAMPLE}\r\n"),
        format!("companion.clip-studio.com/rc/fr?s={code}"),
        format!("https://companion.clip-studio.com/rc/fr?lang=en&s={}&x=1#top", code.to_uppercase()),
    ] {
        assert_eq!(Pairing::from_web_address(&address), Ok(example()), "{address}");
    }
}

#[test]
fn ignores_spaces_empty_addresses_and_further_fields() {
    let pairing =
        Pairing::from_web_address(&web_address(" 10.0.0.9 ,, 10.0.0.8,\t 4711 \t pw \tg\tmore\t"));
    let expected = Pairing {
        addresses: vec!["10.0.0.9".to_string(), "10.0.0.8".to_string()],
        port: 4711,
        password: " pw ".to_string(),
        generation: "g".to_string(),
    };
    assert_eq!(pairing, Ok(expected));
}

#[test]
fn malformed_addresses_give_an_error_that_does_not_repeat_them() {
    let not_text = hex::encode(masked(&[0xff, 0xfe, 0x09], CODE_MASK));
    for address in [
        String::new(),
        "hello".to_string(),
        "https://companion.clip-studio.com/rc/fr".to_string(),
        "https://companion.clip-studio.com/rc/fr?x=458b".to_string(),
        "https://companion.clip-studio.com/rc/fr?s=".to_string(),
        "https://companion.clip-studio.com/rc/fr?s=xyzxyz".to_string(),
        "https://companion.clip-studio.com/rc/fr?s=458".to_string(),
        format!("https://companion.clip-studio.com/rc/fr?s={not_text}"),
        EXAMPLE[..EXAMPLE.len() - 40].to_string(),
        web_address("10.0.0.9\t4711\tsecret"),
        web_address("10.0.0.9\t4711\t\tg"),
        web_address("10.0.0.9\t0\tsecret\tg"),
        web_address("10.0.0.9\t65536\tsecret\tg"),
        web_address("10.0.0.9\tport\tsecret\tg"),
    ] {
        let message = Pairing::from_web_address(&address).expect_err(&address);
        assert!(message.contains("Companion Mode address"), "{message}");
        assert!(!message.contains("secret") && !message.contains("s="), "{message}");
    }
}

#[test]
fn tokens_match_the_known_ones() {
    assert_eq!(token("q7Rw2LmZ"), "c7e2c0b395cf8cec");
    assert_eq!(
        token(RECONNECT_MARKER),
        "cdaebaecfcd893d3b6fdaac9e682c2bcfdaa87f184c7a0f7b7d3a38cd7a7f9a1d5debc9ffcefb9aa89"
    );
    assert_eq!(token(""), "");
}

#[test]
fn new_passwords_are_eight_letters_and_digits_and_differ() {
    let passwords: std::collections::HashSet<String> = (0..50).map(|_| new_password()).collect();
    assert_eq!(passwords.len(), 50);
    assert!(passwords
        .iter()
        .all(|p| p.len() == 8 && p.bytes().all(|b| b.is_ascii_alphanumeric())));
}
