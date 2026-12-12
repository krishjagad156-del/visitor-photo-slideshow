/** Tiny in-memory pub/sub. Each connected display (Server-Sent Events stream) subscribes. */
class EventHub {
  constructor() {
    this.subscribers = new Set();
  }
  subscribe(fn) {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }
  broadcast(evt) {
    for (const fn of this.subscribers) {
      try {
        fn(evt);
      } catch (_) {
        /* a broken client must not stop the others */
      }
    }
  }
  get size() {
    return this.subscribers.size;
  }
}
module.exports = { EventHub };
