/* Mejora progresiva: páginas y contenido legibles sin JavaScript. */
(() => {
  const config = window.colegioContent;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  document.querySelectorAll('[data-year]').forEach(el => { el.textContent = new Date().getFullYear(); });

  const menu = document.getElementById('nav');
  const menuButton = document.querySelector('.menu-toggle');
  const navGroups = [...document.querySelectorAll('[data-nav-group]')];
  const mobileNav = matchMedia('(max-width: 1040px)');
  const touchNav = matchMedia('(hover: none)');
  const submenuAnimations = new WeakMap();
  const setSubmenu = (group, open) => {
    const trigger = group.querySelector('.nav-parent > a');
    const panel = group.querySelector('.nav-submenu');
    const previous = submenuAnimations.get(panel);
    if (trigger.getAttribute('aria-expanded') === String(open) && !previous) return;
    const startHeight = panel.hidden ? 0 : panel.getBoundingClientRect().height;
    const startOpacity = panel.hidden ? 0 : Number.parseFloat(getComputedStyle(panel).opacity);
    previous?.cancel();
    submenuAnimations.delete(panel);
    trigger.setAttribute('aria-expanded', String(open));
    panel.inert = !open;
    if (open) panel.hidden = false;
    if (motion.matches || !panel.animate) {
      panel.hidden = !open;
      panel.classList.remove('is-animating');
      return;
    }
    panel.classList.add('is-animating');
    const endHeight = open ? panel.scrollHeight : 0;
    const animation = panel.animate([
      {height: startHeight + 'px', opacity: startOpacity},
      {height: endHeight + 'px', opacity: open ? 1 : 0}
    ], {duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)'});
    submenuAnimations.set(panel, animation);
    animation.onfinish = () => {
      if (submenuAnimations.get(panel) !== animation) return;
      panel.hidden = !open;
      panel.classList.remove('is-animating');
      submenuAnimations.delete(panel);
    };
  };
  const closeSubmenus = except => navGroups.forEach(group => {
    if (group !== except) setSubmenu(group, false);
  });
  document.querySelector('.site-header')?.classList.add('navigation-ready');
  let suppressFocusOpen = false;
  navGroups.forEach(group => {
    const trigger = group.querySelector('.nav-parent > a');
    const panel = group.querySelector('.nav-submenu');
    trigger.setAttribute('aria-controls', panel.id);
    trigger.setAttribute('aria-expanded', 'false');
    group.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch' || mobileNav.matches || touchNav.matches) return;
      closeSubmenus(group);
      setSubmenu(group, true);
    });
    group.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'touch' && !mobileNav.matches && !touchNav.matches) setSubmenu(group, false);
    });
    group.addEventListener('focusin', () => {
      if (suppressFocusOpen || mobileNav.matches || touchNav.matches) return;
      closeSubmenus(group);
      setSubmenu(group, true);
    });
    group.addEventListener('focusout', event => {
      if (!group.contains(event.relatedTarget) && !mobileNav.matches && !touchNav.matches) setSubmenu(group, false);
    });
    trigger.addEventListener('click', event => {
      if (!mobileNav.matches && !touchNav.matches) return;
      event.preventDefault();
      const open = trigger.getAttribute('aria-expanded') !== 'true';
      closeSubmenus(group);
      setSubmenu(group, open);
    });
  });
  let menuAnimation = null;
  const setMenu = open => {
    if (!menu || !menuButton) return;
    const startHeight = menu.getBoundingClientRect().height;
    menuAnimation?.cancel();
    menuAnimation = null;
    menuButton.setAttribute('aria-expanded', String(open));
    menu.inert = !open && matchMedia('(max-width: 1040px)').matches;
    if (open) menu.classList.add('open');
    if (motion.matches || !menu.animate || !matchMedia('(max-width: 1040px)').matches) {
      menu.classList.toggle('open', open);
      menu.classList.remove('is-animating');
      menu.inert = false;
      return;
    }
    menu.classList.add('is-animating');
    const maxHeight = Number.parseFloat(getComputedStyle(menu).maxHeight);
    const endHeight = open ? Math.min(menu.scrollHeight, maxHeight || Infinity) : 0;
    const animation = menu.animate([{height:startHeight+'px'}, {height:endHeight+'px'}],
      {duration:260, easing:'cubic-bezier(.22, 1, .36, 1)'});
    menuAnimation = animation;
    animation.onfinish = () => {
      if (menuAnimation !== animation) return;
      menu.classList.toggle('open', open);
      menu.classList.remove('is-animating');
      menuAnimation = null;
    };
  };
  const closeMenu = () => {
    closeSubmenus();
    if (menuButton?.getAttribute('aria-expanded') === 'true') setMenu(false);
  };
  menuButton?.addEventListener('click', () => {
    const open = menuButton.getAttribute('aria-expanded') !== 'true';
    if (!open) closeSubmenus();
    setMenu(open);
  });
  menu?.querySelectorAll('a').forEach(link => link.addEventListener('click', event => {
    if (!event.defaultPrevented) closeMenu();
  }));
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const open = navGroups.find(group => group.querySelector('.nav-parent > a').getAttribute('aria-expanded') === 'true');
    if (open) {
      suppressFocusOpen = true;
      closeSubmenus();
      open.querySelector('.nav-parent > a').focus();
      queueMicrotask(() => { suppressFocusOpen = false; });
      return;
    }
    if (menu?.classList.contains('open')) { closeMenu(); menuButton.focus(); }
  });
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.site-header')) closeMenu();
  });
  document.addEventListener('focusin', event => {
    if (!event.target.closest('.site-header')) closeSubmenus();
  });
  matchMedia('(min-width: 1041px)').addEventListener('change', closeMenu);

  const disclosures = [...document.querySelectorAll('[data-disclosure]')];
  let printState = null;
  const summary = detail => detail.querySelector('summary');
  const detailAnimations = new WeakMap();
  const sync = detail => summary(detail).setAttribute('aria-expanded', String(detail.dataset.expanded !== undefined));
  const setDetail = (detail, open, animate = true) => {
    const previous = detailAnimations.get(detail);
    const startHeight = detail.getBoundingClientRect().height;
    previous?.cancel();
    detailAnimations.delete(detail);
    if (open) {
      detail.open = true;
      detail.dataset.expanded = '';
    } else {
      delete detail.dataset.expanded;
      detail.querySelector('.disclosure-panel').inert = true;
    }
    sync(detail);
    if (!animate || motion.matches || !detail.animate) {
      detail.open = open;
      detail.querySelector('.disclosure-panel').inert = !open;
      detail.classList.remove('is-animating');
      return;
    }
    if (open) detail.querySelector('.disclosure-panel').inert = false;
    const endHeight = open ? detail.scrollHeight : summary(detail).getBoundingClientRect().height;
    detail.classList.add('is-animating');
    const animation = detail.animate([{height:startHeight+'px'}, {height:endHeight+'px'}],
      {duration:260, easing:'cubic-bezier(.22, 1, .36, 1)'});
    detailAnimations.set(detail, animation);
    animation.onfinish = () => {
      if (detailAnimations.get(detail) !== animation) return;
      detail.open = open;
      detail.classList.remove('is-animating');
      detailAnimations.delete(detail);
    };
  };
  const openDetail = (detail, animate = false) => {
    detail.closest('[data-accordion]').querySelectorAll('[data-disclosure]').forEach(other => {
      if (other !== detail && other.dataset.expanded !== undefined) setDetail(other, false, animate);
    });
    setDetail(detail, true, animate);
  };
  disclosures.forEach(detail => {
    detail.removeAttribute('name');
    if (detail.open) detail.dataset.expanded = '';
    sync(detail);
    summary(detail).addEventListener('click', event => {
      event.preventDefault();
      const top = summary(detail).getBoundingClientRect().top;
      if (detail.dataset.expanded !== undefined) {
        setDetail(detail, false);
        if (location.hash === '#'+detail.id) history.replaceState(null, '', location.pathname+location.search);
      } else {
        openDetail(detail, true);
        history.replaceState(null, '', '#'+detail.id);
        // Cerrar una lista extensa anterior puede mover el título fuera de la vista.
        if (top >= 0 && summary(detail).getBoundingClientRect().top < 0) {
          summary(detail).scrollIntoView({block:'start', behavior:motion.matches?'instant':'smooth'});
        }
      }
    });
    detail.addEventListener('toggle', () => {
      if (printState) return;
      sync(detail);
    });
  });

  function resolveFragment() {
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    if (!id) return;
    const isHome = location.pathname === config?.basePath || location.pathname === config?.basePath+'index.html';
    if (isHome && config?.legacy[id]) {
      location.replace(config.basePath+config.legacy[id]);
      return;
    }
    const target = document.getElementById(id);
    const detail = target?.closest('[data-disclosure]');
    if (detail) {
      openDetail(detail);
      requestAnimationFrame(() => summary(detail).scrollIntoView({block:'start', behavior:'instant'}));
    }
  }
  resolveFragment();
  window.addEventListener('hashchange', resolveFragment);
  // Un enlace al panel ya indicado en la URL también debe volver a abrirlo.
  document.querySelectorAll('a[href^="#"]').forEach(link => link.addEventListener('click', () => {
    if (link.hash === location.hash) resolveFragment();
  }));

  window.addEventListener('beforeprint', () => {
    printState = disclosures.map(detail => ({detail, open:detail.dataset.expanded !== undefined}));
    disclosures.forEach(detail => {
      detailAnimations.get(detail)?.cancel();
      detailAnimations.delete(detail);
      detail.classList.remove('is-animating');
      detail.open = true;
    });
  });
  window.addEventListener('afterprint', () => {
    printState?.forEach(({detail}) => { detail.open = false; });
    printState?.forEach(({detail, open}) => {
      detail.open = open;
      if (open) detail.dataset.expanded = '';
      else delete detail.dataset.expanded;
      detail.querySelector('.disclosure-panel').inert = !open;
      sync(detail);
    });
    printState = null;
  });

  const form = document.getElementById('admission-contact-form');
  if (!form) return;
  form.hidden = false;
  const review = document.getElementById('admission-contact-review');
  const preview = document.getElementById('admission-contact-preview');
  const whatsapp = document.getElementById('admission-contact-whatsapp');
  const consent = document.getElementById('admission-consent');
  const send = document.getElementById('admission-send');
  const receipt = document.getElementById('admission-receipt');
  let requestId;
  const resetReview = () => {
    review.hidden = true;
    whatsapp.removeAttribute('href');
    if (send) {
      requestId = null;
      send.disabled = true;
      consent.checked = false;
      receipt.textContent = '';
    }
    ['name','phone','message'].forEach(key => form.elements.namedItem(key).setCustomValidity(''));
  };
  form.addEventListener('input', resetReview);
  form.addEventListener('change', resetReview);
  form.addEventListener('reset', resetReview);
  if (send) {
    consent.addEventListener('change', () => { send.disabled = !consent.checked; });
    send.addEventListener('click', async () => {
      if (send.disabled || !consent.checked || !form.reportValidity()) return;
      requestId ??= crypto.randomUUID();
      const input = Object.fromEntries(new FormData(form));
      send.disabled = true;
      consent.disabled = true;
      form.inert = true;
      receipt.textContent = 'Enviando su consulta…';
      try {
        const response = await fetch('/api/admissions', {
          method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({...input,id:requestId,consent:true}), signal:AbortSignal.timeout(15000)
        });
        if (!response.ok) {
          if (response.status === 429) throw Error('Ha enviado varias consultas. Espere un minuto o utilice WhatsApp.');
          const details = await response.json();
          throw Error(details.error || 'Revise los campos e inténtelo nuevamente.');
        }
        const result = await response.json();
        if (result.id !== requestId) throw Error('No se pudo confirmar la recepción. Puede volver a intentar.');
        form.reset();
        receipt.textContent = 'El colegio recibió su consulta. Su referencia es '+result.id+'.';
        receipt.focus();
      } catch (error) {
        receipt.textContent = error instanceof TypeError || error.name==='TimeoutError'
          ? 'No se pudo confirmar el envío. Vuelva a intentar con los mismos datos.' : error.message;
      } finally {
        form.inert = false;
        consent.disabled = false;
        send.disabled = !consent.checked;
      }
    });
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const fields = new FormData(form);
    const value = key => String(fields.get(key) ?? '').trim();
    for (const key of ['name','phone','message']) {
      if (!value(key)) {
        form.elements.namedItem(key).setCustomValidity('Complete este campo con información, no solo espacios.');
        form.reportValidity();
        return;
      }
    }
    const text = ['Hola, quisiera información sobre admisiones del Colegio Nuevo Mundo.',
      'Nombre: '+value('name'), 'Consulta como: '+value('role'), 'Teléfono: '+value('phone'),
      value('email') ? 'Correo: '+value('email') : '', 'Nivel de interés: '+value('level'),
      'Comentario o consulta: '+value('message')].filter(Boolean).join('\n');
    preview.textContent = text;
    whatsapp.href = 'https://wa.me/'+form.dataset.whatsapp+'?text='+encodeURIComponent(text);
    review.hidden = false;
    document.getElementById('review-status').textContent = 'Consulta preparada para revisar. No se ha enviado ningún mensaje.';
    review.scrollIntoView({block:'nearest', behavior:motion.matches?'instant':'smooth'});
  });
})();
