use std::path::PathBuf;

#[derive(Clone, Debug)]
#[allow(dead_code)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub memory_dir: PathBuf,
    pub data_dir: PathBuf,
    pub db_path: PathBuf,
    pub tantivy_dir: PathBuf,
    pub docker_socket: String,
    pub static_dir: PathBuf,
    pub max_concurrent_turns: usize,
    pub allowed_origins: Vec<String>,
    pub docker_host_ip: String,
    pub tool_throttle_enabled: bool,
    pub tool_throttle_intervals_ms: Vec<u64>,
    pub tool_throttle_max_ms: u64,
    pub tool_throttle_idle_reset_ms: u64,
    pub tool_throttle_max_chars: usize,
    pub tool_throttle_max_images: usize,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let host = std::env::var("SYNDAE_HOST")
            .unwrap_or_else(|_| "127.0.0.1".to_string());
        let port = std::env::var("SYNDAE_PORT")
            .ok()
            .and_then(|p| p.parse().ok())
            .unwrap_or(3000);
        let memory_dir = std::env::var("SYNDAE_MEMORY_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("./memory"));
        let data_dir = std::env::var("SYNDAE_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("./data"));
        let db_path = data_dir.join("syndae.db");
        let tantivy_dir = data_dir.join("tantivy_index");
        let docker_socket = std::env::var("DOCKER_SOCKET")
            .unwrap_or_else(|_| "/var/run/docker.sock".to_string());
        let static_dir = std::env::var("SYNDAE_STATIC_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("./ui/dist"));
        let max_concurrent_turns = std::env::var("SYNDAE_MAX_CONCURRENT_TURNS")
            .ok()
            .and_then(|m| m.parse().ok())
            .unwrap_or(1);
        let allowed_origins = std::env::var("SYNDAE_ALLOWED_ORIGINS")
            .ok()
            .map(|s| {
                s.split(',')
                    .map(|item| item.trim().to_string())
                    .filter(|item| !item.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        let docker_host_ip = std::env::var("SYNDAE_DOCKER_HOST_IP")
            .unwrap_or_else(|_| "127.0.0.1".to_string());
        let tool_throttle_enabled = std::env::var("SYNDAE_TOOL_THROTTLE_ENABLED")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(true);
        let tool_throttle_intervals_ms = std::env::var("SYNDAE_TOOL_THROTTLE_INTERVALS")
            .ok()
            .map(|s| {
                s.split(',')
                    .filter_map(|val| {
                        val.trim().parse::<u64>().ok().map(|num| {
                            if num <= 60 { num * 1000 } else { num }
                        })
                    })
                    .collect::<Vec<u64>>()
            })
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| vec![1000, 2000, 4000, 16000]);
        let tool_throttle_max_ms = std::env::var("SYNDAE_TOOL_THROTTLE_MAX_SECS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .map(|s| s * 1000)
            .unwrap_or(16000);
        let tool_throttle_idle_reset_ms = std::env::var("SYNDAE_TOOL_THROTTLE_RESET_SECS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .map(|s| s * 1000)
            .unwrap_or(15000);
        let tool_throttle_max_chars = std::env::var("SYNDAE_TOOL_THROTTLE_MAX_CHARS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(8000);
        let tool_throttle_max_images = std::env::var("SYNDAE_TOOL_THROTTLE_MAX_IMAGES")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(3);

        Self {
            host,
            port,
            memory_dir,
            data_dir,
            db_path,
            tantivy_dir,
            docker_socket,
            static_dir,
            max_concurrent_turns,
            allowed_origins,
            docker_host_ip,
            tool_throttle_enabled,
            tool_throttle_intervals_ms,
            tool_throttle_max_ms,
            tool_throttle_idle_reset_ms,
            tool_throttle_max_chars,
            tool_throttle_max_images,
        }
    }
}
