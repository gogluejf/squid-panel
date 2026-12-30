# squid-panel

**Squid Panel gives your harness eyes and a voice — and gives you a way back
in.** It's a phone-first web UI that sits between a coding harness and the
human working remotely: the harness pushes what it's doing, and you answer by
tap, typed text, voice, or drawing on an image — all from a browser tab.

![Squid Panel — main screen](docs/screenshots/main-screen.png)
<!-- TODO: main UI screenshot — drop it in docs/screenshots/main-screen.png -->

## How it works

Two directions, one proxy. The browser only ever talks to the Vite proxy on
`:5173`; the backends are loopback-only and never see a browser request.

### Display (harness → you)

The harness pushes a JSON spec → spec server `:9377` → WebSocket → the Panel
renders it live.

![Squid-OS → Squid Panel Display](docs/visual-architecture.svg)

### Input (you → harness)

Mic, typed text, uploads, and question answers go through the proxy to the
voice gateway `:8820` → Squid-OS input.

![Squid Panel → Squid-OS](docs/panel-to-squid-os.svg)

## What you can do from the panel

- **Watch the work** — progress steps, statuses, charts, gauges, timelines,
  stats, code, SVG, HTML, images, video and galleries, all live.
- **Talk to it** — hold the mic button and speak; your words land in the
  harness as if typed. The harness can also talk back (TTS playback).
- **Type to it** — a text composer sends messages (with files and regions
  attached) to the harness.
- **Answer questions** — when the harness needs a decision, tap a choice; it
  arrives as an answer in the chat.
- **Show it something** — attach a file or draw a region on an image and say
  what to do with it. The harness sees the file and the exact spot you meant.

## Let your harness speak to you via the Panel

Your harness can talk back, not just show you things. At the end of each
turn it can speak to you through the
[os-voice](https://github.com/gogluejf/squid-os/tree/master/defaultconfig/skills/os-voice)
skill — the Panel plays the audio so you get audible feedback from your
harness as it works, hands-free, without picking up the phone to read a
screen.

## Interact with the Panel

Interacting with the Panel is how you *show* the harness something, not just
tell it:

- **Upload a file** — pick any file (up to 10 MB) from the attach strip; it
  travels with your next message or voice capture, so the harness can read,
  edit, or act on it directly.
- **Draw a region** — open a displayed image full-screen, swipe a pink
  highlight over the part that matters, and send. The harness receives the
  image's path plus your strokes, and knows exactly which part you mean —
  no "the thing on the left" guessing.
- **Answer questions from the harness** — when the harness asks you something
  on the Panel, tap an answer. It lands back in the harness as an answer
  (`when: turn`), so the harness picks up exactly where it left off.

![Messaging flows](docs/messaging-squid-os.svg)

## Endpoints

The Panel itself is served on `:5173` (Vite). Everything else is reached
through its proxy:

### Spec server `:9377` (display + answers)

| Method | Path | What it does |
|---|---|---|
| `POST` | `/spec` | Push a JSON spec; broadcast to all connected panels |
| `POST` | `/answer` | Answer a question `{id, answer}` — forwarded to the gateway as `/message` (`when: turn`) |
| `POST` | `/flush` | Clear history; broadcast a flush |
| `GET` | `/file?path=…` | Serve a media file (range support; `?download=1` for attachment) |
| `WS` | `/` | Spec feed: replay on connect, live frames, `flush`, `question_answered` |

### Voice gateway `:8820` (input + speech out)

Reached from the Panel as `/gw/*`:

| Method | Path | What it does |
|---|---|---|
| `POST` | `/gw/message` | Typed text → Squid-OS (`{text, attachments, region, instance?, when: step\|turn}`) |
| `POST` | `/gw/uploads` | Store an attachment (`X-Upload-Id`, `X-Filename`, max 10 MB) |
| `WS` | `/gw/ws` | `stream_start` / `stream_stop` (binary PCM in, TTS PCM out) + `status` / `speak` |

## Requirements

- **Display only (harness → Panel):** any harness with the
  [os-panel](https://github.com/gogluejf/squid-os/tree/master/defaultconfig/skills/os-panel) skill can push specs via
  the `squid-panel-show` CLI — no Squid-OS needed. The Panel just renders.
- **Input (Panel → harness):** needs the [squid-os](https://github.com/gogluejf/squid-os)
  harness **and** [squid-stack](https://github.com/gogluejf/squid-stack) (the
  voice gateway on `:8820`), because answers, voice, messages and uploads
  are delivered through the gateway into Squid-OS's input queue. Without
  Squid-OS there is no harness to receive them; without the gateway there
  is no path for voice, messages, uploads, or forwarded answers. Without
  either, the Panel is receive-only.

## Install

```sh
bash install.sh   # user-space only, no sudo — Node 24 if missing, npm ci,
                  # deploys squid-panel.service, enables + starts it
```

Then open <http://localhost:5173>. Remote access goes through an SSH tunnel
(`ssh -L 5173:localhost:5173 …`) — the service binds loopback only.

## Panel components

Panel components are drawn on the Panel itself — one component per spec
`type`, rendered from the spec server's registry. The Panel is the app that
lets a harness refresh information in real time as it works. Each component
gets its own detail view soon — for now, the short version:

| Component | What it shows |
|---|---|
| `progress` | Multi-step work in flight — done / active / pending |
| `status` | A verdict — ✅ ⚠️ ❌ rows |
| `notification` | One-line takeaway, stays visible |
| `question` | Tap-to-answer decision — lands in the chat |
| `chart` | Trend or comparison (sparkline / bar) |
| `gauge` | One number vs its max |
| `stats` | Key figures with trends |
| `timeline` | Ordered events |
| `flow` | A diagram of nodes and edges |
| `media` | Image, audio, video, or text file |
| `code` | Syntax-highlighted code |
| `svg` | Custom sanitized SVG |
| `html` | Sandboxed HTML |
| `gallery` | A grid of media, fullscreen zoom |

<!-- TODO: link each row to its detail page once written, e.g. docs/components/progress.md -->

## License

[MITNC-1.1](LICENSE) — MIT + No Capture, see
[the-shop/mitnc](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE).

## Trademarks

See [TRADEMARKS.md](TRADEMARKS.md) — the "Squid" / "Squid Panel" name and
logo are trademarks of Jean-Francois Rene. MITNC-1.1 does not grant
permission to use the name or logo for forks, commercial products, or
redistributed products without prior written permission.
