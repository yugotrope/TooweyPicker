use rand::distributions::{Alphanumeric, DistString};
use rand::rngs::OsRng;

const CODE_MASK: [u8; 7] = [0x74, 0xB2, 0x92, 0x5B, 0x4A, 0x21, 0xDA];
const PASSWORD_MASK: [u8; 7] = [0xB6, 0xD5, 0x92, 0xC4, 0xA7, 0x83, 0xE1];
const PASSWORD_LENGTH: usize = 8;

/// Sent in place of a password to log in with a saved session.
pub const RECONNECT_MARKER: &str = "{{(([[reconnection request marker]]))}}\r\n";

/// What the QR code of Companion Mode says.
#[derive(Clone, PartialEq, Eq)]
#[cfg_attr(test, derive(Debug))]
pub struct Pairing {
    pub addresses: Vec<String>,
    pub port: u16,
    pub password: String,
    pub generation: String,
}

impl Pairing {
    /// Reads the web address in the QR code. The errors never repeat it, because it holds the
    /// password.
    pub fn from_web_address(address: &str) -> Result<Self, String> {
        let code = code_parameter(address.trim())
            .ok_or("This is not a Companion Mode address. Copy the whole address and try again.")?;
        let damaged = "The Companion Mode address is damaged or incomplete.";
        let bytes = hex::decode(code).map_err(|_| damaged)?;
        let text = String::from_utf8(masked(&bytes, CODE_MASK)).map_err(|_| damaged)?;

        let mut fields = text.split('\t');
        let mut next = || fields.next().ok_or(damaged);
        let (addresses, port, password, generation) = (next()?, next()?, next()?, next()?);
        let port = port.trim().parse().ok().filter(|port| *port != 0);
        if password.is_empty() {
            return Err(damaged.to_string());
        }
        Ok(Self {
            addresses: addresses
                .split(',')
                .map(str::trim)
                .filter(|address| !address.is_empty())
                .map(str::to_string)
                .collect(),
            port: port.ok_or("The Companion Mode address has no valid port.")?,
            password: password.to_string(),
            generation: generation.to_string(),
        })
    }
}

fn code_parameter(address: &str) -> Option<&str> {
    let (_, query) = address.split_once('?')?;
    let query = query.split('#').next()?;
    query.split('&').find_map(|pair| pair.strip_prefix("s="))
}

/// The form in which a password is sent.
pub fn token(password: &str) -> String {
    hex::encode(masked(password.as_bytes(), PASSWORD_MASK))
}

pub fn new_password() -> String {
    Alphanumeric.sample_string(&mut OsRng, PASSWORD_LENGTH)
}

fn masked(bytes: &[u8], mask: [u8; 7]) -> Vec<u8> {
    bytes.iter().zip(mask.iter().cycle()).map(|(byte, mask)| byte ^ mask).collect()
}

#[cfg(test)]
#[path = "tests/pairing.rs"]
mod tests;
