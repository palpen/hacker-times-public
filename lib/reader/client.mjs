// Self-host both scripts. Keep the tiny theme script separate and synchronous
// so the masthead uses the saved color scheme on its very first paint.
export const theme = String.raw`
try {
  const saved = localStorage.getItem('ht.theme') || localStorage.getItem('hacker-times-theme');
  document.documentElement.dataset.theme = saved === 'dark' || saved === 'light'
    ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
} catch {}
`;

export const reader = String.raw`
(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const issue = JSON.parse($('#issue').textContent);
  const date = location.pathname === '/' && location.search
    ? new URLSearchParams(location.search).get('date') : null;
  const frontPage = location.pathname === '/' && !date;
  const items = new Map(issue.stories.map(s => [s.id, s]));
  const html = value => String(value ?? '').replace(/[<>&"']/g, c => ({
    '<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;', "'":'&#39;'
  }[c]));
  async function get(url, timeout = 17000) {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
    if (!response.ok) throw Error('Unavailable');
    return response.json();
  }

  let timer;
  function notify(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => toast.hidden = true, 3000);
  }

  const storageKey = 'ht.reader.v1';
  let state = { saved:{}, opened:{}, discussions:{} };
  function read() {
    try {
      const data = JSON.parse(localStorage.getItem(storageKey));
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      // Keep older settings intact even when this reader doesn't display them.
      for (const key of ['saved','opened','discussions']) {
        if (!data[key] || typeof data[key] !== 'object' || Array.isArray(data[key])) data[key] = {};
      }
      if (!Array.isArray(data.base?.front)) delete data.base;
      state = data;
    } catch {}
  }
  function store() {
    try { localStorage.setItem(storageKey, JSON.stringify(state)) }
    catch {
      notify('Device storage unavailable. Changes only apply to this page.');
      return false;
    }
    return true;
  }
  read();

  function paint() {
    const base = state.base;
    const newStories = new Set(base && !date && !location.pathname.startsWith('/archive/')
      ? issue.front.filter(id => !base.front.includes(id) && !state.opened[id]) : []);
    $$('[data-save]').forEach(button => {
      const on = !!state.saved[button.dataset.save];
      button.setAttribute('aria-pressed', String(on));
      button.title = on ? 'Remove bookmark' : 'Save story';
      button.setAttribute('aria-label', button.title);
    });
    $$('[data-story]').forEach(el => {
      const id = Number(el.dataset.story);
      el.classList.toggle('opened', !!state.opened[id]);
      el.classList.toggle('unread', newStories.has(id));
    });
  }

  const menu = $('#menu-toggle'), search = $('#search-toggle');
  const panel = $('#menu-panel'), form = $('#quick-search');
  let searchOrigin;
  function pop(which, origin = search) {
    if (which !== 'search') searchOrigin = null;
    else if (form.hidden) searchOrigin = origin;
    panel.hidden = which !== 'menu';
    form.hidden = which !== 'search';
    menu.setAttribute('aria-expanded', String(!panel.hidden));
    search.setAttribute('aria-expanded', String(!form.hidden));
    if (!form.hidden) $('#query').focus();
  }
  pop();
  menu.onclick = () => pop(panel.hidden ? 'menu' : '');
  search.onclick = e => { e.preventDefault(); pop(form.hidden ? 'search' : '') };
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const target = searchOrigin;
      if (!panel.hidden) menu.focus();
      pop();
      if (target) {
        target.focus();
        if (document.activeElement !== target) search.focus();
      }
    }
    if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) &&
        !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      pop('search', document.activeElement === document.body ? search : document.activeElement);
    }
  });
  $('#theme').onclick = () => {
    const doc = document.documentElement;
    doc.dataset.theme = doc.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('ht.theme', doc.dataset.theme) } catch {}
  };
  $$('img').forEach(image => {
    const hide = () => image.closest('figure')?.remove();
    if (image.complete && !image.naturalWidth) hide();
    else image.addEventListener('error', hide);
  });

  const savedList = $('#personal');
  function renderSaved(button) {
    if (!savedList) return;
    const index = button && button === document.activeElement
      ? $$('#personal [data-save]').indexOf(button) : -1;
    const bookmarks = Object.values(state.saved).filter(s => Number.isSafeInteger(s?.id)).reverse();
    savedList.innerHTML = bookmarks.length ? bookmarks.map(s =>
      '<article class="stored"><div><a href="/story/' + s.id + '">' + html(s.headline) +
      '</a><small>' + html(s.publisher) + ' · ' + html(s.category) +
      '</small></div><button data-save="' + s.id + '">Remove</button></article>'
    ).join('') : '<p class="empty">Use the bookmark beside a headline to save it here.</p>';
    if (index >= 0) {
      // Focus the row so Tab reaches its headline, or the empty message after the final removal.
      const target = savedList.children[index] || savedList.lastElementChild;
      target.tabIndex = -1;
      target.focus();
    }
  }

  function recordEdition() {
    state.base = {time:issue.timestamp, front:issue.front, done:true};
    for (const id of Object.keys(state.discussions)) {
      const story = items.get(+id);
      if (story && story.comments > state.discussions[id]) state.discussions[id] = story.comments;
    }
  }
  if (frontPage) {
    const footer = $('#footer');
    function finishEdition() {
      if (document.visibilityState !== 'visible' || window.scrollY <= 0 ||
          footer.getBoundingClientRect().top >= window.innerHeight) return;
      window.removeEventListener('scroll', finishEdition);
      // A different tab may have saved a story or finished a newer edition.
      read();
      if (state.base?.time > issue.timestamp) return;
      recordEdition();
      store();
      paint();
    }
    window.addEventListener('scroll', finishEdition, {passive:true});
  }

  document.addEventListener('click', async e => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.matches('[data-save]')) {
      read();
      const id = button.dataset.save;
      let message = '';
      // Honor the displayed action even if another tab changed storage.
      if (button.getAttribute('aria-pressed') === 'true') {
        delete state.saved[id];
        message = 'Bookmark removed';
      } else if (items.has(+id)) {
        state.saved[id] ||= items.get(+id);
        message = 'Saved on this device';
      }
      $('#bookmark-status').textContent = store() ? message : '';
      renderSaved(button);
      paint();
    } else if (button.matches('.share')) {
      const thread = new URLSearchParams(location.search).get('thread');
      const focused = comments?.hasAttribute('data-focused') && /^[1-9]\d{0,14}$/.test(thread);
      const url = location.origin + location.pathname + (focused ? '?thread=' + thread + '#comments' : '');
      try {
        await navigator.clipboard.writeText(url);
        notify(focused ? 'Thread link copied' : 'Story link copied');
      } catch {
        const field = document.createElement('input');
        field.readOnly = true;
        field.value = url;
        button.replaceWith(field);
        field.select();
      }
    }
  });

  function updateCount(id,count) {
    for (const el of $$('[data-count="' + id + '"]')) {
      el.setAttribute('aria-label', count.toLocaleString() + ' comments');
      el.querySelector('span').textContent = count.toLocaleString();
    }
  }

  const comments = $('#comments');
  if (comments) {
    const id = +comments.dataset.id, root = $('#discussion');
    state.opened[id] = Date.now();
    Object.keys(state.opened).sort((a,b) => state.opened[b] - state.opened[a])
      .slice(1500).forEach(k => delete state.opened[k]);
    store();
    let order = 'ranked', sequence = 0, observed = false, refreshedAt = 0;
    const pages = [];
    let latestCount = items.get(id)?.comments || 0;

    function record() {
      read();
      state.discussions[id] = latestCount;
      store();
    }
    function renderRow(c,depth,path) {
      // Newest can show the same reply both inline and as its own row.
      const key = path ? path + '/' + Number(c.id) : String(Number(c.id));
      const children = c.replies || [];
      const more = c.childCount > children.length && depth < 6;
      const count = Number(c.childCount);
      const branch = children.length || more
        ? '<details data-branch="' + key + '"><summary>' + count + ' ' + (count === 1 ? 'reply' : 'replies') +
          '</summary><div class="children">' + children.map(x => renderRow(x,depth+1,key)).join('') +
          (more ? next(c.id,children.length,depth+1,key) : '') + '</div></details>' : '';
      return '<article class="comment"><div class="by"><a target="_blank" rel="noopener noreferrer"' +
        ' href="https://news.ycombinator.com/item?id=' + Number(c.id) + '">' + html(c.author) +
        '</a> · ' + html(new Date(c.time*1000).toLocaleDateString()) +
        '</div><p>' + html(c.text) + '</p>' + branch + '</article>';
    }
    function next(parent,offset,depth,path) {
      return '<button class="more" data-parent="' + Number(parent) + '" data-offset="' + offset +
        '" data-branch="' + path + '" data-depth="' + depth + '">' + (parent === id ? 'More comments' : 'More replies') + '</button>';
    }
    async function load(parent=id, offset=0, depth=0, button, fresh=false) {
      const token = sequence;
      if (button) { button.disabled = true; button.textContent = 'Loading…' }
      else root.innerHTML = '<p>Loading discussion…</p>';
      try {
        const freshness = fresh ? '&refresh=1' : refreshedAt ? '&since=' + refreshedAt : '';
        const data = await get('/api/discussion/' + id + '?parent=' + parent +
          '&offset=' + offset + '&sort=' + order + freshness);
        if (token !== sequence) return;
        if (data.unavailable) throw Error();
        if (parent === id) {
          if (Number.isSafeInteger(data.refreshedAt)) refreshedAt = data.refreshedAt;
          latestCount = data.total;
          $('#count').textContent = data.total.toLocaleString();
          if (observed) record();
          updateCount(id,data.total);
        }
        const path = button?.dataset.branch || '';
        const markup = data.comments.map(c => renderRow(c,depth,path)).join('') +
          (data.more ? next(parent,offset+10,depth,path) : '');
        if (button) {
          button.outerHTML = markup;
          pages.push({path,offset});
        } else root.innerHTML = markup || '<p>No comments yet. Join the conversation on Hacker News.</p>';
      } catch {
        if (token !== sequence) return;
        if (button) { button.disabled = false; button.textContent = 'Retry' }
        else root.innerHTML = '<p>Comments are temporarily unavailable. ' +
          '<a class="small-link" href="https://news.ycombinator.com/item?id=' + id + '">Read on Hacker News</a></p>';
      }
    }
    if (comments.hasAttribute('data-focused')) {
      // The server has already refreshed this conversation. Do not replace
      // it with page one of the full story's discussion.
      $('[data-refresh]').onclick = () => location.reload();
      if ($('.thread-root')) {
        // Each focused comment appears once, even if fresh replies changed its position.
        const branches = $$('#discussion details');
        const open = new Set(window.history?.state?.focusedReplies);
        for (const branch of branches) {
          if (open.has(branch.parentElement.id)) branch.open = true;
        }
        window.addEventListener('pagehide', () => {
          const focusedReplies = branches.filter(b => b.open).map(b => b.parentElement.id);
          try { window.history.replaceState({...window.history.state,focusedReplies},'') } catch {}
        });
      }
    } else {
      const expand = b => load(+b.dataset.parent, +b.dataset.offset, +b.dataset.depth, b);
      root.addEventListener('click', e => {
        const b = e.target.closest('[data-parent]');
        if (b) expand(b);
      });
      const headlines = $$('#article .listing a.headline');
      let restoring = false;
      const restart = async (fresh=true, progress) => {
        const token = ++sequence;
        restoring = !!progress;
        pages.length = 0;
        $$('[data-order]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.order === order)));
        await load(id,0,0,null,fresh);
        if (!progress) return;
        for (const {path,offset} of progress.pages) {
          if (token !== sequence) return;
          const button = $$('#discussion [data-parent]').find(b =>
            b.dataset.branch === path && +b.dataset.offset === offset);
          if (button && !button.disabled) await expand(button);
        }
        if (token !== sequence) return;
        const open = new Set(progress.open);
        for (const branch of $$('#discussion details')) {
          if (open.has(branch.dataset.branch)) branch.open = true;
        }
        if (restoring) {
          window.scrollTo(0,progress.y);
          headlines.find(a => a.href === progress.headline)?.focus({preventScroll:true});
        }
        restoring = false;
      };
      $$('[data-order],[data-refresh]').forEach(b => b.onclick = () => {
        order = b.dataset.order || order;
        restart(b.hasAttribute('data-refresh'));
      });
      $$('a[href="/story/' + id + '#comments"]').forEach(a => a.addEventListener('click', e => {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) restart();
      }));
      // Keep only UI progress on this history entry, never cached comment text.
      window.addEventListener('pagehide', () => {
        if (restoring) return;
        const open = $$('#discussion details').filter(b => b.open).map(b => b.dataset.branch);
        const headline = headlines.find(a => a === document.activeElement)?.href;
        const discussion = {id,order,pages,open,y:window.scrollY,headline};
        try { window.history.replaceState({...window.history.state,discussion},'') } catch {}
      });
      const saved = window.history?.state?.discussion;
      const progress = saved?.id === id ? saved : null;
      if (progress) {
        if (progress.order === 'newest') order = 'newest';
        // Don't pull the reader back after they move during a slow restore.
        for (const event of ['wheel','touchstart','keydown','pointerdown']) {
          window.addEventListener(event, () => { restoring = false }, {once:true,passive:true});
        }
      }
      restart(!!progress || location.hash === '#comments',progress);
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(x => x.isIntersecting)) {
        observed = true;
        record();
        observer.disconnect();
      }
    });
    if (!comments.hasAttribute('data-focused') || $('.thread-root')) observer.observe($('#comments h2'));

    const correction = $('#correction');
    if (correction) correction.onsubmit = async e => {
      e.preventDefault();
      const form = e.target, output = form.querySelector('output'), submit = form.querySelector('button');
      submit.disabled = true;
      output.textContent = 'Sending report…';
      try {
        const body = new URLSearchParams(new FormData(form));
        // Preserve the same-origin Origin header under the page's no-referrer policy.
        const res = await fetch(form.action, {
          method:'POST', referrerPolicy:'same-origin', mode:'same-origin', body,
        });
        const data = await res.json();
        if (!res.ok) {
          output.textContent = data.error || data.message;
        } else if (new FormData(form).get('reason') !== body.get('reason')) {
          output.textContent = data.message + ' Your latest edits were not sent.';
        } else {
          form.reset();
          output.textContent = data.message;
        }
      } catch {
        output.textContent = 'Could not save your report. Please try again.';
      } finally {
        submit.disabled = false;
      }
    };
  }

  renderSaved();
  paint();
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload() });
  $$('[data-load-picks]').forEach(async box => {
    try {
      const id = box.dataset.loadPicks;
      // Legacy /?date= links must load that edition's highlights.
      const suffix = id ? '/' + id : date ? '?date=' + encodeURIComponent(date) : '';
      // A cold selection reads up to three batches, each with an 8s deadline.
      const result = await get('/api/exchanges' + suffix, 28000);
      if (result.body) {
        box.innerHTML = result.body;
        box.closest('.talk').hidden = false;
      }
    } catch { /* Quiet or unavailable threads leave the rest of the paper intact. */ }
  });
  if (frontPage) {
    const ids = Object.keys(state.discussions).filter(k => /^\d+$/.test(k))
      .sort((a,b) => (state.opened[b] || 0) - (state.opened[a] || 0)).slice(0,10);
    if (ids.length) get('/api/counts?details=1&ids=' + ids.join(',')).then(counts => {
      for (const [id,s] of Object.entries(counts)) {
        if (s.id !== +id || !Number.isSafeInteger(s.comments)) continue;
        items.set(s.id,s);
        updateCount(id,s.comments);
      }
    }).catch(() => {});
  }
})();
`;
