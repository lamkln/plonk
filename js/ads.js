/** Simulated rewarded ads. Original fake products, no real network, no trackers. */

const CREATIVES = [
  {
    id: "harbour",
    value: "premium",
    title: "Harbour Biscuits",
    line: "A quiet biscuit for a loud afternoon.",
    legal: "Not a real advertisement. No product is for sale.",
    tone: "warm",
  },
  {
    id: "nightbus",
    value: "premium",
    title: "Night Bus Soap",
    line: "Washes off the day. Leaves the window open.",
    legal: "Not a real advertisement. No product is for sale.",
    tone: "cool",
  },
  {
    id: "chairco",
    value: "standard",
    title: "Chair Co.",
    line: "It is a chair. You sit on it.",
    legal: "Not a real advertisement. No product is for sale.",
    tone: "ink",
  },
  {
    id: "localfm",
    value: "cheap",
    title: "Local FM",
    line: "Traffic, weather, and a song you already know.",
    legal: "Not a real advertisement. No product is for sale.",
    tone: "ink",
  },
  {
    id: "paperclips",
    value: "cheap",
    title: "One Hundred Paperclips",
    line: "They hold paper. Sometimes they hold more paper.",
    legal: "Not a real advertisement. No product is for sale.",
    tone: "warm",
  },
  {
    id: "mud",
    value: "standard",
    title: "Mud & Co.",
    line: "Clay for people who already have enough mugs.",
    legal: "Not a real advertisement. No product is for sale.",
    tone: "warm",
  },
];

export function pickCreative(ad) {
  const tier = ad?.id || "standard";
  const pool = CREATIVES.filter((c) => c.value === tier);
  const list = pool.length ? pool : CREATIVES;
  return list[Math.floor(Math.random() * list.length)];
}

export function adDuration(ad) {
  return ad?.seconds || 8;
}

/**
 * Play a full-screen simulated ad. Resolves when finished (or skipped, if allowed).
 * Cheap ads may be skipped after 3s; premium ads may not.
 */
export function playRewardedAd({ host, ad, muted, onTick }) {
  const creative = pickCreative(ad);
  const duration = adDuration(ad);
  const canSkipAt = ad?.id === "premium" ? duration : Math.min(3, duration);
  const root = document.createElement("div");
  root.className = "ad-overlay";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Simulated advertisement");
  root.innerHTML = `
    <div class="ad-card tone-${creative.tone}">
      <p class="ad-kicker">Simulated ad · nothing is for sale</p>
      <h2 class="ad-title">${escapeHtml(creative.title)}</h2>
      <p class="ad-line">${escapeHtml(creative.line)}</p>
      <div class="ad-bar" aria-hidden="true"><i></i></div>
      <div class="ad-footer">
        <span class="ad-legal">${escapeHtml(creative.legal)}</span>
        <button type="button" class="ad-skip" hidden>Skip</button>
      </div>
    </div>
  `;
  host.appendChild(root);
  const bar = root.querySelector(".ad-bar > i");
  const skip = root.querySelector(".ad-skip");
  let elapsed = 0;
  let closed = false;

  return new Promise((resolve) => {
    const close = (skipped) => {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      root.classList.add("is-out");
      setTimeout(() => root.remove(), 180);
      resolve({ skipped, creative, duration, elapsed });
    };
    skip.addEventListener("click", () => close(true));
    const timer = setInterval(() => {
      elapsed += 0.1;
      const t = Math.min(1, elapsed / duration);
      bar.style.transform = `scaleX(${t})`;
      if (onTick) onTick(t);
      if (elapsed >= canSkipAt) skip.hidden = false;
      if (elapsed >= duration) close(false);
    }, 100);
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}
