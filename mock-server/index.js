import { http, HttpResponse, delay } from 'msw';
import { setupServer } from 'msw/node';
import users from './mocks/user.json' assert { type: 'json' };

let requestCount = 0;

const userStore = {
  users: {},
  addUser(user) {
    this.users[user.id] = user;
    return user;
  },
  getUser(id) {
    return this.users[id];
  },
  getUsers() {
    return Object.values(this.users);
  },
  addEventToUser(userId, eventId) {
    if (this.users[userId]) {
      this.users[userId].events = this.users[userId].events || [];
      this.users[userId].events.push(eventId);
    }
  }
};

users.forEach(u => {
  userStore.users[u.id] = { ...u, events: [] }; 
});

const eventStore = {
  events: {
    "event-1": { id: 1, name: 'Event 1', userId: users[0]?.id || 1, details: 'This is the first event' },
    "event-2": { id: 2, name: 'Event 2', userId: users[1]?.id || 2, details: 'This is the second event' },
    "event-3": { id: 3, name: 'Event 3', userId: users[0]?.id || 1, details: 'This is the third event' },
    "event-4": { id: 4, name: 'Event 4', userId: users[2]?.id || 3, details: 'This is the fourth event' },
  },
  addEvent(event) {
    this.events[event.id] = event;
    return event;
  },
  getEvent(id) {
    return this.events[id];
  },
  getEvents() {
    return Object.values(this.events);
  }
};

const server = setupServer(
  http.get('http://event.com/getUsers', () => {
    if (Math.random() < 0.05) return HttpResponse.error(new Error('Server error occurred'));
    return HttpResponse.json(userStore.getUsers());
  }),

  http.get('http://event.com/getUserById/:id', ({ params }) => {
    const user = userStore.getUser(params.id);
    if (!user) return HttpResponse.json({ error: 'User not found' }, { status: 404 });
    return HttpResponse.json(user);
  }),

  http.post('http://event.com/addEvent', async ({ request }) => {
    requestCount++;
    const requestBody = await request.json();

    if (requestCount <= 5 || requestCount === 0) {
      eventStore.addEvent(requestBody);
      userStore.addEventToUser(requestBody.userId, requestBody.id);
      return HttpResponse.json({ success: true });
    } else {
      if (requestCount >= 15) requestCount = 0;
      await delay(100);
      return HttpResponse.json(
        {
          success: false,
          error: 'Service temporarily unavailable',
          message: 'Event API is experiencing high load'
        },
        { status: 503 }
      );
    }
  }),

  http.get('http://event.com/getEvents', () => {
    if (Math.random() < 0.05) return HttpResponse.error(new Error('Server error occurred'));
    return HttpResponse.json(eventStore.getEvents());
  }),

  http.get('http://event.com/getEventById/:id', async ({ params }) => {
    await delay(500);
    const event = eventStore.getEvent(params.id);
    if (!event) return HttpResponse.json({ error: 'Event not found' }, { status: 404 });
    return HttpResponse.json(event);
  })
);

export default function listenMock() {
  server.listen();
}
