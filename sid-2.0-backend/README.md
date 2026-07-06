# Sid 2.0 Backend Server

Standalone backend server for Sid 2.0 Voice AI Browser Orchestrator.

## Overview

This is the standalone backend service that powers Sid 2.0's AI capabilities. It handles:
- WebSocket connections from Lockin Browser instances
- Voice processing (STT, TTS)
- Tool execution orchestration
- State shadow synchronization
- Research operations (multi-source search)

## Architecture

- **Framework**: Fastify (high-performance Node.js web framework)
- **Communication**: WebSocket (WSS) for real-time bidirectional communication
- **Authentication**: JWT-based authentication
- **AI**: OpenAI API integration (GPT, Whisper, TTS)

## Getting Started

### Prerequisites

- Node.js 18+ 
- OpenAI API key

### Installation

```bash
npm install
```

### Configuration

Copy `.env.example` to `.env` and configure:

```bash
cp .env.example .env
```

Required environment variables:
- `JWT_SECRET` - Secret for JWT token signing (use a strong random string in production)
- `OPENAI_API_KEY` - Your OpenAI API key

### Development

```bash
npm run dev
```

### Production Build

```bash
npm run build
npm start
```

## Deployment

This backend is designed to be deployable on:
- AWS Lambda (with serverless framework)
- Google Cloud Run
- VPS (Docker)
- Railway
- Vercel (with serverless functions)

See deployment documentation for platform-specific instructions.

## API Documentation

See `docs/API.md` for detailed API documentation.

## License

MIT


