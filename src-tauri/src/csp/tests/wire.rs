use super::*;

const COLOR_REPLY: &[u8] =
    b"\x06$tcp_remote_command_protocol_version=1.0\x1e$command=SyncColorCircleUIState\x1e$serial=12\x1e$detail={\"CurrentColorIndex\":1}\x1e\x00";
const REFUSED: &[u8] = b"\x15$command=Authenticate\x1e$serial=1\x1e\x00";

fn decode(bytes: &[u8]) -> Vec<Message> {
    Decoder::default().feed(bytes)
}

fn summary(messages: &[Message]) -> Vec<(Kind, &str, String)> {
    messages
        .iter()
        .map(|m| (m.kind, m.command.as_str(), Value::Object(m.detail.clone()).to_string()))
        .collect()
}

#[test]
fn encodes_the_fields_in_order() {
    let command = Command { name: "TellHeartbeat", detail: r#"{"a":1}"#.to_string() };
    assert_eq!(
        encode(&command, 37),
        b"\x01$tcp_remote_command_protocol_version=1.0\x1e$command=TellHeartbeat\x1e$serial=37\x1e$detail={\"a\":1}\x1e\x00"
    );
}

#[test]
fn reads_each_kind_of_message() {
    let messages = decode(&[COLOR_REPLY, REFUSED, b"\x01$command=Hello\x1e\x00"].concat());
    assert_eq!(
        summary(&messages),
        [
            (Kind::Success, "SyncColorCircleUIState", r#"{"CurrentColorIndex":1}"#.to_string()),
            (Kind::Refusal, "Authenticate", "{}".to_string()),
            (Kind::Command, "Hello", "{}".to_string()),
        ]
    );
}

#[test]
fn a_cut_at_any_byte_changes_nothing() {
    let noise: &[u8] = b"\x00 lost \x1e\x15";
    let stream = [noise, COLOR_REPLY, b"xx", REFUSED, b"\x06\x00", COLOR_REPLY].concat();
    let whole = decode(&stream);
    assert_eq!(whole.len(), 3);

    for cut in 0..=stream.len() {
        let mut decoder = Decoder::default();
        let mut messages = decoder.feed(&stream[..cut]);
        messages.extend(decoder.feed(&stream[cut..]));
        assert_eq!(messages, whole, "cut at {cut}");
    }

    let mut decoder = Decoder::default();
    let one_by_one: Vec<_> = stream.chunks(1).flat_map(|byte| decoder.feed(byte)).collect();
    assert_eq!(one_by_one, whole);
}

#[test]
fn a_message_is_ready_with_its_last_byte() {
    let mut decoder = Decoder::default();
    let (end, start) = COLOR_REPLY.split_last().unwrap();
    assert!(decoder.feed(start).is_empty());
    assert_eq!(decoder.feed(&[*end]).len(), 1);
}

#[test]
fn a_stray_kind_byte_does_not_hide_the_next_message() {
    for stray in [&b"\x06"[..], b"\x15\x15", b"\x01noise", b"\x06$command=Cut\x1e$det"] {
        let messages = decode(&[stray, COLOR_REPLY].concat());
        assert_eq!(messages, decode(COLOR_REPLY), "{stray:?}");
    }
}

#[test]
fn records_without_a_command_are_skipped() {
    for record in [
        &b"\x06\x00"[..],
        b"\x06hello\x00",
        b"\x06$serial=3\x1e$detail={}\x1e\x00",
        b"\x06$command=\x1e\x00",
        b"\x06$command\x1e\x00",
        b"\x06command=NoDollar\x1e\x00",
        b"\x06\xff\xfe\x1e\x00",
        b"$command=NoKind\x1e\x00",
    ] {
        assert!(decode(record).is_empty(), "{record:?}");
        assert_eq!(decode(&[record, REFUSED].concat()).len(), 1, "{record:?}");
    }
}

#[test]
fn values_can_contain_equals_signs() {
    let messages = decode(b"\x06$command=A=B\x1e$detail={\"k=\":\"$x=y=\"}\x1e\x00");
    assert_eq!(
        summary(&messages),
        [(Kind::Success, "A=B", r#"{"k=":"$x=y="}"#.to_string())]
    );
}

#[test]
fn a_detail_that_cannot_be_read_is_empty() {
    for detail in ["", "$detail=\x1e", "$detail={\"a\":\x1e", "$detail=[1]\x1e", "$detail=7\x1e"] {
        let messages = decode(format!("\x06$command=X\x1e{detail}\x00").as_bytes());
        assert_eq!(summary(&messages), [(Kind::Success, "X", "{}".to_string())], "{detail}");
    }
}

#[test]
fn data_without_an_end_does_not_fill_the_memory() {
    let mut decoder = Decoder::default();
    decoder.feed(b"\x06$detail=");
    for _ in 0..MAX_MESSAGE_BYTES / 4096 + 1 {
        assert!(decoder.feed(&[b'a'; 4096]).is_empty());
        let held = decoder.open.as_ref().map_or(0, |(_, text)| text.capacity());
        assert!(held <= 2 * MAX_MESSAGE_BYTES);
    }
    assert!(decoder.open.is_none());
    assert_eq!(decoder.feed(&[b"\x00", REFUSED].concat()).len(), 1);
}

#[test]
fn a_large_message_is_still_read() {
    let text = "z".repeat(MAX_MESSAGE_BYTES / 2);
    let messages = decode(format!("\x06$command=Big\x1e$detail={{\"t\":\"{text}\"}}\x1e\x00").as_bytes());
    assert_eq!(messages[0].detail["t"].as_str().map(str::len), Some(text.len()));
}
