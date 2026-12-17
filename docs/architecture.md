# Architecture Overview (`v0.1.0`)

Liubendou Companion (`v0.1.0`) is a single-window **Tauri 2 (Rust)** + **React 19 (TypeScript, Vite 6, Tailwind CSS v4)** core (`7,817` lines total).

## Frontend (`src/`)
- `main.tsx` / `App.tsx`: Frameless draggable `420×680` companion shell, mini-pet mode, 7-hormone bar panel, accessory wardrobe, chat view, and optional OpenAI-compatible endpoint settings.
- `components/ChatBubble.tsx`: Dual-track reply bubble supporting hold-to-peek `<os>` inner monologue.
- `pet/`: Pluggable `PetRenderer` interface (`types.ts`), `MaltesePetRenderer.ts` (60 fps spring physics, gaze tracking, pat/poke hit zones, throwable tennis ball), `accessories.ts` (6 dynamic accessories), `soundFx.ts`, `DefaultKuroiPet.ts`, and `CustomPetAdapter.ts`.

## Rust Backend (`src-tauri/src/`)
- `main.rs` / `lib.rs`: Tauri setup, system tray (Show / 24 h Calm / Quit), 60 s hormone tick loop, and 9 IPC commands (`bootstrap_state`, `get_engine_status`, `get_llm_config`, `set_llm_config`, `send_message`, `touch_pet`, `hide_main`, `enter_calm`, `quit_app`).
- `sidecar.rs`: Manages `llama-server.exe` on `127.0.0.1` with automatic Vulkan GPU detection and CPU fallback.
- `llm.rs` / `persona.rs`: Prompt assembly, anti-repetition sampling, and `[mood]` + `<os>...</os>` parsing.
- `emotion.rs`: 7-hormone slow-variable state machine (dopamine, oxytocin, serotonin, cortisol, adrenaline, endorphin, melatonin).
- `memory.rs`: Bundled SQLite (`rusqlite`) persistence with automatic backup to the user's `Documents/LiubendouArchive`.
- `window_watch.rs`: Read-only Windows hardware RAM helpers for selecting low-RAM inference defaults.
