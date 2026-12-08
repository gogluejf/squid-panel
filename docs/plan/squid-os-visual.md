# EPIC: Squid-OS Visual Feedback Pane
Why: The agent can speak with os-voice but has no visual channel. User wants a live pane that shows what the agent is doing — progress, charts, media, diagrams — so they can stay informed while busy or working remotely on mobile.
Outcomes: A Vite-powered React pane running as a systemd user service, branded with Squid-OS design. Agent pushes JSON specs via a CLI at end of turn. Pane redraws live with animation. Mobile-accessible via LAN/Tailscale.

## MILESTONE: 1 - Vite App + Service
Pattern: Client-server with WebSocket push
Objective: Persistent Vite dev server running as a systemd user service, serving a React app with Squid-OS branding. Accepts JSON specs via HTTP POST, pushes updates to the pane via WebSocket.
Success: Service starts on boot, pane loads in browser, receives and renders a test JSON spec in real time.
Diagram: graph TD\n    A[Agent CLI] --> B[Vite Server]\n    B --> C[React Pane]\n    C --> D[Visual Zone]\n    C --> E[Bottom Nav Space]\n    D --> F[Component Renderer]

### TASK: 1.1 - Scaffold Vite + React app
Type: chore
What: Initialize Vite React project with Squid-OS branding, logo from presentations/profile/assets, visual zone layout, bottom nav space reserved.
Why: Foundation for the pane — gives us the shell to render components into.
Files: + squid-os-visual/package.json
Files: + squid-os-visual/vite.config.ts
Files: + squid-os-visual/index.html
Files: + squid-os-visual/src/main.tsx
Files: + squid-os-visual/src/App.tsx
Files: + squid-os-visual/src/styles.css
Snippet: // App.tsx skeleton\nfunction App() {\n  return (\n    <div class='pane'>\n      <header class='brand'>\n        <img src='/assets/squid-os.png' alt='Squid-OS' />\n      </header>\n      <main class='visual-zone'>\n        {/* Component renders here */}\n      </main>\n      <footer class='nav-space'>\n        {/* Future navigation buttons */}\n      </footer>\n    </div>\n  );\n}
Acceptance: Vite dev server starts without errors
Acceptance: Squid-OS logo displays in header
Acceptance: Visual zone takes up main area
Acceptance: Bottom nav space is reserved but empty
Verification: cd squid-os-visual && npm run dev

### TASK: 1.2 - WebSocket server + JSON POST endpoint
Type: feature
What: Add WebSocket server to Vite config that listens for JSON POSTs and pushes specs to connected clients in real time.
Why: Enables instant pane updates when agent calls visual-show — no polling, no HMR delay.
Files: ~ squid-os-visual/vite.config.ts
Files: + squid-os-visual/src/server.ts
Snippet: // server.ts\nimport { WebSocketServer } from 'ws';\n\nconst wss = new WebSocketServer({ port: 9377 });\n\nwss.on('connection', ws => {\n  ws.on('message', data => {\n    const spec = JSON.parse(data);\n    // Broadcast to all clients\n    wss.clients.forEach(client => {\n      if (client.readyState === 1) {\n        client.send(JSON.stringify(spec));\n      }\n    });\n  });\n});
Acceptance: Server listens on port 9377
Acceptance: POST /spec with JSON body broadcasts to WebSocket clients
Acceptance: Connected clients receive spec within 100ms
Verification: curl -X POST http://localhost:9377/spec -d '{"type":"test"}'

### TASK: 1.3 - Systemd user service for Vite
Type: feature
What: Create systemd user service file that starts the Vite dev server on boot and keeps it running.
Why: Pane must be always available — user can't manually start it every session.
Files: + squid-os-visual/squid-visual.service
Snippet: [Unit]\nDescription=Squid-OS Visual Pane\nAfter=network.target\n\n[Service]\nType=simple\nWorkingDirectory=%h/src/squid-os-visual\nExecStart=/usr/bin/npm run dev\nRestart=on-failure\nRestartSec=5\n\n[Install]\nWantedBy=default.target
Acceptance: Service starts Vite on boot
Acceptance: Service restarts on failure
Acceptance: systemctl --user status squid-visual shows active
Verification: systemctl --user start squid-visual && systemctl --user status squid-visual

