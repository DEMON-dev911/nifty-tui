# nifty-tui ⚡

A high-speed, clean, Excel-grid-styled Rust Terminal User Interface (TUI) application for monitoring the live **NIFTY 50 Option Chain** on macOS (Apple Silicon & Intel).

![Rust](https://img.shields.io/badge/Rust-2021_Edition-orange?logo=rust)
![Platform](https://img.shields.io/badge/Platform-macOS_Apple_Silicon_%7C_Intel-black?logo=apple)
![TUI](https://img.shields.io/badge/TUI-Ratatui_+_Crossterm-blue)

---

## Highlights

- **Installable System CLI Command**: Run `nifty-tui` directly from any directory in your terminal.
- **Microsecond Terminal Rendering**: Built on `ratatui` + `crossterm` for instant redraws and zero latency.
- **Excel Spreadsheet Grid**:
  - Horizontal divider lines dynamically computed to match column widths at any window size.
  - Centered group banner:
    ```
    ◄─────────────── CALLS ───────────────► │ STRIKE │ ◄─────────────── PUTS ────────────────►
    ```
  - Distinct cyan bold strike column with subtle dark teal ATM row highlighting.
- **Two Display Modes**:
  - **Compact Mode** (Default, 7 columns): Scannable, essential data:
    `CALL OI` | `CHG OI` | `VOLUME` | `STRIKE` | `VOLUME` | `CHG OI` | `PUT OI`
  - **Expanded Mode** (`Tab` or `e`, 17 columns): Complete professional view:
    Calls (`OI` | `CHG OI` | `VOL` | `IV` | `LTP` | `CHNG` | `BID` | `ASK`) | `STRIKE` | Puts (`BID` | `ASK` | `CHNG` | `LTP` | `IV` | `VOL` | `CHG OI` | `OI`)
- **Pinned Live Totals & F&O Metrics**:
  - Pinned directly below the option chain table; never scrolls away.
  - Dynamically computes Total CE OI, CE Chg OI, CE Volume, PE OI, PE Chg OI, PE Volume.
  - Computes real-time **PCR** (Put/Call Ratio) with color thresholds (Green > 1.2 bullish, Red < 0.8 bearish).
  - Live **Net OI** (`PE OI - CE OI`) and **Max Pain** strike level.
- **Live Cell Flashing Animations**:
  - Value increases flash **bright green** (`FlashDir::Up`).
  - Value decreases flash **bright red** (`FlashDir::Down`).
  - Smooth ~800ms decay back to directional styling.
- **ATM Auto-Centering & Highlight**:
  - Detects ATM strike based on live spot price (`underlyingValue`).
  - Highlights ATM row in subtle dark cyan/slate (`Color::Rgb(18, 46, 58)`).
  - Press `c` anytime to instantly re-center table on ATM.
- **Indian Number Grouping**:
  - Format large values in Indian comma grouping (`1,00,80,589`, `2,89,600`, `-1,24,735`).
- **Flexible Data Sources & Bypass for Bot Challenges**:
  - **Live NSE Polling**: Default 3s polling with cookie jar and retry handling.
  - **Browser Cookie (`--cookie` or `NSE_COOKIE`)**: Pass your real browser cookie string when NSE serves Akamai/Cloudflare bot challenges.
  - **Local File Source (`--file <path>`)**: Read real NSE option chain JSON downloaded from DevTools or saved locally (reloaded dynamically every tick so edits trigger live updates).
  - **Simulated Mock Mode (`--mock`)**: Ticks with realistic random market walks for testing offline or on weekends.

---

## Installation & Running

### 1. Install globally as `nifty-tui` command
```bash
cargo install --path .
```

Ensure `~/.cargo/bin` is in your shell PATH (in `~/.zshrc`):
```bash
echo 'export PATH="$HOME/.cargo/bin:$PATH"' >> ~/.zshrc
source ~/.zshrc
```

### 2. Usage Examples

```bash
# 1. Live NSE mode (default 3s polling)
nifty-tui

# 2. Pass browser cookie to bypass Akamai/bot challenge:
nifty-tui --cookie "bm_sz=...; _abck=...; nseappid=..."

# Or via environment variable:
export NSE_COOKIE="bm_sz=...; _abck=..."
nifty-tui

# 3. Read real NSE JSON from a saved file (refreshes live on file save/update):
nifty-tui --file path/to/option-chain.json

# 4. Custom polling interval (e.g., 5 seconds)
nifty-tui --interval 5

# 5. Simulated mock mode (offline, testing, or outside market hours)
nifty-tui --mock

# 6. View CLI options
nifty-tui --help
```

---

## Keybindings Reference

| Key | Action |
|-----|--------|
| `Tab` or `e` | Toggle Compact view (7 cols) ⇄ Expanded view (17 cols) |
| `↑` / `k` | Move selection up 1 strike row |
| `↓` / `j` | Move selection down 1 strike row |
| `PgUp` / `u` | Fast scroll up 10 strikes |
| `PgDn` / `d` | Fast scroll down 10 strikes |
| `Home` / `g` | Jump to first strike |
| `End` / `G` | Jump to last strike |
| `c` | Re-center table on At-The-Money (ATM) strike |
| `r` | Force immediate refresh fetch |
| `q` / `Esc` / `Ctrl+C` | Clean exit, restoring terminal screen |
