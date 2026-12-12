(() => {
  const $ = (id) => document.getElementById(id);
  const MAX_MB_DEFAULT = 10;
  let maxMb = MAX_MB_DEFAULT;
  let lookupTimer;

  function renderLimits() { $('limits').textContent = `JPG, PNG, WEBP, GIF or HEIC - up to ${maxMb} MB each.`; }
  renderLimits();
  fetch('/api/config').then((r) => r.json()).then((c) => {
    maxMb = c.maxFileMb; renderLimits();
    $('retention').textContent = c.retentionDays ? c.retentionDays + ' days' : 'a period decided by the owner';
  }).catch(() => {});

  // Returning-visitor greeting: look the number up once it looks complete.
  $('phone').addEventListener('input', () => {
    clearTimeout(lookupTimer);
    $('greeting').textContent = '';
    const digits = $('phone').value.replace(/\D/g, '');
    if (digits.length < 10) return;
    lookupTimer = setTimeout(async () => {
      try {
        const r = await fetch('/api/lookup?phone=' + encodeURIComponent($('phone').value));
        if (!r.ok) return;
        const d = await r.json();
        if (d.known) {
          $('greeting').textContent = `Welcome back, ${d.maskedName}! Your name is already saved.`;
          $('name').placeholder = 'Optional - already saved';
        } else {
          $('name').placeholder = 'e.g. Krish Patel';
        }
      } catch (_) { /* lookup is a nicety, ignore failures */ }
    }, 400);
  });

  function setError(msg) { $('error').textContent = msg || ''; }

  function addRow(file) {
    const li = document.createElement('li');
    const n = document.createElement('span');
    n.textContent = file.name;
    const s = document.createElement('strong');
    s.textContent = 'waiting...';
    li.append(n, s);
    $('files').append(li);
    return (text, cls) => { s.textContent = text; li.className = cls || ''; };
  }

  async function uploadOne(visit, file, setStatus) {
    setStatus('uploading...');
    const fd = new FormData();
    fd.append('photo', file);
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(`/api/visits/${visit.visitId}/photos`, {
        method: 'POST', headers: { 'X-Visit-Token': visit.token }, body: fd,
      });
      if (r.status === 503 && attempt < 2) { // server busy: back off and retry
        setStatus('server busy, retrying...');
        await new Promise((res) => setTimeout(res, 2000 * (attempt + 1)));
        continue;
      }
      const data = await r.json().catch(() => ({}));
      if (r.ok) return setStatus('on screen ✓', 'ok');
      return setStatus(data.error || 'failed', 'bad');
    }
  }

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    setError('');
    $('done').hidden = true;
    $('files').innerHTML = '';
    const files = [...$('photos').files];
    if (!$('phone').value.trim()) return setError('Please enter your mobile number.');
    if (!files.length) return setError('Please choose at least one photo.');
    if (!$('consent').checked) return setError('Please tick the consent box to continue.');
    const tooBig = files.find((f) => f.size > maxMb * 1024 * 1024);
    if (tooBig) return setError(`"${tooBig.name}" is larger than ${maxMb} MB.`);

    $('submit').disabled = true;
    try {
      const r = await fetch('/api/visits', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: $('name').value, phone: $('phone').value, consent: $('consent').checked }),
      });
      const visit = await r.json();
      if (!r.ok) throw new Error(visit.error || 'Could not start your visit.');
      maxMb = visit.limits.maxFileMb;
      if (files.length > visit.limits.maxFiles) throw new Error(`You can upload at most ${visit.limits.maxFiles} photos per visit.`);

      const rows = files.map(addRow);
      // Upload 2 at a time: each photo goes on screen as soon as ITS upload finishes.
      let next = 0;
      const worker = async () => {
        while (next < files.length) {
          const i = next++;
          await uploadOne(visit, files[i], rows[i]);
        }
      };
      await Promise.all([worker(), worker()]);
      $('done').hidden = false;
      $('photos').value = '';
    } catch (err) {
      setError(err.message);
    } finally {
      $('submit').disabled = false;
    }
  });
})();