## MILESTONE: 2 - Component Catalog v1
Pattern: Declarative JSON spec with fixed primitive renderers
Objective: Implement 12 React components that render from JSON specs: progress, status, chart, media, code, flow, timer, custom SVG, notification, stats cards, timeline, gauge. Each component animates state changes natively.
Success: All 12 components render correctly from test JSON specs, animation plays on state transitions, unknown types show fallback card.
Diagram: graph TD\n    A[JSON Spec] --> B[Renderer]\n    B --> C[Progress]\n    B --> D[Status]\n    B --> E[Chart]\n    B --> F[Media]\n    B --> G[Code]\n    B --> H[Flow]\n    B --> I[Timer]\n    B --> J[Custom SVG]\n    B --> K[Notification]\n    B --> L[Stats Cards]\n    B --> M[Timeline]\n    B --> N[Gauge]

### TASK: 2.1 - Progress component
Type: feature
What: Implement React component that renders plan steps with done/active/pending states and animated fill transition.
Why: Core visual for showing work progress — user sees what's done and what's next.
Files: + squid-os-visual/src/components/Progress.tsx
Snippet: // Progress.tsx\ninterface Step {\n  name: string;\n  state: 'done' | 'active' | 'pending';\n}\n\ninterface ProgressProps {\n  title: string;\n  steps: Step[];\n}\n\nfunction Progress({ title, steps }: ProgressProps) {\n  return (\n    <div class='progress'>\n      <h3>{title}</h3>\n      <div class='steps'>\n        {steps.map((step, i) => (\n          <div key={i} class='step' data-state={step.state}>\n            {step.state === 'done' ? '✓' : step.state === 'active' ? '→' : '○'}\n            {' '}{step.name}\n          </div>\n        ))}\n      </div>\n    </div>\n  );\n}
Acceptance: Renders list of steps with correct icons
Acceptance: Active step has distinct styling
Acceptance: Transition animation plays when state changes
Verification: npm run dev and POST test JSON

### TASK: 2.2 - Status component
Type: feature
What: Implement React component that renders status rows with any icon (emoji, SVG, text) and label.
Why: Quick glance at system state — git, services, tests, anything with a status.
Files: + squid-os-visual/src/components/Status.tsx
Snippet: // Status.tsx\ninterface StatusRow {\n  icon: string;\n  label: string;\n  state?: 'ok' | 'warn' | 'error';\n}\n\ninterface StatusProps {\n  rows: StatusRow[];\n}\n\nfunction Status({ rows }: StatusProps) {\n  return (\n    <div class='status'>\n      {rows.map((row, i) => (\n        <div key={i} class='row' data-state={row.state}>\n          <span class='icon'>{row.icon}</span>\n          <span class='label'>{row.label}</span>\n        </div>\n      ))}\n    </div>\n  );\n}
Acceptance: Renders rows with icons and labels
Acceptance: State classes apply correct colors
Acceptance: Supports emoji, text, or SVG icons
Verification: POST test JSON with mixed icon types

### TASK: 2.3 - Chart component
Type: feature
What: Implement React component that renders sparkline or bar charts from numeric data arrays using hand-rolled SVG.
Why: Visualize trends over time — tokens, build times, scores — without heavy chart libraries.
Files: + squid-os-visual/src/components/Chart.tsx
Snippet: // Chart.tsx\ninterface ChartProps {\n  data: number[];\n  type: 'sparkline' | 'bar';\n  labels?: string[];\n}\n\nfunction Chart({ data, type, labels }: ChartProps) {\n  // Hand-rolled SVG: polyline for sparkline, rect for bars\n  return (\n    <div class='chart'>\n      <svg viewBox='0 0 200 100'>\n        {/* SVG paths/rects generated from data */}\n      </svg>\n    </div>\n  );\n}
Acceptance: Renders sparkline for type=sparkline
Acceptance: Renders bars for type=bar
Acceptance: Handles empty data gracefully
Verification: POST test JSON with numeric array

