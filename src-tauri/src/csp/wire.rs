use super::commands::Command;
use serde_json::{Map, Value};

const PROTOCOL_VERSION: &str = "1.0";
const FIELD_END: u8 = 0x1E;
const MESSAGE_END: u8 = 0x00;
/// Far more than any real message, so that data without an end cannot fill the memory.
const MAX_MESSAGE_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Command = 0x01,
    Success = 0x06,
    Refusal = 0x15,
}

impl Kind {
    fn from_byte(byte: u8) -> Option<Self> {
        [Self::Command, Self::Success, Self::Refusal]
            .into_iter()
            .find(|kind| *kind as u8 == byte)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Message {
    pub kind: Kind,
    pub command: String,
    /// Empty when the message had none that can be read.
    pub detail: Map<String, Value>,
}

pub fn encode(command: &Command, serial: u64) -> Vec<u8> {
    let serial = serial.to_string();
    let fields = [
        ("tcp_remote_command_protocol_version", PROTOCOL_VERSION),
        ("command", command.name),
        ("serial", &serial),
        ("detail", &command.detail),
    ];
    let mut bytes = vec![Kind::Command as u8];
    for (name, value) in fields {
        bytes.extend_from_slice(format!("${name}={value}").as_bytes());
        bytes.push(FIELD_END);
    }
    bytes.push(MESSAGE_END);
    bytes
}

/// Turns received bytes into messages, however they were cut up on the way.
#[derive(Default)]
pub struct Decoder {
    /// The message being read, once its kind byte has arrived.
    open: Option<(Kind, Vec<u8>)>,
}

impl Decoder {
    pub fn feed(&mut self, bytes: &[u8]) -> Vec<Message> {
        bytes.iter().filter_map(|byte| self.push(*byte)).collect()
    }

    fn push(&mut self, byte: u8) -> Option<Message> {
        // A kind byte never appears inside a message, so it always starts a new one.
        if let Some(kind) = Kind::from_byte(byte) {
            self.open = Some((kind, Vec::new()));
            return None;
        }
        if byte == MESSAGE_END {
            let (kind, text) = self.open.take()?;
            return parse(kind, &text);
        }
        let (_, text) = self.open.as_mut()?;
        if text.len() < MAX_MESSAGE_BYTES {
            text.push(byte);
        } else {
            self.open = None;
        }
        None
    }
}

/// `None` when the text is not a message.
fn parse(kind: Kind, text: &[u8]) -> Option<Message> {
    let mut command = None;
    let mut detail = Map::new();
    for field in text.split(|byte| *byte == FIELD_END) {
        let field = String::from_utf8_lossy(field);
        match field.strip_prefix('$').and_then(|f| f.split_once('=')) {
            Some(("command", name)) if !name.is_empty() => command = Some(name.to_string()),
            Some(("detail", json)) => detail = serde_json::from_str(json).unwrap_or_default(),
            _ => {}
        }
    }
    Some(Message { kind, command: command?, detail })
}

#[cfg(test)]
#[path = "tests/wire.rs"]
mod tests;
