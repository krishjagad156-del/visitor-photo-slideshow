(() => {
  const key = new URLSearchParams(location.search).get('key') || '';
  const MAX_QUEUE = 200;
  let slideMs = 8000;
  const fresh = [];   // photos uploaded just now: they jump the queue
  const replay = [];  // returning visitors' earlier photos: they play when nothing newer is waiting
  let busy = false;

  const $ = (id) => document.getElementById(id);
  const withKey = (u) => u + '?key=' + encodeURIComponent(key);
  const push = (list, item) => { list.push(item); if (list.length > MAX_QUEUE) list.shift(); };

  function showIdle() { $('slide').style.display = 'none'; $('idle').style.display = 'flex'; }

  function pump() {
    if (busy) return;
    const item = fresh.shift() || replay.shift();
    if (!item) return showIdle();
    busy = true;
    const img = $('photo');
    let finished = false;
    const finish = () => { if (finished) return; finished = true; busy = false; pump(); };

    img.onload = () => {
      $('idle').style.display = 'none';
      $('slide').style.display = 'block';
      $('who').textContent = item.name;               // textContent: names can never inject HTML
      $('tag').textContent = item.returning ? 'Welcome back! A photo from an earlier visit' : 'Just arrived';
      const bar = $('bar');
      bar.style.transition = 'none'; bar.style.width = '0';
      void bar.offsetWidth;
      bar.style.transition = `width ${slideMs}ms linear`; bar.style.width = '100%';
      setTimeout(finish, slideMs);                    // exactly one slide duration per photo
    };
    img.onerror = finish;                             // skip broken images immediately
    img.src = withKey(item.url);
  }

  function connect() {
    const es = new EventSource('/events?key=' + encodeURIComponent(key));
    es.addEventListener('hello', (e) => { slideMs = JSON.parse(e.data).slideSeconds * 1000; $('status').textContent = ''; });
    es.addEventListener('photo', (e) => {
      const d = JSON.parse(e.data);
      push(fresh, { url: d.photo.url, name: d.visitor.name, returning: false });
      (d.previous || []).forEach((p) => push(replay, { url: p.url, name: d.visitor.name, returning: true }));
      pump();
    });
    es.onerror = () => { $('status').textContent = 'reconnecting...'; }; // EventSource retries by itself
  }
  connect();
})();