### TASK: 2.4 - Media component
Type: feature
What: Implement React component that auto-detects file type (image/audio/video) by extension and renders appropriate player or viewer.
Why: Show screenshots, sprites, mp3s, videos in one primitive — no separate components needed.
Files: + squid-os-visual/src/components/Media.tsx
Snippet: // Media.tsx\ninterface MediaProps {\n  path: string;\n}\n\nfunction Media({ path }: MediaProps) {\n  const ext = path.split('.').pop();\n  if (['png','jpg','jpeg','gif','webp'].includes(ext)) {\n    return <img src={path} alt='media' />;\n  }\n  if (['mp3','wav','ogg'].includes(ext)) {\n    return <audio controls src={path} />;\n  }\n  if (['mp4','webm'].includes(ext)) {\n    return <video controls src={path} />;\n  }\n  return <div>Unsupported: {ext}</div>;\n}
Acceptance: Renders img for image extensions
Acceptance: Renders audio player for audio extensions
Acceptance: Renders video player for video extensions
Acceptance: Shows fallback for unknown types
Verification: POST test JSON with various file paths

### TASK: 2.5 - Code component
Type: feature
What: Implement React component that displays code or markdown with syntax highlighting using shiki and marked.
Why: Show file diffs, code snippets, or formatted docs cleanly — reuse existing libs.
Files: + squid-os-visual/src/components/Code.tsx
Snippet: // Code.tsx\ninterface CodeProps {\n  content: string;\n  language?: string;\n  format?: 'code' | 'markdown';\n}\n\nfunction Code({ content, language, format }: CodeProps) {\n  // Use shiki for syntax highlighting\n  // Use marked for markdown rendering\n  return (\n    <div class='code'>\n      <pre><code>{content}</code></pre>\n    </div>\n  );\n}
Acceptance: Renders code with syntax highlighting
Acceptance: Renders markdown as formatted HTML
Acceptance: Handles empty content gracefully
Verification: POST test JSON with code block

### TASK: 2.6 - Flow component
Type: feature
What: Implement React component that renders nodes and edges as SVG with animated state transitions (active nodes pulse, edges draw themselves).
Why: Visualize workflow or state machine — user sees where work is happening and what's done.
Files: + squid-os-visual/src/components/Flow.tsx
Snippet: // Flow.tsx\ninterface Node {\n  id: string;\n  label: string;\n  state: 'pending' | 'active' | 'done' | 'error';\n}\n\ninterface Edge {\n  from: string;\n  to: string;\n}\n\ninterface FlowProps {\n  nodes: Node[];\n  edges: Edge[];\n}\n\nfunction Flow({ nodes, edges }: FlowProps) {\n  // SVG generation with animated transitions\n  return (\n    <div class='flow'>\n      <svg viewBox='0 0 400 300'>\n        {/* Nodes and edges rendered with CSS animations */}\n      </svg>\n    </div>\n  );\n}
Acceptance: Renders nodes with correct state styling
Acceptance: Active nodes have pulse animation
Acceptance: Edges draw from source to target
Acceptance: Done nodes show checkmark
Verification: POST test JSON with nodes and edges

