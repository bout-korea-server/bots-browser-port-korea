export function createDebugMenuController({ isEnabled = () => true, onOpenChange = null, onCheatsChange = null, onAdjust = null } = {}) {
  let open = false;
  const cheats = { infiniteHp: false, oneHitKill: false };
  let netMetrics = null;

  function setOpen(next) {
    const target = Boolean(next);
    if (target && !isEnabled()) return false;
    if (open === target) return open;
    open = target;
    onOpenChange?.(open);
    return open;
  }

  function getCheats() {
    if (!isEnabled()) return { infiniteHp: false, oneHitKill: false };
    return { infiniteHp: cheats.infiniteHp, oneHitKill: cheats.oneHitKill };
  }

  function setCheat(key, value) {
    if (key !== 'infiniteHp' && key !== 'oneHitKill') throw Error(`Unknown debug cheat: ${key}`);
    if (!isEnabled()) return { infiniteHp: false, oneHitKill: false };
    cheats[key] = Boolean(value);
    const snapshot = getCheats();
    onCheatsChange?.(snapshot);
    return snapshot;
  }

  function syncCheats(next = {}) {
    cheats.infiniteHp = Boolean(next?.infiniteHp);
    cheats.oneHitKill = Boolean(next?.oneHitKill);
    return getCheats();
  }

  function resetCheats() {
    cheats.infiniteHp = false;
    cheats.oneHitKill = false;
    return { infiniteHp: false, oneHitKill: false };
  }

  function handleKeyDown(event) {
    if (!isEnabled()) return false;
    if (!event || event.key !== 'F2' || event.ctrlKey || event.altKey || event.metaKey) return false;
    event.preventDefault?.();
    if(!event.repeat)setOpen(!open);
    return true;
  }

  async function adjust(op, value) {
    const numeric = Math.trunc(Number(value));
    if (!Number.isFinite(numeric)) throw Error('Enter a valid integer value.');
    return onAdjust?.(op, numeric);
  }

  return {
    isOpen: () => open,
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: (force) => setOpen(force === undefined ? !open : force),
    getCheats,
    setCheat,
    syncCheats,
    resetCheats,
    setNetMetrics: (metrics) => { netMetrics = metrics ?? null; },
    getNetMetrics: () => netMetrics,
    handleKeyDown,
    adjust,
  };
}
