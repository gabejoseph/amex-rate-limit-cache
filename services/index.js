import Fastify from 'fastify';
import listenMock from '../mock-server/index.js';
import { logger } from '../utils/logger.js';

const fastify = Fastify({ logger: true });
const eventCache = {};
const CACHE_TTL = 10_000;

function getCachedEvents(userId) {
  const cached = eventCache[userId];
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) return cached.data;
  return null;
}

function setCachedEvents(userId, data) {
  eventCache[userId] = { data, timestamp: Date.now() };
}

function invalidateUserCache(userId) {
  delete eventCache[userId];
  logger.debug(`Cache invalidated for user ${userId}`);
}

const BUCKET_CAPACITY = 10;
const REFILL_RATE = 1; 
let tokens = BUCKET_CAPACITY;
let lastRefillTimestamp = Date.now();

function refillTokens() {
  const now = Date.now();
  const elapsed = (now - lastRefillTimestamp) / 1000;
  const refill = Math.floor(elapsed * REFILL_RATE);
  if (refill > 0) {
    tokens = Math.min(BUCKET_CAPACITY, tokens + refill);
    lastRefillTimestamp = now;
  }
}

function isRateLimited() {
  refillTokens();
  if (tokens > 0) {
    tokens -= 1;
    return false;
  }
  return true;
}

const STATES = { CLOSED: 'CLOSED', OPEN: 'OPEN', HALF_OPEN: 'HALF_OPEN' };
let circuitState = STATES.CLOSED;
let failureCount = 0;
const FAILURE_THRESHOLD = 3;
let openTimeout = 30_000;
let nextAttemptTime = 0;
let halfOpenTrialCount = 0;
const HALF_OPEN_MAX_TRIALS = 2;

async function callExternalAPI(url, options = {}) {
  const now = Date.now();

  if (circuitState === STATES.OPEN) {
    if (now < nextAttemptTime) {
      throw new Error('Circuit is open');
    } else {
      circuitState = STATES.HALF_OPEN;
      halfOpenTrialCount = 0;
      logger.info('Circuit half-open: testing service...');
    }
  }

  try {
    const resp = await fetch(url, options);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    if (circuitState === STATES.HALF_OPEN) {
      halfOpenTrialCount++;
      if (halfOpenTrialCount >= HALF_OPEN_MAX_TRIALS) {
        logger.info('Half-open trials succeeded, closing circuit.');
        circuitState = STATES.CLOSED;
        failureCount = 0;
      }
    } else if (circuitState === STATES.CLOSED) {
      failureCount = 0;
    }

    return data;
  } catch (err) {
    failureCount++;
    logger.error(`External call failed: ${err.message}`);

    if (circuitState === STATES.HALF_OPEN) {
      circuitState = STATES.OPEN;
      nextAttemptTime = now + openTimeout;
      logger.warn(`Half-open failed, reopening circuit for ${openTimeout / 1000}s`);
    } else if (failureCount >= FAILURE_THRESHOLD) {
      circuitState = STATES.OPEN;
      nextAttemptTime = now + openTimeout;
      logger.warn(`Circuit opened for ${openTimeout / 1000}s`);
    }

    throw err;
  }
}

fastify.get('/getUsers', async (_, reply) => {
  const data = await callExternalAPI('http://event.com/getUsers');
  reply.send(data);
});

fastify.get('/getEvents', async (_, reply) => {
  const data = await callExternalAPI('http://event.com/getEvents');
  reply.send(data);
});

fastify.get('/getEventsByUserId/:id', async (req, reply) => {
  const { id } = req.params;
  const cached = getCachedEvents(id);
  if (cached) return reply.send(cached);

  try {
    const userData = await callExternalAPI(`http://event.com/getUserById/${id}`);
    if (!userData?.events?.length) return reply.send([]);

    const eventArray = await Promise.all(
      userData.events.map((eventId) => callExternalAPI(`http://event.com/getEventById/${eventId}`))
    );
    setCachedEvents(id, eventArray);
    reply.send(eventArray);
  } catch (err) {
    logger.error('Failed to fetch events by user', err);
    reply.status(500).send({ error: 'Failed to fetch user events' });
  }
});

fastify.post('/addEvent', async (req, reply) => {
  if (isRateLimited()) {
    return reply.status(429).send({ error: 'Rate limit exceeded. Try again later.' });
  }

  try {
    const eventId = Date.now();
    const data = await callExternalAPI('http://event.com/addEvent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: eventId, ...req.body }),
    });

    if (req.body.userId) invalidateUserCache(req.body.userId);
    return reply.send(data);
  } catch (err) {
    if (circuitState === STATES.OPEN) {
      const timeLeft = Math.round((nextAttemptTime - Date.now()) / 1000);
      return reply.status(503).send({ error: `External service unavailable. Retry in ${timeLeft}s` });
    }
    return reply.status(503).send({ error: 'External service unavailable. Please retry later.' });
  }
});

fastify.listen({ port: 3000 }, (err) => {
  listenMock();
  if (err) {
    logger.error('Server failed to start', err);
    process.exit(1);
  }
  logger.info('Server listening on port 3000');
});