### TASK: 2.7 - Timer component
Type: feature
What: Implement React component that displays countdown or elapsed time with visual progress indicator.
Why: Show time-based feedback — task duration, deadline countdown, elapsed work time.
Files: + squid-os-visual/src/components/Timer.tsx
Snippet: // Timer.tsx\ninterface TimerProps {\n  seconds: number;\n  mode: 'countdown' | 'elapsed';\n  label?: string;\n}\n\nfunction Timer({ seconds, mode, label }: TimerProps) {\n  // Format seconds as MM:SS or HH:MM:SS\n  // Show circular or linear progress\n  return (\n    <div class='timer'>\n      <div class='display'>{formatted}</div>\n      {label && <div class='label'>{label}</div>}\n    </div>\n  );\n}
Acceptance: Displays formatted time
Acceptance: Countdown mode decrements
Acceptance: Elapsed mode increments
Acceptance: Shows label if provided
Verification: POST test JSON with timer config

### TASK: 2.8 - Custom SVG component
Type: feature
What: Implement React component that accepts raw SVG or small HTML snippet, sanitizes it, and injects into the pane with animation support.
Why: Escape hatch for layouts no primitive covers — agent writes custom visuals.
Files: + squid-os-visual/src/components/Custom.tsx
Snippet: // Custom.tsx\ninterface CustomProps {\n  svg?: string;\n  html?: string;\n}\n\nfunction Custom({ svg, html }: CustomProps) {\n  // Sanitize input (strip scripts, iframes, external URLs)\n  // Inject via dangerouslySetInnerHTML\n  return (\n    <div class='custom' dangerouslySetInnerHTML={{ __html: sanitized }} />\n  );\n}
Acceptance: Renders raw SVG correctly
Acceptance: Renders small HTML snippets
Acceptance: Sanitizes malicious content
Acceptance: Animations play automatically
Verification: POST test JSON with SVG string

### TASK: 2.9 - Notification component
Type: feature
What: Implement React component that displays a toast-style message with auto-dismiss after N seconds.
Why: Quick feedback that appears and disappears — step done, error appeared, file ready.
Files: + squid-os-visual/src/components/Notification.tsx
Snippet: // Notification.tsx\ninterface NotificationProps {\n  message: string;\n  ttl?: number; // seconds, default 5\n  type?: 'info' | 'success' | 'error';\n}\n\nfunction Notification({ message, ttl = 5, type = 'info' }: NotificationProps) {\n  // Auto-dismiss after ttl seconds\n  // Fade in/out animation\n  return (\n    <div class='notification' data-type={type}>\n      {message}\n    </div>\n  );\n}
Acceptance: Displays message with correct type styling
Acceptance: Auto-dismisses after ttl seconds
Acceptance: Fade in/out animation plays
Verification: POST test JSON with notification config

### TASK: 2.10 - Stats cards component
Type: feature
What: Implement React component that renders big number tiles with label and optional trend indicator.
Why: Quick glance metrics — tokens used, files changed, time elapsed — at a glance.
Files: + squid-os-visual/src/components/StatsCards.tsx
Snippet: // StatsCards.tsx\ninterface Stat {\n  label: string;\n  value: string | number;\n  trend?: 'up' | 'down' | 'flat';\n}\n\ninterface StatsCardsProps {\n  stats: Stat[];\n}\n\nfunction StatsCards({ stats }: StatsCardsProps) {\n  return (\n    <div class='stats-cards'>\n      {stats.map((stat, i) => (\n        <div key={i} class='stat-card'>\n          <div class='value'>{stat.value}</div>\n          <div class='label'>{stat.label}</div>\n          {stat.trend && <div class='trend' data-trend={stat.trend} />}\n        </div>\n      ))}\n    </div>\n  );\n}
Acceptance: Renders multiple stat cards in grid
Acceptance: Shows value and label for each
Acceptance: Trend indicator appears when provided
Verification: POST test JSON with stats array

