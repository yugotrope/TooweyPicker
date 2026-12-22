use super::commands::{Command, AUTHENTICATE};
use super::inbox::{Inbox, LinkId, News};
use super::wire::{encode, Decoder, Kind, Message};
use std::io::{self, ErrorKind, Read, Write};
use std::net::{Ipv4Addr, Shutdown, SocketAddr, TcpStream};
use std::sync::Arc;
use std::time::{Duration, Instant};

const CONNECT_LIMIT: Duration = Duration::from_millis(1200);
const LOGIN_LIMIT: Duration = Duration::from_secs(3);
const WRITE_LIMIT: Duration = Duration::from_secs(2);
/// On Windows, shutting a socket down does not wake a read that is under way, so the listener looks
/// up this often. It rarely has to: replies to the polls keep waking it.
const LISTEN_LIMIT: Duration = Duration::from_secs(1);
const READ_SIZE: usize = 4096;

/// The sending half of a connection that is logged in. Dropping it ends the connection.
pub struct Link {
    socket: TcpStream,
    last_serial: u64,
}

/// The receiving half.
pub struct Incoming {
    socket: TcpStream,
    decoder: Decoder,
    /// Arrived together with the reply to the login.
    early: Vec<Message>,
}

impl Link {
    /// Connects and logs in. The error is a reason for the user, to go after a colon.
    pub fn open(host: Ipv4Addr, port: u16, log_in: &Command) -> Result<(Self, Incoming), String> {
        let address = SocketAddr::from((host, port));
        let connect = || {
            let socket = TcpStream::connect_timeout(&address, CONNECT_LIMIT)?;
            socket.set_nodelay(true)?;
            socket.set_write_timeout(Some(WRITE_LIMIT))?;
            let reading = socket.try_clone()?;
            Ok((Self { socket, last_serial: 0 }, reading))
        };
        let (mut link, socket) = connect().map_err(|e| reason(&e))?;
        link.send(log_in).map_err(|e| reason(&e))?;
        let incoming = Incoming { socket, decoder: Decoder::default(), early: Vec::new() };
        Ok((link, incoming.after_login()?))
    }

    pub fn send(&mut self, command: &Command) -> io::Result<()> {
        self.last_serial += 1;
        self.socket.write_all(&encode(command, self.last_serial))
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        let _ = self.socket.shutdown(Shutdown::Both);
    }
}

impl Incoming {
    fn after_login(mut self) -> Result<Self, String> {
        let deadline = Instant::now() + LOGIN_LIMIT;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(reason(&ErrorKind::TimedOut.into()));
            }
            self.socket.set_read_timeout(Some(left)).map_err(|e| reason(&e))?;
            let mut messages = self.read().map_err(|e| reason(&e))?.into_iter();
            let reply = messages.find(|m| m.kind != Kind::Command && m.command == AUTHENTICATE);
            match reply.map(|reply| reply.kind) {
                None => {}
                Some(Kind::Success) => {
                    self.early = messages.collect();
                    self.socket.set_read_timeout(Some(LISTEN_LIMIT)).map_err(|e| reason(&e))?;
                    return Ok(self);
                }
                Some(_) => return Err("Clip Studio Paint refused the login".to_string()),
            }
        }
    }

    /// Passes everything on from a thread of its own, until the connection ends or the inbox closes
    /// the link.
    pub fn listen(mut self, inbox: Arc<Inbox>, link: LinkId) -> io::Result<()> {
        let run = move || {
            let mut messages = std::mem::take(&mut self.early);
            while inbox.is_open(link) {
                for message in messages {
                    if !inbox.deliver(link, News::Message(message)) {
                        return;
                    }
                }
                messages = match self.read() {
                    Ok(messages) => messages,
                    Err(error) => {
                        inbox.deliver(link, News::Ended(reason(&error)));
                        return;
                    }
                };
            }
        };
        std::thread::Builder::new().name("csp-listener".into()).spawn(run)?;
        Ok(())
    }

    /// The messages that one read completes. There can be none, also because nothing came in time.
    fn read(&mut self) -> io::Result<Vec<Message>> {
        let mut buffer = [0; READ_SIZE];
        match self.socket.read(&mut buffer) {
            Ok(0) => Err(ErrorKind::ConnectionAborted.into()),
            Ok(length) => Ok(self.decoder.feed(&buffer[..length])),
            Err(error) => match error.kind() {
                ErrorKind::TimedOut | ErrorKind::WouldBlock | ErrorKind::Interrupted => {
                    Ok(Vec::new())
                }
                _ => Err(error),
            },
        }
    }
}

/// A network error in plain words.
pub fn reason(error: &io::Error) -> String {
    match error.kind() {
        ErrorKind::TimedOut | ErrorKind::WouldBlock => "there was no answer".to_string(),
        ErrorKind::ConnectionRefused => "nothing is listening there".to_string(),
        ErrorKind::ConnectionAborted | ErrorKind::ConnectionReset | ErrorKind::BrokenPipe => {
            "Clip Studio Paint closed the connection".to_string()
        }
        _ => error.to_string(),
    }
}

#[cfg(test)]
#[path = "tests/link.rs"]
mod tests;
