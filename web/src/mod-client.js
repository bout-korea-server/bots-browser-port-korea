/**
 * Browser-side Module / Mod UI Bridge.
 * Renders safe UI slots outside the native 800x600 canvas (footer buttons,
 * upgrade modal, and optional external module overlays).
 */

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'dataset' && typeof v === 'object') {
      Object.assign(node.dataset, v);
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else {
      node[k] = v;
    }
  }
  for (const child of children) {
    if (child !== null && child !== undefined) node.append(child);
  }
  return node;
}

export function createModClient({
  footerSlot = null,
  overlayRoot = null,
  getNetConfig = () => null,
  getState = () => null,
  getScreen = () => 'login',
  getSessionToken = () => null,
  onGuestStarted = () => {},
  onGuestUpgraded = () => {},
  onNotice = () => {},
} = {}) {
  const loadedExternalScripts = new Set();
  const externalFooterButtons = [];
  let activeModalKeyHandler = null;
  let guestStartBusy = false;

  function closeModal() {
    if (!overlayRoot) return;
    if (activeModalKeyHandler) {
      document.removeEventListener('keydown', activeModalKeyHandler);
      activeModalKeyHandler = null;
    }
    overlayRoot.replaceChildren();
    overlayRoot.hidden = true;
  }

  function showDialog({ title, bodyNode, onClose = null }) {
    if (!overlayRoot) return;
    closeModal();
    const close = () => {
      closeModal();
      if (typeof onClose === 'function') onClose();
    };
    const card = el('div', {
      className: 'mod-modal-card',
      role: 'dialog',
      tabIndex: -1,
    }, [
      el('div', { className: 'mod-modal-header' }, [
        el('h2', { textContent: title }),
        el('button', {
          type: 'button',
          className: 'mod-modal-close',
          textContent: '×',
          onclick: close,
        }),
      ]),
      el('div', { className: 'mod-modal-body' }, [bodyNode]),
    ]);
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', title);

    const backdrop = el('div', {
      className: 'mod-modal-backdrop',
      onclick: (event) => {
        if (event.target === backdrop) close();
      },
    }, [card]);

    activeModalKeyHandler = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener('keydown', activeModalKeyHandler);

    overlayRoot.replaceChildren(backdrop);
    overlayRoot.hidden = false;
    return { close };
  }

  async function startGuestSession() {
    if (guestStartBusy) return;
    guestStartBusy = true;
    const btn = document.getElementById('guest-play-btn');
    if (btn) btn.disabled = true;
    try {
      const response = await fetch('/api/mods/guest-play/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw Error(data.error || 'Could not start guest session.');
      }
      await onGuestStarted(data);
    } catch (err) {
      showDialog({
        title: 'Guest Play Unavailable',
        bodyNode: el('div', { className: 'mod-modal-stack' }, [
          el('p', { className: 'mod-modal-text', textContent: err?.message || 'Could not start guest session.' }),
          el('div', { className: 'mod-modal-actions' }, [
            el('button', { type: 'button', className: 'mod-btn-primary', textContent: 'OK', onclick: closeModal }),
          ]),
        ]),
      });
    } finally {
      guestStartBusy = false;
      if (btn) btn.disabled = false;
    }
  }

  function openGuestUpgradeModal({ reason = '' } = {}) {
    const currentState = getState();
    const char = currentState?.game?.character;
    const statusMsg = el('p', { className: 'mod-modal-status', textContent: '' });
    statusMsg.setAttribute('role', 'status');

    const usernameInput = el('input', {
      type: 'text',
      name: 'username',
      required: true,
      minLength: 3,
      maxLength: 20,
      pattern: '[A-Za-z0-9_]{3,20}',
      autocomplete: 'username',
      placeholder: 'Choose a permanent username',
    });
    const passwordInput = el('input', {
      type: 'password',
      name: 'password',
      required: true,
      minLength: 3,
      maxLength: 32,
      autocomplete: 'new-password',
      placeholder: '3–32 characters',
    });
    const confirmInput = el('input', {
      type: 'password',
      name: 'confirm',
      required: true,
      minLength: 3,
      maxLength: 32,
      autocomplete: 'new-password',
      placeholder: 'Repeat password',
    });
    const emailInput = el('input', {
      type: 'email',
      name: 'email',
      maxLength: 40,
      autocomplete: 'email',
      placeholder: 'Optional email',
    });
    const submitBtn = el('button', {
      type: 'submit',
      className: 'mod-btn-primary',
      textContent: 'Save Account & Keep Progress',
    });
    const cancelBtn = el('button', {
      type: 'button',
      className: 'mod-btn-secondary',
      textContent: 'Keep Playing as Guest',
      onclick: closeModal,
    });

    const summaryText = char
      ? `Your bot "${char.name}" (Lv. ${char.level ?? 1}, ${Number(char.gigas ?? 0).toLocaleString()} Gigas) and all items will be kept.`
      : 'Your guest session will be upgraded into a permanent account with all progress kept.';

    const children = [];
    if (reason) {
      children.push(el('div', { className: 'mod-modal-banner', textContent: reason }));
    }
    children.push(el('p', { className: 'mod-modal-text', textContent: summaryText }));

    const form = el('form', {
      className: 'mod-modal-form',
      onsubmit: async (event) => {
        event.preventDefault();
        statusMsg.className = 'mod-modal-status';
        const username = usernameInput.value.trim();
        const password = passwordInput.value;
        const confirm = confirmInput.value;
        const email = emailInput.value.trim();
        if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
          statusMsg.className = 'mod-modal-status is-err';
          statusMsg.textContent = 'Username must be 3–20 characters using letters, numbers, or underscore.';
          return;
        }
        if (password.length < 3 || password.length > 32) {
          statusMsg.className = 'mod-modal-status is-err';
          statusMsg.textContent = 'Password must be 3–32 characters.';
          return;
        }
        if (password !== confirm) {
          statusMsg.className = 'mod-modal-status is-err';
          statusMsg.textContent = 'Passwords do not match.';
          return;
        }
        submitBtn.disabled = true;
        cancelBtn.disabled = true;
        statusMsg.textContent = 'Saving your account…';
        try {
          const headers = { 'Content-Type': 'application/json' };
          const token = getSessionToken();
          if (token) headers['x-bots-session'] = token;
          const response = await fetch('/api/mods/guest-play/upgrade', {
            method: 'POST',
            headers,
            body: JSON.stringify({ username, password, email }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            throw Error(data.error || 'Could not upgrade account.');
          }
          closeModal();
          await onGuestUpgraded(data);
          onNotice(`Account saved as ${data.username}! All features are now unlocked.`);
        } catch (err) {
          statusMsg.className = 'mod-modal-status is-err';
          statusMsg.textContent = err?.message || 'Could not upgrade account.';
        } finally {
          submitBtn.disabled = false;
          cancelBtn.disabled = false;
        }
      },
    }, [
      el('label', { className: 'mod-modal-field' }, [el('span', { textContent: 'Username' }), usernameInput]),
      el('label', { className: 'mod-modal-field' }, [el('span', { textContent: 'Password' }), passwordInput]),
      el('label', { className: 'mod-modal-field' }, [el('span', { textContent: 'Confirm Password' }), confirmInput]),
      el('label', { className: 'mod-modal-field' }, [el('span', { textContent: 'Email (optional)' }), emailInput]),
      statusMsg,
      el('div', { className: 'mod-modal-actions' }, [cancelBtn, submitBtn]),
    ]);

    children.push(form);
    showDialog({
      title: 'Save Guest Account',
      bodyNode: el('div', { className: 'mod-modal-stack' }, children),
    });
    usernameInput.focus?.();
  }

  function handleClientError(error) {
    if (error?.code === 'GUEST_RESTRICTED') {
      openGuestUpgradeModal({ reason: error.message });
      return true;
    }
    return false;
  }

  function createPublicApi(moduleId) {
    return {
      moduleId,
      getState,
      getScreen,
      getNetConfig,
      openModal({ title, message, bodyNode = null }) {
        const content = bodyNode ?? el('div', { className: 'mod-modal-stack' }, [
          el('p', { className: 'mod-modal-text', textContent: String(message ?? '') }),
          el('div', { className: 'mod-modal-actions' }, [
            el('button', { type: 'button', className: 'mod-btn-primary', textContent: 'OK', onclick: closeModal }),
          ]),
        ]);
        return showDialog({ title: String(title ?? moduleId), bodyNode: content });
      },
      registerFooterButton({ id, label, onClick, when = null }) {
        if (!id || !label || typeof onClick !== 'function') return;
        if (externalFooterButtons.some((b) => b.moduleId === moduleId && b.id === id)) return;
        externalFooterButtons.push({ moduleId, id, label, onClick, when });
        sync();
      },
      registerOverlay(node) {
        if (!overlayRoot || !node) return;
        overlayRoot.append(node);
        overlayRoot.hidden = false;
      },
      async fetchModApi(subpath, { method = 'GET', body = undefined } = {}) {
        const clean = String(subpath ?? '').replace(/^\/+/, '');
        const headers = {};
        const token = getSessionToken();
        if (token) headers['x-bots-session'] = token;
        const init = { method, headers };
        if (body !== undefined && method !== 'GET' && method !== 'HEAD') {
          headers['Content-Type'] = 'application/json';
          init.body = JSON.stringify(body);
        }
        const res = await fetch(`/api/mods/${moduleId}/${clean}`, init);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw Error(data.error || 'Module request failed');
        return data;
      },
    };
  }

  function loadExternalScripts() {
    const modules = getNetConfig()?.modules;
    if (!modules || typeof modules !== 'object') return;
    for (const [id, info] of Object.entries(modules)) {
      if (!info?.enabled || !info.clientScript || loadedExternalScripts.has(id)) continue;
      loadedExternalScripts.add(id);
      import(info.clientScript)
        .then((mod) => mod?.init?.(createPublicApi(id)))
        .catch(() => {});
    }
  }

  function sync() {
    loadExternalScripts();
    if (!footerSlot) return;
    const netCfg = getNetConfig();
    const curState = getState();
    const curScreen = getScreen();
    const nodes = [];

    const guestMod = netCfg?.modules?.['guest-play'];
    if (curScreen === 'login' && guestMod?.enabled) {
      nodes.push(el('button', {
        id: 'guest-play-btn',
        type: 'button',
        className: 'mod-footer-btn mod-guest-btn',
        textContent: 'Play as Guest',
        onclick: () => { void startGuestSession(); },
      }));
    } else if (curState?.isGuest) {
      nodes.push(el('button', {
        id: 'guest-upgrade-btn',
        type: 'button',
        className: 'mod-footer-btn mod-guest-upgrade-btn',
        textContent: 'Guest · Save Account',
        onclick: () => openGuestUpgradeModal(),
      }));
    }

    for (const btn of externalFooterButtons) {
      if (typeof btn.when === 'function' && !btn.when({ screen: curScreen, state: curState })) continue;
      nodes.push(el('button', {
        id: `mod-btn-${btn.moduleId}-${btn.id}`,
        type: 'button',
        className: 'mod-footer-btn',
        textContent: btn.label,
        onclick: btn.onClick,
      }));
    }

    footerSlot.replaceChildren(...nodes);
  }

  return {
    sync,
    openGuestUpgradeModal,
    handleClientError,
    closeModal,
  };
}