### TASK: 2.11 - Timeline component
Type: feature
What: Implement React component that renders vertical event list with timestamps and state indicators.
Why: Show what happened in order — distinct from progress which shows plan steps.
Files: + squid-os-visual/src/components/Timeline.tsx
Snippet: // Timeline.tsx\ninterface Event {\n  time: string;\n  label: string;\n  state?: 'done' | 'active' | 'pending' | 'error';\n}\n\ninterface TimelineProps {\n  events: Event[];\n}\n\nfunction Timeline({ events }: TimelineProps) {\n  return (\n    <div class='timeline'>\n      {events.map((event, i) => (\n        <div key={i} class='event' data-state={event.state}>\n          <div class='time'>{event.time}</div>\n          <div class='label'>{event.label}</div>\n        </div>\n      ))}\n    </div>\n  );\n}
Acceptance: Renders vertical list of events
Acceptance: Shows timestamps
Acceptance: State indicators apply correct styling
Verification: POST test JSON with events array

### TASK: 2.12 - Gauge component
Type: feature
What: Implement React component that renders circular meter with animated fill and label.
Why: Round version of progress — CPU, memory, tokens, any percentage metric.
Files: + squid-os-visual/src/components/Gauge.tsx
Snippet: // Gauge.tsx\ninterface GaugeProps {\n  value: number; // 0-100\n  max?: number;\n  label?: string;\n}\n\nfunction Gauge({ value, max = 100, label }: GaugeProps) {\n  const percent = (value / max) * 100;\n  return (\n    <div class='gauge'>\n      <svg viewBox='0 0 100 100'>\n        <circle cx='50' cy='50' r='40' class='background' />\n        <circle cx='50' cy='50' r='40' class='fill' \n          style={{ strokeDashoffset: 251 - (251 * percent / 100) }} />\n      </svg>\n      <div class='value'>{value}</div>\n      {label && <div class='label'>{label}</div>}\n    </div>\n  );\n}
Acceptance: Renders circular gauge
Acceptance: Fill animates to correct percentage
Acceptance: Shows value in center
Acceptance: Shows label if provided
Verification: POST test JSON with gauge config

## MILESTONE: 3 - Agent CLI + Skill
Pattern: CLI tool with SKILL.md contract
Objective: Build visual-show CLI that POSTs JSON specs to the Vite server. Build os-visual skill using skill-builder for compliance.
Success: Agent can call visual-show with valid JSON, pane updates live, skill-builder creates compliant skill.
Diagram: graph TD\n    A[Agent Turn End] --> B[SKILL.md Trigger]\n    B --> C[visual-show CLI]\n    C --> D[POST to Server]\n    D --> E[Vite Server]\n    E --> F[Pane Redraw]

### TASK: 3.1 - visual-show CLI
Type: feature
What: Build CLI tool that POSTs JSON specs to the Vite server's WebSocket endpoint.
Why: Agent's interface to the pane — one command to show any visual.
Files: + squid-os-visual/cli/visual-show
Snippet: #!/usr/bin/env python3\nimport sys\nimport json\nimport requests\n\nif len(sys.argv) < 2:\n    print('Usage: visual-show \'<json>\'')\n    sys.exit(1)\n\nspec = json.loads(sys.argv[1])\nrequests.post('http://localhost:9377/spec', json=spec)\nprint('✓ Sent to pane')
Acceptance: Accepts JSON argument
Acceptance: POSTs to server on port 9377
Acceptance: Handles invalid JSON gracefully
Acceptance: Prints confirmation on success
Verification: visual-show '{"type":"test"}'

### TASK: 3.2 - Build os-visual skill with skill-builder
Type: doc
What: Use skill-builder skill to create the os-visual skill: interview for details, build SKILL.md + references incrementally via deterministic CLI, validate scripts, ensure structural compliance.
Why: skill-builder enforces compliance and gives us a clean, tested skill — better than hand-writing.
Files: ~ ~/.config/squid-os/skills/os-visual/
Acceptance: Skill-builder interview completes
Acceptance: SKILL.md generated and validated
Acceptance: Reference docs generated for all 12 primitives
Acceptance: Skill passes skill-builder compliance checks
Verification: ls ~/.config/squid-os/skills/os-visual/SKILL.md
