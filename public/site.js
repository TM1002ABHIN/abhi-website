(() => {
  'use strict';

  document.documentElement.classList.add('js');
  const rtl = document.documentElement.dir === 'rtl';

  function navigation() {
    const header = document.querySelector('header');
    const menu = document.getElementById('menu-toggle');
    const nav = document.getElementById('main-nav');
    const mobile = matchMedia('(max-width: 1050px)');

    function setOpen(open) {
      const expanded = mobile.matches && open;
      header.classList.toggle('menu-open', expanded);
      menu.setAttribute('aria-expanded', String(expanded));
      menu.setAttribute('aria-label', expanded ? menu.dataset.close : menu.dataset.open);
      nav.inert = mobile.matches && !expanded;
    }

    function reset() {
      const hadFocus = nav.contains(document.activeElement);
      setOpen(false);
      if (mobile.matches && hadFocus) menu.focus({ preventScroll: true });
    }

    menu.addEventListener('click', () => {
      setOpen(!header.classList.contains('menu-open'));
      if (!nav.inert) nav.querySelector('a').focus({ preventScroll: true });
    });
    nav.addEventListener('click', event => {
      if (event.target.closest('a')) setOpen(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && header.classList.contains('menu-open')) {
        setOpen(false);
        menu.focus({ preventScroll: true });
      }
    });
    function dismiss(event) {
      if (header.classList.contains('menu-open') &&
          !menu.contains(event.target) && !nav.contains(event.target)) setOpen(false);
    }
    document.addEventListener('click', dismiss);
    document.addEventListener('focusin', dismiss);
    mobile.addEventListener('change', reset);
    window.addEventListener('pageshow', reset);
    reset();

    // A language change should keep the reader at the same business area.
    const language = header.querySelector('.language');
    const translated = language.getAttribute('href');
    const anchors = new Set([...document.querySelectorAll('.business-list article[id]')]
      .map(article => '#' + article.id));
    function updateLanguageLink() {
      language.setAttribute('href', translated + (anchors.has(location.hash) ? location.hash : ''));
    }
    window.addEventListener('hashchange', updateLanguageLink);
    updateLanguageLink();
  }

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const dir = rtl ? -1 : 1;
  function swipe(el, move) {
    let start;
    el.addEventListener('touchstart', e => {
      start = e.touches.length === 1 && !e.target.closest('a,button,video') ? e.touches[0] : null;
    }, {passive:true});
    el.addEventListener('touchcancel', () => { start = null; });
    el.addEventListener('touchend', e => {
      if (!start) return;
      const end = e.changedTouches[0];
      const dx = end.clientX - start.clientX, dy = end.clientY - start.clientY;
      start = null;
      if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy)*1.5) move(dx < 0 ? dir : -dir);
    }, {passive:true});
  }

  function arrows(el, index, count, show, vertical=false) {
    el.addEventListener('keydown', e => {
      if(e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.target.matches('video')) return;
      const i=index();
      const keys={ArrowRight:i+dir, ArrowLeft:i-dir, Home:0, End:count-1};
      if(vertical) Object.assign(keys,{ArrowDown:i+1,ArrowUp:i-1});
      if(!Object.hasOwn(keys,e.key))return;
      e.preventDefault();
      show((keys[e.key]+count)%count);
    });
  }

  function cinema(dialog) {
    const player = dialog.querySelector('video');
    const entries = [...dialog.querySelectorAll('[data-film]')];
    const error = dialog.querySelector('#film-error');
    let current=0, origin;
    const show = n => {
      current = (n+entries.length)%entries.length;
      const clip=entries[current].dataset;
      dialog.querySelector('#film-title').textContent=clip.title;
      dialog.querySelector('#film-description').textContent=clip.summary;
      entries.forEach((el,i)=>el.setAttribute('aria-current',String(i===current)));
      error.hidden=true;
      error.href=clip.url;
      player.poster=clip.poster;
      player.src=clip.url;
      player.play().catch(()=>{ /* Native controls remain available if playback requires a gesture. */ });
    };
    player.addEventListener('error',()=>{ if(player.hasAttribute('src'))error.hidden=false; });
    document.querySelectorAll('[data-film-open]').forEach(button=>{
      button.addEventListener('click',()=>{
        origin=button;
        dialog.showModal();
        document.documentElement.classList.add('watching');
        document.dispatchEvent(new Event('filmchange'));
        show(Number(button.dataset.filmOpen));
      });
    });
    dialog.querySelector('[data-film-close]').onclick=()=>dialog.close();
    dialog.addEventListener('click',e=>{
      if(e.target===dialog)dialog.close();
    });
    dialog.addEventListener('close',()=>{
      player.pause();
      player.removeAttribute('src');
      player.load();
      document.documentElement.classList.remove('watching');
      origin?.focus({preventScroll:true});
      document.dispatchEvent(new Event('filmchange'));
    });
    document.addEventListener('visibilitychange',()=>{if(document.hidden)player.pause()});
    dialog.querySelector('[data-film-next]').onclick=()=>show(current+1);
    dialog.querySelector('[data-film-prev]').onclick=()=>show(current-1);
    entries.forEach((el,i)=>{el.onclick=()=>show(i)});
    arrows(dialog,()=>current,entries.length,show);
  }

  function carousel(hero) {
    const slides = [...hero.querySelectorAll('.slide')];
    const films = slides.map(slide => slide.querySelector('.ambient'));
    const pickers = [...hero.querySelectorAll('[data-slide-to]')];
    const toggle = hero.querySelector('[data-playback]');
    const announce = hero.querySelector('#announce');
    const dialog = document.querySelector('#film-dialog');
    const header = document.querySelector('header');
    const dissolve = parseFloat(getComputedStyle(hero).getPropertyValue('--dissolve')) || 1200;
    let index = 0, target = 0, settling = false;
    let automatic = !reduce.matches && !navigator.connection?.saveData;
    let seen = hero.getBoundingClientRect().bottom > 0;
    let advance, preload, cleanup, progress, hovering = false;

    function prepare(film) {
      if (film.hasAttribute('src')) return;
      film.muted = true;
      film.playsInline = true;
      film.preload = 'auto';
      film.src = film.dataset.src;
    }

    // Use the real clip length. Leave enough moving footage for the overlap
    // and give short scenes a little more reading time.
    function duration(film) {
      return film.duration > 0 ? Math.max(5600, Math.min(9500, film.duration*1000 - dissolve - 100)) : 9000;
    }

    function schedule() {
      clearTimeout(advance);
      clearTimeout(preload);
      const period = duration(films[index]);
      if (!progress) {
        progress = pickers[index].querySelector('i').animate(
          [{transform:'scaleX(0)'}, {transform:'scaleX(1)'}], {duration:period, fill:'forwards'});
      } else {
        progress.effect.updateTiming({duration:period});
        if (progress.playState === 'paused') progress.play();
      }
      const left = Math.max(0, period - Number(progress.currentTime || 0));
      if (!navigator.connection?.saveData) {
        preload = setTimeout(() => prepare(films[(index + 1) % films.length]), Math.max(0, left - 2200));
      }
      advance = setTimeout(() => {
        // Keep a link under the pointer or keyboard focus until the reader moves away.
        if (!hovering && !slides[index].contains(document.activeElement)) show(index + 1, false);
      }, left);
    }

    function sync() {
      const enabled = automatic && seen && !document.hidden && !dialog.open && !header.classList.contains('menu-open');
      toggle.setAttribute('aria-pressed', String(automatic));
      toggle.title = automatic ? toggle.dataset.stop : toggle.dataset.start;
      hero.classList.toggle('paused', !automatic);
      if (!enabled) {
        clearTimeout(advance);
        clearTimeout(preload);
        progress?.pause();
        films.forEach(film => film.pause());
        return;
      }
      const film = films[index];
      prepare(film);
      if (film.paused && !film.ended && !film.error) {
        film.play().catch(() => { /* The matching opening frame stays in place. */ });
      }
      schedule();
    }

    function retire(i) {
      const film = films[i];
      slides[i].classList.remove('is-outgoing');
      film.pause();
      film.classList.remove('showing');
      if (film.readyState && film.currentTime) film.currentTime = 0;
    }

    function show(next, manual=true) {
      target = (next + slides.length) % slides.length;
      if (target === index || settling) return;
      // Finish a partly visible scene quickly when a second swipe interrupts it.
      // Only the latest destination should appear after that short overlap.
      const fade = slides[index].getAnimations().find(a =>
        a.transitionProperty === 'opacity' && a.playState === 'running');
      if (fade) {
        settling = true;
        fade.updatePlaybackRate(7);
        const finish = () => { settling = false; show(target); };
        fade.finished.then(finish, finish);
        return;
      }
      const i = target;
      if (slides[i].classList.contains('is-outgoing')) {
        retire(i);
        // Commit the hidden state before fading the returning film in from frame one.
        void slides[i].offsetWidth;
      }
      if (slides[index].contains(document.activeElement)) hero.focus({preventScroll:true});
      progress?.cancel();
      progress = null;
      hovering = false;
      clearTimeout(cleanup);
      const previous = index;
      index = i;
      slides.forEach((slide,j) => {
        slide.classList.toggle('is-outgoing', j === previous);
        slide.classList.toggle('is-active', j === i);
        slide.inert = j !== i;
        if (j === i) slide.removeAttribute('aria-hidden');
        else slide.setAttribute('aria-hidden','true');
        pickers[j].setAttribute('aria-current', String(i === j));
        if (j !== i && j !== previous) retire(j);
      });
      // Do not rewind the outgoing film until the new image completely covers it.
      if (reduce.matches) retire(previous);
      else cleanup = setTimeout(() => retire(previous), dissolve + 80);
      if (manual) announce.textContent = pickers[i].getAttribute('aria-label');
      sync();
    }

    slides.forEach((slide,i) => {
      slide.setAttribute('role','group');
      slide.setAttribute('aria-roledescription',rtl?'شريحة':'slide');
      slide.setAttribute('aria-label',(i+1)+(rtl?' من ':' of ')+slides.length);
      const actions = slide.querySelector('.hero-actions');
      actions.addEventListener('pointerenter', e => {
        if (i === index && e.pointerType === 'mouse') hovering = true;
      });
      actions.addEventListener('pointerleave', () => {
        if (i === index && hovering) { hovering = false; sync(); }
      });
      const film = films[i];
      film.addEventListener('loadedmetadata', () => {
        film.playbackRate = Math.min(1, film.duration*1000 / (duration(film) + dissolve + 100));
        if (i === index) sync();
      });
      film.addEventListener('playing', () => {
        if (i === index) film.classList.add('showing');
      });
      film.addEventListener('error', () => film.classList.remove('showing'));
    });
    pickers.forEach((el,i) => { el.onclick = () => show(i); });
    hero.querySelector('[data-next]').onclick = () => show(target+1);
    hero.querySelector('[data-prev]').onclick = () => show(target-1);
    toggle.onclick = () => { automatic = !automatic; sync(); };
    arrows(hero, () => target, slides.length, show);
    swipe(hero, delta => show(target+delta));
    hero.addEventListener('focusout', () => queueMicrotask(sync));
    document.addEventListener('visibilitychange', sync);
    document.addEventListener('filmchange', sync);
    new MutationObserver(sync).observe(header, {attributes:true, attributeFilter:['class']});
    reduce.addEventListener('change', () => {
      if (reduce.matches) { automatic = false; sync(); }
    });
    new IntersectionObserver(([entry]) => {
      const visible = entry.intersectionRatio >= .18;
      if (seen !== visible) { seen = visible; sync(); }
    }, {threshold:[0,.18]}).observe(hero);
    sync();
  }

  function businesses(section) {
    const tabs=[...section.querySelectorAll('[role=tab]')];
    const panels=tabs.map(tab=>document.getElementById(tab.getAttribute('aria-controls')));
    let index=0;
    function select(n,focus=false){
      index=(n+tabs.length)%tabs.length;
      tabs.forEach((t,i)=>{
        t.setAttribute('aria-selected',String(i===index));
        t.tabIndex=i===index?0:-1;
        panels[i].hidden=i!==index;
      });
      if(focus)tabs[index].focus({preventScroll:true});
    }
    tabs.forEach((t,i)=>{t.onclick=()=>select(i)});
    arrows(section.querySelector('.tablist'),()=>index,tabs.length,i=>select(i,true),true);
    swipe(section.querySelector('.showcase'),delta=>select(index+delta));
  }

  function story(el){
    const cards=[...el.querySelectorAll('.scene')];
    const items=[...el.closest('.article').querySelectorAll('details')];
    let index=0;
    function select(n){
      index=(n+cards.length)%cards.length;
      cards.forEach((c,i)=>{
        c.classList.toggle('current',i===index);
        c.setAttribute('aria-hidden',String(i!==index));
        items[i].open=i===index;
      });
    }
    items.forEach((item,i)=>{
      item.addEventListener('toggle',()=>{
        if(item.open && i!==index)select(i);
      });
    });
    el.querySelector('[data-story-next]').onclick=()=>select(index+1);
    el.querySelector('[data-story-prev]').onclick=()=>select(index-1);
    arrows(el,()=>index,cards.length,select);
    swipe(el,delta=>select(index+delta));
  }

  function enquiry(form) {
    const draft = document.getElementById('draft');
    const output = document.getElementById('draft-output');
    const compose = document.getElementById('compose');
    const status = draft.querySelector('[role="status"]');
    const field = name => form.elements.namedItem(name);
    const value = name => field(name).value.trim();
    const message = field('message');
    let revision = 0;

    function discardPreview() {
      revision++;
      status.textContent = '';
      output.textContent = '';
      compose.removeAttribute('href');
      draft.hidden = true;
      form.hidden = false;
    }

    form.addEventListener('input', () => {
      if (!draft.hidden) discardPreview();
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!value('message')) message.value = '';
      if (!form.reportValidity()) return;
      const subject = 'AHBG — ' + value('topic');
      const signature = [value('name'), value('company'), value('email')].filter(Boolean);
      const body = [value('message'), '', ...signature].join('\n');
      const encode = text => encodeURIComponent(text.replace(/\r?\n/g, '\r\n'));
      // The visitor has to follow this link to open a mail application.
      compose.href = 'mailto:' + draft.dataset.to + '?subject=' + encode(subject) + '&body=' + encode(body);
      output.textContent = subject + '\n\n' + body;
      form.hidden = true;
      draft.hidden = false;
      draft.querySelector('h2').focus();
    });

    document.getElementById('copy').addEventListener('click', async () => {
      const request = ++revision;
      status.textContent = '';
      try {
        await navigator.clipboard.writeText(output.textContent);
        if (request === revision) status.textContent = draft.dataset.copied;
      } catch {
        if (request !== revision) return;
        const selection = window.getSelection();
        selection?.selectAllChildren(output);
        status.textContent = draft.dataset.fail;
      }
    });
    document.getElementById('edit').addEventListener('click', () => {
      discardPreview();
      field('name').focus();
    });
    discardPreview();
  }

  navigation();
  document.querySelectorAll('#film-dialog').forEach(cinema);
  document.querySelectorAll('.story').forEach(story);
  document.querySelectorAll('#focus').forEach(businesses);
  const hero = document.querySelector('.hero');
  if (hero) carousel(hero);
  const form = document.getElementById('inquiry');
  if (form) enquiry(form);
})();
