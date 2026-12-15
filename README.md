<img src="frontend/public/brand/zendaBot.svg" width="72" height="72" alt="" />

# zendaBot

zendaBot lets customers check availability, book appointments and cancel visits through WhatsApp. A TypeScript service connects the conversation to Google Calendar. Each business has its own WhatsApp session, calendar settings and opening hours.

For example, a customer can ask “Quais horários estão livres amanhã?” The model selects the availability tool, the scheduling service checks the calendar, and the assistant replies with the available times.

## Architecture & Agent Flow

```mermaid
flowchart LR
    WA["WhatsApp Client"] -->|"Incoming Message"| BL["Baileys Multi-Tenant Adapter"]
    BL -->|"Route by tenantId"| UC["ProcessWhatsAppMessageUseCase"]
    UC -->|"Context + Tools"| LLM["LLM provider"]
    LLM -->|"Native Tool Calling"| TOOLS["Scheduling Use Cases<br/>(consultar_horarios_disponiveis,<br/>agendar_consulta, cancelar_consulta)"]
    LLM -.->|"Provider failure"| FB["Deterministic fallbackIntentHandler"]
    FB --> TOOLS
    TOOLS -->|"Real-Time Slots & Events"| GC["Google Calendar API v3"]
    TOOLS -->|"Tenant State & Bookings"| PG["PostgreSQL"]
```

For full layer diagrams, domain ports, and sequence diagrams, see [`ARCHITECTURE.md`](./ARCHITECTURE.md).

---

## How scheduling works

- **Tool calling.** The assistant can check slots, book a visit, list appointments and cancel a booking. Select Gemini, Groq, OpenAI or Claude with `AI_PROVIDER`.
- **Retries.** The Gemini SDK retries HTTP 503 responses twice, waiting 0.5 seconds and then 1 second. Retries apply to model requests, not calendar actions.
- **Fallback.** When the provider fails, a rule-based handler recognizes common Portuguese requests. To book through this path, include the date, time, name and CPF in the message. The handler checks the CPF format, not its check digits.
- **Tenant settings.** Each tenant has a calendar ID, time zone, opening hours and appointment duration. WhatsApp session data stays under `backend/auth/` when running with Compose.

Use synthetic data for demos. Booking notes can contain personal identifiers. The repositories can fall back to in-memory storage when PostgreSQL is unavailable, so verify persistence before relying on the data.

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

Copy the root template on a fresh checkout.

```bash
cp .env.example .env
openssl rand -hex 32
```

Set `JWT_SECRET_KEY` in `.env` to the generated value. Production startup requires a key. Without one, development sessions expire on restart. Set the database credentials, the selected model provider's API key and the Google Calendar credentials for your test calendar. Keep the file private.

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
npm ci
npm test
```


If npm blocks Git dependencies, review the pinned `libsignal` dependency in `backend/package-lock.json` before running `npm ci --allow-git=all`. Use a disposable database for integration tests. The suite creates test users and appointments.
