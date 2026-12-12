use std::sync::Arc;
use tokio::sync::broadcast;

use crate::agent::AgentRunner;
use crate::config::AppConfig;
use crate::db::Database;
use crate::docker::DockerOrchestrator;
use crate::hitl::HitlGate;
use crate::mcp::McpRegistry;
use crate::memory::MemoryManager;
use crate::router::MultiModelRouter;
use crate::telemetry::TelemetryCollector;

#[derive(Clone)]
pub struct AppState {
    pub config: AppConfig,
    pub db: Database,
    pub memory: MemoryManager,
    pub docker: DockerOrchestrator,
    pub mcp: McpRegistry,
    pub hitl: HitlGate,
    pub router: MultiModelRouter,
    pub telemetry: TelemetryCollector,
    #[allow(dead_code)]
    pub agent: Arc<AgentRunner>,
    pub turn_queue: Arc<crate::agent::queue::TurnQueue>,
    pub tool_throttle: Arc<crate::agent::throttle::InboundThrottle>,
    pub scheduler: Arc<crate::agent::scheduler::AutomationScheduler>,
    pub ws_broadcast: broadcast::Sender<String>,
}

impl AppState {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        config: AppConfig,
        db: Database,
        memory: MemoryManager,
        docker: DockerOrchestrator,
        mcp: McpRegistry,
        hitl: HitlGate,
        router: MultiModelRouter,
        telemetry: TelemetryCollector,
    ) -> Self {
        let agent = Arc::new(AgentRunner::new(
            db.clone(),
            memory.clone(),
            mcp.clone(),
            hitl.clone(),
            router.clone(),
            telemetry.clone(),
            docker.clone(),
        ));

        let turn_queue = crate::agent::queue::TurnQueue::new(agent.clone(), config.max_concurrent_turns);

        let (ws_broadcast, _) = broadcast::channel(1024);

        let tool_throttle_config = crate::agent::throttle::ToolThrottleConfig {
            enabled: config.tool_throttle_enabled,
            intervals_ms: config.tool_throttle_intervals_ms.clone(),
            max_interval_ms: config.tool_throttle_max_ms,
            idle_reset_ms: config.tool_throttle_idle_reset_ms,
            max_aggregated_chars: config.tool_throttle_max_chars,
            max_aggregated_images: config.tool_throttle_max_images,
        };
        let tool_throttle = crate::agent::throttle::InboundThrottle::new(
            tool_throttle_config,
            turn_queue.clone(),
            ws_broadcast.clone(),
        );
        let scheduler = crate::agent::scheduler::AutomationScheduler::spawn(
            db.clone(),
            turn_queue.clone(),
            ws_broadcast.clone(),
        );

        Self {
            config,
            db,
            memory,
            docker,
            mcp,
            hitl,
            router,
            telemetry,
            agent,
            turn_queue,
            tool_throttle,
            scheduler,
            ws_broadcast,
        }
    }
}
