# Challenge Backend

A Fastify-based backend for managing users and events with caching, rate limiting, and resilient external API calls using a circuit breaker.

## 1. Project Configuration

### Package Configuration

```json
// package.json
{
  "type": "module",  // enables ESM syntax (import/export)
  "scripts": {
    "start": "node services",
    "test": "echo \"Error: no test specified\" && exit 1"
  }
}
```

### Dependencies

- **fastify** - Web framework
- **msw** - Mocking external APIs
- **dotenv** - (Optional) Environment variables management

### Project Structure

```
challenge-backend/
├─ services/          # Fastify server entry point
│  └─ index.js        # Server with caching, rate limiting, circuit breaker
├─ mock-server/       # MSW mock API server
│  ├─ index.js
│  └─ mocks/
│     └─ user.json
├─ utils/
│  └─ logger.js       # Custom logger
├─ package.json
└─ README.md
```

## 2. Logging

Our custom logger (`logger.js`) provides comprehensive logging capabilities with multiple levels:
- `info`
- `debug`
- `warn`
- `error`

### Logging Coverage
- Cache hits and invalidation events
- Rate limiting triggers
- Circuit breaker state transitions
- External API error tracking

## 3. Caching

Implements a simple in-memory cache with a 10-second TTL for `/getEventsByUserId/:id` endpoint.

### Cache Functions
- `getCachedEvents(userId)` - Retrieve cached events
- `setCachedEvents(userId, data)` - Store events in cache
- `invalidateUserCache(userId)` - Clear cache (called after adding new events)

Benefits: Improved performance and reduced external API load.

## 4. Rate Limiting

Implements Token Bucket algorithm with the following configuration:
```javascript
const BUCKET_CAPACITY = 10;      // Maximum tokens
const REFILL_RATE = 1;          // Tokens per second
```

### Behavior
- Each `/addEvent` request consumes 1 token
- When tokens are exhausted: Returns HTTP 429 (Too Many Requests)
- Protection against request floods

## 5. Circuit Breaker

### States
```javascript
const STATES = {
    CLOSED: 'CLOSED',
    OPEN: 'OPEN',
    HALF_OPEN: 'HALF_OPEN'
};
```

### State Logic
- **CLOSED**: Normal operation
- **OPEN**: External service failing
  - Blocks requests for `OPEN_TIMEOUT = 30s`
- **HALF_OPEN**: Testing service recovery
  - `HALF_OPEN_MAX_TRIALS = 2` successful calls to close
  - Any failure reopens the circuit

Implementation: Applied via `callExternalAPI(url, options)`

Purpose: Provides resilience against unstable downstream services

## 6. API Endpoints

| Method | URL | Description |
|--------|-----|-------------|
| GET | `/getUsers` | Returns all users |
| GET | `/getEvents` | Returns all events |
| GET | `/getEventsByUserId/:id` | Returns events for a specific user (cached) |
| POST | `/addEvent` | Adds a new event (rate limited + cache invalidation + circuit breaker) |

### POST Payload Example
```json
{
  "name": "Sample Event",
  "userId": "V59OF92YF627HFY0"
}
```

## 7. Mock Server (MSW)

### API Simulation
- `/getUsers`, `/getEvents`
  - Random 5% chance of failure
- `/getUserById/:id`, `/getEventById/:id`
  - Standard responses
- `/addEvent`
  - Allows 5 requests, then returns 503 (high load)
  - Request count resets after 15 requests (simulates recovery)

### Circuit Breaker Testing
- Failures trigger OPEN state
- After timeout, HALF_OPEN trials can succeed

## 8. Running the Project

```bash
# Install dependencies
npm install

# Start the server
npm start
```


The server runs at `http://localhost:3000`  
Mock server starts automatically via `listenMock()`

## 9. Example Usage

### Fetch Users
```bash
curl http://localhost:3000/getUsers
```

### Fetch Events for a User
```bash
curl http://localhost:3000/getEventsByUserId/V59OF92YF627HFY0
```

### Add a New Event
```bash
curl --location --request POST 'http://localhost:3000/addEvent' \
--header 'Content-Type: application/json' \
--data-raw '{
    "name": "New Event",
    "userId": "V59OF92YF627HFY0"
}'
```

### Possible Response Codes
| Code | Meaning |
|------|----------|
| 200 | Success |
| 429 | Rate limit exceeded |
| 503 | Circuit breaker open / service unavailable |

## 10. Summary of Tasks Handled

| Feature | Implementation |
|---------|----------------|
| Caching | In-memory cache for `/getEventsByUserId/:id`, TTL 10s, invalidated after new event |
| Rate Limiting | Token bucket algorithm for `/addEvent` |
| Circuit Breaker | Tracks failures, supports CLOSED → OPEN → HALF_OPEN → CLOSED; prevents downstream overload |
| External API mocking | MSW simulates real API with failures/delays |
| Logging | Logs cache hits, circuit breaker state, rate limits, and external call failures |
| ESM modules | Clean modern imports/exports |
| Testability | Mock server allows simulating success/failure for half-open state |