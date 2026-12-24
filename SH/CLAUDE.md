# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Large Codebase Analysis

When analyzing large portions of this codebase or dealing with inputs that require extensive token usage, use Gemini CLI in headless mode to retrieve context efficiently:

```bash
gemini -p "your prompt here" < file_or_input
# or for multiple files:
cat server/src/game/GameEngine.ts shared/src/types.ts | gemini -p "analyze this"
```

## Project Overview

A full-stack digital implementation of the Secret Hitler board game. React + TypeScript frontend communicates with a Node.js/Express backend via Socket.IO WebSockets.

## Commands

```bash
# Install dependencies (run from root)
npm install

# Start both server (port 3001) and client (http://localhost:5175/sh/) in parallel.
# To run with the game menu and Cards Against Humanity, use `npm run dev` from the repo root (../README.md).
npm run dev

# Start only the backend
npm run dev:server

# Start only the frontend
npm run dev:client

# Production build (client only)
npm run build
```

`npm test -w sh-server` runs the rules, room and socket tests (`server/test`). No lint script is configured.

## Architecture

### Monorepo Structure

npm workspaces with three packages:
- `shared/` — TypeScript interfaces, Socket.IO event types, game constants (shared between client and server)
- `server/` — Express + Socket.IO backend
- `client/` — React + Vite frontend

### Server (`server/src/`)

- `index.ts` — Express + Socket.IO server setup on port 3001, Socket.IO on path `/sh/socket.io`, CORS from `CORS_ORIGIN` (default `*`). In production the root gateway (`../server`) mounts `socket/handler.ts` instead
- `socket/handler.ts` — Rooms, sessions (create/join/resume/leave), host actions; sends each player their own `SessionView` after every change
- `socket/gameHandler.ts` — All game-phase actions (voting, legislation, executive actions)
- `game/GameEngine.ts` — Core game state machine; enforces all Secret Hitler rules, including who may act and when
- `game/GameRoom.ts` — Seats (stable id + secret token), lobby settings, room timeout, host handover, `viewFor(seat)`
- `game/RoleAssigner.ts` — Shuffles and assigns roles to players

### Client (`client/src/`)

- `socket.ts` / `session.ts` — Socket.IO client singleton; the saved seat token
- `context/GameContext.tsx` — Connection and session handling, the latest `SessionView`, the queue of announcements, and one function per player action
- `App.tsx` — Screen router: `Menu → Lobby → Dossier → Table`
- `components/table/` — The printed boards with their policies, players, the dock, full-screen announcements, game over

**UI principles.** Colours and typefaces come from the printed game (tokens in `styles/variables.css`). Every move is made in the `Dock` at the bottom, which turns from ink to paper when it is your turn; players are chosen by tapping them on the table and confirmed in the dock. The boards are the original art; their small print is unreadable on a phone, so `Boards` repeats what matters in real text. Phones lie on the table, so nothing secret is shown until the player asks: policies stay face down and the role is behind `PrivacyGate`.

### Shared (`shared/src/`)

- `types.ts` — All domain types: `Role`, `Team`, `GamePhase`, player and game state interfaces
- `events.ts` — Typed `ClientToServerEvents` and `ServerToClientEvents` interfaces for Socket.IO
- `constants.ts` — Game balance: role distribution per player count, policy deck composition, executive action tables

### State Flow

1. Server is the single source of truth. After every action it sends each player `state`, a complete `SessionView` with only what that player may know. A phone that reconnects needs nothing else.
2. One-off events (`game:election-result`, `game:policy-enacted`, ...) only feed the announcements; missing one is harmless.
3. All player actions are validated by the engine before any state change.
4. A seat survives disconnections. It is only given up when the player leaves, is removed by the host, or exceeds the room timeout.

### Game Phases

`chancellor-nomination → election → legislative-president → legislative-chancellor → executive-action → (repeat)`

Chaos (election tracker at 3) auto-enacts a policy. The tracker is reset by an enacted policy, not by a passed election, so an accepted veto adds to earlier failures. Veto unlocks after 5 fascist policies and can be proposed once per agenda.

### Network Protocol

All events are typed in `shared/src/events.ts`. Create, join and resume use acknowledgements and return the session token.
