interface HelpView {
  readonly button: HTMLButtonElement;
  readonly panel: HTMLElement;
  pinned: boolean;
  anchorTop: number;
  anchorLeft: number;
}

export function createHelpPopovers() {
  if (typeof HTMLElement.prototype.showPopover !== "function") {
    return { dismiss(): void {}, register(_root: ParentNode): void {} };
  }

  let active: HelpView | null = null;
  let closeTimer: number | undefined;
  const registered = new WeakSet<HTMLButtonElement>();

  function cancelClose(): void {
    window.clearTimeout(closeTimer);
    closeTimer = undefined;
  }

  function dismiss(): void {
    cancelClose();
    const view = active;
    active = null;
    if (!view) return;
    view.pinned = false;
    view.button.setAttribute("aria-expanded", "false");
    if (view.panel.matches(":popover-open")) view.panel.hidePopover();
  }

  function open(view: HelpView, pinned = false): void {
    cancelClose();
    if (active === view) {
      view.pinned ||= pinned;
      return;
    }
    dismiss();
    active = view;
    view.pinned = pinned;
    view.panel.showPopover();
    view.button.setAttribute("aria-expanded", "true");
    const anchor = view.button.getBoundingClientRect();
    const panel = view.panel.getBoundingClientRect();
    const inset = 12;
    const gap = 8;
    const left = Math.max(inset, Math.min(anchor.left, document.documentElement.clientWidth - panel.width - inset));
    const below = anchor.bottom + gap;
    const top = below + panel.height <= window.innerHeight - inset
      ? below : Math.max(inset, anchor.top - panel.height - gap);
    view.panel.style.left = `${left}px`;
    view.panel.style.top = `${top}px`;
    view.anchorTop = anchor.top;
    view.anchorLeft = anchor.left;
  }

  function scheduleClose(view: HelpView): void {
    cancelClose();
    closeTimer = window.setTimeout(() => {
      if (active === view && !view.pinned
        && !view.button.matches(":hover, :focus-visible") && !view.panel.matches(":hover")) dismiss();
    }, 150);
  }

  function register(root: ParentNode): void {
    for (const button of root.querySelectorAll<HTMLButtonElement>("button[data-help]")) {
      if (registered.has(button)) continue;
      const panel = document.getElementById(button.dataset.help ?? "");
      if (!panel) throw new Error(`Missing help panel: ${button.dataset.help}`);
      registered.add(button);
      const view: HelpView = { button, panel, pinned: false, anchorTop: 0, anchorLeft: 0 };
      panel.popover = "manual";
      panel.classList.add("help-popover");
      panel.setAttribute("role", "tooltip");
      button.setAttribute("aria-controls", panel.id);
      button.setAttribute("aria-describedby", panel.id);
      button.setAttribute("aria-expanded", "false");
      button.hidden = false;
      button.addEventListener("pointerenter", (event) => {
        if (event.pointerType === "mouse") open(view);
      });
      button.addEventListener("pointerleave", () => { scheduleClose(view); });
      button.addEventListener("focus", () => {
        if (button.matches(":focus-visible")) open(view);
      });
      button.addEventListener("blur", () => { scheduleClose(view); });
      button.addEventListener("click", () => {
        if (active === view && view.pinned) dismiss();
        else open(view, true);
      });
      panel.addEventListener("pointerenter", cancelClose);
      panel.addEventListener("pointerleave", () => { scheduleClose(view); });
      panel.addEventListener("toggle", () => {
        if (active === view && !panel.matches(":popover-open")) dismiss();
      });
    }
  }

  register(document);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && active) {
      event.preventDefault();
      dismiss();
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (active && event.target instanceof Node
      && !active.button.contains(event.target) && !active.panel.contains(event.target)) dismiss();
  });
  document.addEventListener("focusin", (event) => {
    if (active && event.target instanceof Node
      && !active.button.contains(event.target) && !active.panel.contains(event.target)) dismiss();
  });
  document.addEventListener("scroll", (event) => {
    if (!active || (event.target instanceof Node && active.panel.contains(event.target))) return;
    const anchor = active.button.getBoundingClientRect();
    if (anchor.top !== active.anchorTop || anchor.left !== active.anchorLeft) dismiss();
  }, true);
  window.addEventListener("resize", dismiss);

  return { dismiss, register };
}
