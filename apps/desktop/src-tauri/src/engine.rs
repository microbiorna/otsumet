//! Starts the packaged Python engine and hands its address to the interface.
//!
//! The engine picks a free loopback port and prints one JSON line on stdout with the port and
//! a random bearer token. It exits by itself when its stdin closes, which happens when this
//! process ends for any reason, so a crash never leaves an engine running.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State, async_runtime::Mutex};
use tauri_plugin_shell::{
    ShellExt,
    process::{CommandChild, CommandEvent},
};

/// Unpacking on first launch can be slow, more so while antivirus software scans the files.
const START_TIMEOUT: Duration = Duration::from_secs(90);

#[derive(Clone, Serialize)]
pub struct Connection {
    url: String,
    token: String,
}

#[derive(Deserialize)]
struct Handshake {
    port: u16,
    token: String,
}

struct Running {
    connection: Connection,
    /// Holds the engine's stdin open. Dropping it asks the engine to exit.
    _child: CommandChild,
}

#[derive(Default)]
pub struct Engine {
    running: Mutex<Option<Running>>,
}

impl Engine {
    /// Returns the running engine's address, starting the engine first if there is none.
    async fn connect(&self, app: &AppHandle) -> Result<Connection, String> {
        let mut running = self.running.lock().await;
        if let Some(engine) = running.as_ref() {
            return Ok(engine.connection.clone());
        }

        let (mut events, child) = app
            .shell()
            .sidecar("engine")
            .map_err(|e| format!("The analysis engine is missing from this installation. Reinstall the app. ({e})"))?
            .args(["--watch-stdin"])
            .spawn()
            .map_err(|e| format!("The analysis engine could not be started. Security software may be blocking it. ({e})"))?;

        let mut log = String::new();
        let handshake = tokio::time::timeout(START_TIMEOUT, async {
            while let Some(event) = events.recv().await {
                match event {
                    CommandEvent::Stdout(line) => {
                        if let Ok(h) = serde_json::from_slice::<Handshake>(&line) {
                            return Ok(h);
                        }
                    }
                    CommandEvent::Stderr(line) => log.push_str(&String::from_utf8_lossy(&line)),
                    CommandEvent::Error(e) => return Err(e),
                    CommandEvent::Terminated(status) => {
                        return Err(format!(
                            "it exited with code {}. {}",
                            status.code.unwrap_or(-1),
                            tail(&log)
                        ));
                    }
                    _ => {}
                }
            }
            Err("it closed its output unexpectedly".to_string())
        })
        .await
        .map_err(|_| {
            "The analysis engine did not start in time. Close other programs and try again."
                .to_string()
        })?
        .map_err(|e| format!("The analysis engine failed to start: {e}"))?;

        let connection = Connection {
            url: format!("http://127.0.0.1:{}", handshake.port),
            token: handshake.token,
        };
        *running = Some(Running {
            connection: connection.clone(),
            _child: child,
        });

        // Keep reading, so the engine never blocks on a full pipe, and notice when it stops.
        // The next request from the interface then starts a new one.
        let app = app.clone();
        let token = connection.token.clone();
        tauri::async_runtime::spawn(async move {
            while let Some(event) = events.recv().await {
                match event {
                    CommandEvent::Stdout(line) | CommandEvent::Stderr(line) => {
                        eprintln!("engine: {}", String::from_utf8_lossy(&line).trim_end())
                    }
                    CommandEvent::Terminated(_) => break,
                    _ => {}
                }
            }
            let engine = app.state::<Engine>();
            let mut running = engine.running.lock().await;
            if running
                .as_ref()
                .is_some_and(|r| r.connection.token == token)
            {
                *running = None;
            }
        });
        Ok(connection)
    }

    /// Stops the engine when the app quits.
    pub fn stop(&self) {
        if let Ok(mut running) = self.running.try_lock() {
            running.take();
        }
    }
}

fn tail(log: &str) -> &str {
    let start = log.char_indices().rev().nth(400).map_or(0, |(i, _)| i);
    log[start..].trim()
}

#[tauri::command]
pub async fn engine_connection(
    app: AppHandle,
    engine: State<'_, Engine>,
) -> Result<Connection, String> {
    engine.connect(&app).await
}
