# zendaBot — Multi-Tenant Autonomous WhatsApp AI Scheduling Agent

**zendaBot** is a production-oriented, multi-tenant autonomous AI agent that automates end-to-end appointment discovery, booking, and cancellation directly over WhatsApp, combining **LLM Function/Tool Calling** with deterministic guardrails and real-time **Google Calendar API v3** synchronization.

Built with **Clean Architecture** in **TypeScript / Node.js**, **PostgreSQL**, and **React**, zendaBot lets each clinic or service business (tenant) run its own isolated WhatsApp session and calendar workflow without manual intervention.

---

## Architecture & Agent Flow

```mermaid
flowchart LR
    WA["WhatsApp Client"] -->|"Incoming Message"| BL["Baileys Multi-Tenant Adapter"]
    BL -->|"Route by tenantId"| UC["ProcessWhatsAppMessageUseCase"]
    UC -->|"Context + Tools"| LLM["LLM Service (Groq Llama 3.3 / Google Gemini)"]
    LLM -->|"Native Tool Calling"| TOOLS["Scheduling Use Cases<br/>(consultar_horarios_disponiveis,<br/>agendar_consulta, cancelar_consulta)"]
    LLM -.->|"503 Retry w/ Backoff<br/>or Outage Fallback"| FB["Deterministic fallbackIntentHandler"]
    FB --> TOOLS
    TOOLS -->|"Real-Time Slots & Events"| GC["Google Calendar API v3"]
    TOOLS -->|"Tenant State & Bookings"| PG["PostgreSQL"]
```

For full layer diagrams, domain ports, and sequence diagrams, see [`ARCHITECTURE.md`](./ARCHITECTURE.md).

---

## Key Applied AI & Engineering Highlights

- **Native LLM Tool / Function Calling:** Integrates **Groq LLM (Llama 3.3)** and **Google Gemini (`@google/genai`)** with structured tool declarations (`consultar_horarios_disponiveis`, `agendar_consulta`, `cancelar_consulta`) to read availability and mutate calendar events safely.
- **Production Resilience & Guardrails:**
  - Exponential backoff retry handling for transient LLM `503` errors.
  - Deterministic **`fallbackIntentHandler`** that detects date/time and intent patterns (`agendar`, `cancelar`, `horários`) to keep scheduling operational during LLM rate-limits or outages.
  - Mandatory customer **full name and CPF validation** before confirming bookings, plus duplicate-submission prevention and tenant-timezone-aware conflict checks.
- **True Multi-Tenant Isolation:**
  - Segregated WhatsApp socket sessions per tenant (`auth/tenant_<tenantId>/`) via `@whiskeysockets/baileys`.
  - Per-tenant Google Calendar v3 credentials (OAuth2 or Service Account), timezone, business hours, and configurable appointment slot durations.
- **Clean Architecture & Automated Tests:**
  - Strict separation across `domain/`, `application/`, `infrastructure/`, and `presentation/` with an explicit DI container (`src/container.ts`).
  - Full Jest unit & integration test suite covering auth, Google Calendar slot conflict math, scheduling use cases, Groq AI tool calling + deterministic fallback, multi-tenant WhatsApp message routing, and Express HTTP endpoints.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Backend & Language** | TypeScript, Node.js, Express |
| **LLM & Tool Calling** | Groq SDK (Llama 3.3), Google GenAI (`@google/genai`) |
| **Messaging & Calendar** | `@whiskeysockets/baileys` (WhatsApp), Google Calendar API v3 (`googleapis`) |
| **Database & Auth** | PostgreSQL (`pg`), JWT, Bcrypt |
| **Frontend** | React |
| **Testing & Infra** | Jest (`ts-jest`), Docker, Docker Compose |

---

## Quickstart with Docker Compose

### 1. Clone the repository

```bash
git clone https://github.com/MateusMonteiroDV/zendaBot.git
cd zendaBot
```

### 2. Configure environment variables

Create a `.env` file in the project root (see `backend/env.example` for the full list of AI, Google Calendar, and JWT variables):

```env
USER_DATABASE_DEV=postgres
HOST_DATABASE_DEV=db
DB_DATABASE_DEV=zendabot_db
PS_DATABASE_DEV=postgres123
PORT_DATABASE_DEV=5432
```

> **Note:** Never commit `.env` files to version control.

### 3. Run the stack

```bash
docker compose up --build
```

- **Frontend:** [http://localhost:3000](http://localhost:3000)
- **Backend API:** [http://localhost:5000](http://localhost:5000)
- **PostgreSQL:** `localhost:${HOST_PORT_DATABASE_DEV:-5433}` (mapped to container port `5432`)

### 4. Stop services

```bash
docker compose down
```

### 5. Run the test suite (inside `backend/`)

```bash
cd backend
npm test
```
