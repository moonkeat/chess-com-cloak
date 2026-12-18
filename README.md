# Chess.com Hide Name & Rank

A lightweight Manifest V3 Chrome extension that hides player names, ratings, titles, and tilt triggers on Chess.com so beginners and improvers can build a calm daily habit playing real human games.

## Features

- **Daily Practice Routine**: Tracks three daily goals in `chrome.storage.local` with adjustable targets in the popup:
  1. **Warm-Up Puzzles** (default `5/day`)
  2. **Human Games** (default `3/day`, excluding bots/puzzles)
  3. **Games Reviewed** (default `1/day`, counted once per game opened in Game Review)
- **Hide Player Names**: Hides usernames across boards, `/home`, game-over modals, chat links/system messages, profile popovers, and tab titles (`Player A vs Player B`).
- **Hide Ranks & Titles**: Hides game & puzzle ratings, `data-user-block-part="rating"` elements, and chess titles (`GM`, `IM`, `FM`, etc.).
- **Anti-Tilt Post-Game**: Hides post-game rating deltas (`+8` / `-8`), new ratings, and streak badges, and softens red loss banner colors in the Game Over modal.
- **Zen `/home`, `/stats` & `/puzzles`**: Hides rating graphs, W/D/L bars, puzzle rating deltas, and stat rating cards.
- **Hide Chat & Reactions**: Optional toggle to hide in-game chat and emoji reactions.
- **Hide Avatars & Flags** *(optional)*: Removes profile avatars, country flags, and flair badges.
- **Opponent Only Mode** *(optional)*: Hides only the top player on the board (`#board-layout-player-top` / `.player-top`) so your own info stays visible.

## Installation (Load Unpacked in Chrome)

1. Open `chrome://extensions/` in Google Chrome (or any Chromium-based browser).
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select:
   `C:\Users\Martin\.gemini\antigravity\scratch\chess-com-hide-player-info`
4. Pin **Chess.com Cloak** to your toolbar and click its icon to configure options or adjust your daily routine targets.
