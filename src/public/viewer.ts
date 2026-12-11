import { japanDate } from "./catalog.ts";
import type { Edition } from "./catalog.ts";
import { getLocale, isLocale, rememberLocale } from "./locale.ts";
import { messages } from "./messages.ts";
import { readCatalog } from "./read-catalog.ts";

type Status = "loading" | "empty" | "error";
const japanHour = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Tokyo",
  hour: "numeric",
  hourCycle: "h23",
});

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function setText(id: string, value: string) {
  element(id).textContent = value;
}

function updateWallpaper(edition: Edition, index: number) {
  let seed = 300 + index * 7919;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const maxStars = Math.max(1, ...edition.repos.map((repo) => repo.starsToday));
  const heat = Math.sqrt(edition.repos[index].starsToday / maxStars);
  const place = (
    id: string,
    x: number,
    y: number,
    size: number,
    opacity: number,
  ) => {
    Object.assign(element(id).style, {
      left: x + "%",
      top: y + "%",
      width: size + "vmax",
      height: size + "vmax",
      opacity,
    });
  };
  place(
    "blob-1",
    5 + random() * 25,
    5 + random() * 30,
    48 + random() * 12,
    0.9,
  );
  place(
    "blob-2",
    50 + random() * 25,
    45 + random() * 25,
    50 + random() * 12,
    0.9,
  );
  place(
    "blob-3",
    45 + random() * 30,
    random() * 25,
    26 + 26 * heat,
    0.35 + 0.55 * heat,
  );
  place(
    "blob-4",
    random() * 30,
    50 + random() * 25,
    18 + 22 * heat,
    0.25 + 0.5 * heat,
  );
}

export async function mountViewer(
  fetchFn: typeof fetch = fetch,
  now = () => new Date(),
) {
  const app = element("S-02");
  const dates = element("dates");
  const card = element("card");
  const previous = element<HTMLButtonElement>("previous");
  const next = element<HTMLButtonElement>("next");
  const github = element<HTMLAnchorElement>("github");
  const statusSection = element("status");
  const retry = element<HTMLButtonElement>("retry");
  const notice = element("notice");
  const announcements = element("announcement");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let editions: Edition[] = [];
  let editionIndex = 0;
  let repoIndex = 0;
  let locale = getLocale(navigator.language);
  let showOriginal = false;
  let currentStatus: Status = "loading";
  const languageButtons =
    app.querySelectorAll<HTMLButtonElement>("[data-language]");
  const originalButton = element<HTMLButtonElement>("original");

  function renderCopy() {
    const copy = messages[locale];
    document.documentElement.lang = locale;
    document.title = copy.title;
    app.querySelectorAll<HTMLElement>("[data-copy]").forEach((node) => {
      const key = node.dataset.copy as keyof typeof copy;
      node.textContent = copy[key];
    });
    element("languages").setAttribute("aria-label", copy.language);
    element("pager").setAttribute("aria-label", copy.browse);
    languageButtons.forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.language === locale),
      );
    });
    notice.textContent = copy.stale;
  }

  function renderStatus(status: Status) {
    currentStatus = status;
    app.setAttribute("aria-busy", String(status === "loading"));
    for (const id of ["card", "dates", "date-label", "position", "pager"]) {
      element(id).hidden = true;
    }
    notice.hidden = true;
    statusSection.hidden = false;
    const copy = messages[locale];
    const title = copy[status];
    const detail = copy[`${status}Detail`];
    setText("status-title", title);
    setText("status-text", detail);
    element("loading").hidden = status !== "loading";
    element("status-mark").hidden = status === "loading";
    setText("status-mark", status === "empty" ? "↻" : "!");
    retry.hidden = status !== "error";
    announcements.textContent = title;
  }

  function renderDates() {
    const options: Intl.DateTimeFormatOptions = {
      timeZone: "Asia/Tokyo",
      month: "short",
      day: "numeric",
    };
    const shortDate = new Intl.DateTimeFormat(locale, options);
    const fullDate = new Intl.DateTimeFormat(locale, {
      ...options,
      year: "numeric",
    });
    dates.replaceChildren(
      ...editions.map((edition, index) => {
        const button = document.createElement("button");
        const date = document.createElement("time");
        button.className = "pill";
        button.type = "button";
        const midnight = new Date(edition.date + "T00:00:00+09:00");
        button.setAttribute("aria-label", fullDate.format(midnight) + " (JST)");
        date.dateTime = edition.date;
        date.textContent = shortDate.format(midnight);
        button.append(date);
        button.addEventListener("click", () => {
          editionIndex = index;
          repoIndex = 0;
          showOriginal = false;
          renderCard();
        });
        return button;
      }),
    );
  }

  // Fills only what is inside the card, so a neighbouring card can be drawn
  // for a swipe without touching the position, wallpaper or announcement.
  function fillCard(index: number, original: boolean) {
    const repo = editions[editionIndex].repos[index];
    const formatter = new Intl.NumberFormat(locale);
    const copy = messages[locale];
    const translation = repo.translations[locale];
    const canToggle =
      translation !== null &&
      (translation.description !== repo.original.description ||
        translation.paragraphs.some(
          (paragraph, index) => paragraph !== repo.original.paragraphs[index],
        ));
    const texts = !original && translation ? translation : repo.original;
    setText("owner", repo.owner + " /");
    setText("repo-name", repo.name);
    setText("added", "+" + formatter.format(repo.starsToday));
    setText("description", texts.description ?? "");
    element("description").hidden = texts.description === null;
    element("description").lang = texts === translation ? locale : "";
    setText("technology", repo.language ?? "");
    element("technology").parentElement!.hidden = repo.language === null;
    setText("stars", formatter.format(repo.stars));
    setText(
      "readme-body",
      repo.readmeStatus === "available"
        ? texts.paragraphs.join("\n\n")
        : copy.missingReadme,
    );
    element("readme-body").style.whiteSpace = "pre-line";
    element("readme-body").lang =
      repo.readmeStatus !== "available" || texts === translation ? locale : "";
    originalButton.hidden = !canToggle;
    originalButton.setAttribute("aria-pressed", String(original && canToggle));
    setText("original-label", original ? copy.translated : copy.original);
    const sourceStatus = element("source-status");
    sourceStatus.hidden =
      translation !== null ||
      (texts.description === null && texts.paragraphs.length === 0);
    sourceStatus.textContent = copy.missingTranslation;
    return canToggle;
  }

  function renderCard() {
    const edition = editions[editionIndex];
    const repo = edition.repos[repoIndex];
    for (const [index, date] of Array.from(dates.children).entries()) {
      date.setAttribute("aria-pressed", String(index === editionIndex));
    }
    element("translation-hint").hidden = !fillCard(repoIndex, showOriginal);
    github.href = "https://github.com/" + repo.owner + "/" + repo.name;
    const count = repoIndex + 1 + " / " + edition.repos.length;
    setText("count", locale === "zh-CN" ? `第 ${count} 个` : count);
    element("progress").style.width =
      ((repoIndex + 1) / edition.repos.length) * 100 + "%";
    previous.disabled = repoIndex === 0;
    next.disabled = repoIndex === edition.repos.length - 1;
    updateWallpaper(edition, repoIndex);
    announcements.textContent = repo.name + ", " + count;
  }

  // A lifeless copy of the card as it looks now, for the card that leaves or
  // the one that follows the finger.
  function copyCard(className: string) {
    const copy = card.cloneNode(true) as HTMLElement;
    for (const item of [
      copy,
      ...copy.querySelectorAll("[id], [data-id], [data-f]"),
    ]) {
      item.removeAttribute("id");
      item.removeAttribute("data-id");
      item.removeAttribute("data-f");
    }
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    copy.classList.remove("slide-next", "slide-prev");
    copy.classList.add(className);
    copy.style.transform = "";
    return copy;
  }

  function move(delta: number) {
    const target = repoIndex + delta;
    if (target < 0 || target >= editions[editionIndex].repos.length) return;
    const focused = document.activeElement;
    clearSwipe();
    card.parentElement?.querySelector(".ghost")?.remove();
    card.classList.remove("slide-next", "slide-prev");
    if (!reducedMotion.matches) {
      const ghost = copyCard("ghost");
      if (delta < 0) ghost.classList.add("out-right");
      ghost.addEventListener("animationend", () => ghost.remove(), {
        once: true,
      });
      card.after(ghost);
      void card.offsetWidth;
      card.classList.add(delta > 0 ? "slide-next" : "slide-prev");
    }
    repoIndex = target;
    showOriginal = false;
    renderCard();
    if (focused === previous && previous.disabled) next.focus();
    if (focused === next && next.disabled) previous.focus();
  }

  // Touch paging: the card follows the finger, the neighbouring card comes
  // along behind it, and letting go either completes the move or snaps back.
  const stage = card.parentElement as HTMLElement;
  const SWIPE_SLOP = 6;
  const SWIPE_GAP = 16;
  type Swipe = {
    x: number;
    y: number;
    mode: "pending" | "drag" | "native";
    offset: number;
    delta: number;
    peek: HTMLElement | null;
    samples: { y: number; time: number }[];
  };
  let swipe: Swipe | null = null;
  let settling: Animation[] = [];

  function clearSwipe() {
    swipe = null;
    for (const animation of settling) animation.cancel();
    settling = [];
    for (const node of stage.querySelectorAll(".peek, .swipe-out"))
      node.remove();
    card.style.transform = "";
    stage.classList.remove("swiping");
  }

  function settle(
    node: HTMLElement,
    from: number,
    to: number,
    done?: () => void,
  ) {
    const animation =
      typeof node.animate === "function"
        ? node.animate(
            [
              { transform: `translateY(${from}px)` },
              { transform: `translateY(${to}px)` },
            ],
            { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
          )
        : undefined;
    if (!animation) {
      done?.();
      return;
    }
    settling.push(animation);
    animation.onfinish = () => {
      settling = settling.filter((item) => item !== animation);
      done?.();
      if (settling.length === 0) stage.classList.remove("swiping");
    };
  }

  function hasCard(index: number) {
    return index >= 0 && index < editions[editionIndex].repos.length;
  }

  // A long card scrolls inside itself; paging starts only from its edge.
  function atEdge(delta: number) {
    return delta > 0
      ? card.scrollTop + card.clientHeight >= card.scrollHeight - 1
      : card.scrollTop <= 0;
  }

  function showPeek(current: Swipe, delta: number) {
    current.peek?.remove();
    current.peek = null;
    current.delta = delta;
    if (delta === 0 || !hasCard(repoIndex + delta)) return;
    const scrolled = card.scrollTop;
    fillCard(repoIndex + delta, false);
    current.peek = copyCard("peek");
    fillCard(repoIndex, showOriginal);
    card.scrollTop = scrolled;
    card.after(current.peek);
  }

  function endSwipe(cancelled: boolean, time: number) {
    const current = swipe;
    swipe = null;
    if (current?.mode !== "drag") return;
    const delta = current.offset < 0 ? 1 : -1;
    const distance = Math.abs(current.offset);
    const height = card.offsetHeight || window.innerHeight;
    const last = current.samples[current.samples.length - 1];
    const first =
      current.samples.find((sample) => last.time - sample.time <= 120) ?? last;
    // A finger that rested before lifting is not a flick.
    const speed =
      time - last.time <= 80 && last.time > first.time
        ? (last.y - first.y) / (last.time - first.time)
        : 0;
    const far = distance >= Math.max(48, Math.min(120, height * 0.22));
    const flick =
      distance >= 24 &&
      Math.abs(speed) >= 0.5 &&
      Math.sign(speed) === Math.sign(current.offset);
    const commit = !cancelled && hasCard(repoIndex + delta) && (far || flick);
    if (reducedMotion.matches) {
      stage.classList.remove("swiping");
      if (commit) move(delta);
      return;
    }
    const peek = current.peek;
    const shown = peek ? current.offset : current.offset * 0.3;
    const away = delta * (height + SWIPE_GAP);
    card.style.transform = "";
    if (!commit) {
      settle(card, shown, 0);
      if (peek) {
        peek.style.transform = `translateY(${away}px)`;
        settle(peek, shown + away, away, () => peek.remove());
      }
      if (settling.length === 0) stage.classList.remove("swiping");
      return;
    }
    const leaving = copyCard("swipe-out");
    const scrolled = card.scrollTop;
    peek?.remove();
    card.after(leaving);
    leaving.scrollTop = scrolled;
    leaving.style.transform = `translateY(${-away}px)`;
    repoIndex += delta;
    showOriginal = false;
    renderCard();
    card.scrollTop = 0;
    settle(leaving, shown, -away, () => leaving.remove());
    settle(card, shown + away, 0);
    if (settling.length === 0) stage.classList.remove("swiping");
  }

  stage.addEventListener(
    "touchstart",
    (event) => {
      clearSwipe();
      if (card.hidden || event.touches.length !== 1) return;
      const touch = event.touches[0];
      swipe = {
        x: touch.clientX,
        y: touch.clientY,
        mode: "pending",
        offset: 0,
        delta: 0,
        peek: null,
        samples: [{ y: touch.clientY, time: event.timeStamp }],
      };
    },
    { passive: true },
  );
  stage.addEventListener(
    "touchmove",
    (event) => {
      const current = swipe;
      if (!current || current.mode === "native") return;
      if (event.touches.length !== 1) {
        endSwipe(true, event.timeStamp);
        return;
      }
      const touch = event.touches[0];
      if (current.mode === "pending") {
        const dx = touch.clientX - current.x;
        const dy = touch.clientY - current.y;
        if (Math.abs(dx) > Math.abs(dy)) {
          if (Math.abs(dx) > SWIPE_SLOP) current.mode = "native";
          return;
        }
        if (dy === 0) return;
        if (!atEdge(dy < 0 ? 1 : -1)) {
          current.mode = "native";
          return;
        }
        // Claim the gesture before the browser turns it into a scroll.
        if (event.cancelable) event.preventDefault();
        if (Math.abs(dy) < SWIPE_SLOP) return;
        current.mode = "drag";
        if (!reducedMotion.matches) stage.classList.add("swiping");
        current.y = touch.clientY - Math.sign(dy);
      }
      if (event.cancelable) event.preventDefault();
      current.offset = touch.clientY - current.y;
      current.samples.push({ y: touch.clientY, time: event.timeStamp });
      if (current.samples.length > 8) current.samples.shift();
      if (reducedMotion.matches) return;
      const delta = current.offset < 0 ? 1 : current.offset > 0 ? -1 : 0;
      if (delta !== current.delta) showPeek(current, delta);
      const shown = current.peek ? current.offset : current.offset * 0.3;
      card.style.transform = `translateY(${shown}px)`;
      if (current.peek) {
        const away = delta * (card.offsetHeight + SWIPE_GAP);
        current.peek.style.transform = `translateY(${shown + away}px)`;
      }
    },
    { passive: false },
  );
  stage.addEventListener("touchend", (event) =>
    endSwipe(false, event.timeStamp),
  );
  stage.addEventListener("touchcancel", (event) =>
    endSwipe(true, event.timeStamp),
  );

  async function loadCatalog() {
    renderStatus("loading");
    const result = await readCatalog(fetchFn);
    if (result.status !== "ok") {
      renderStatus(result.status);
      return;
    }
    editions = result.catalog.editions;
    editionIndex = 0;
    repoIndex = 0;
    showOriginal = false;
    statusSection.hidden = true;
    app.setAttribute("aria-busy", "false");
    for (const id of ["card", "dates", "date-label", "position", "pager"]) {
      element(id).hidden = false;
    }
    const viewedAt = now();
    notice.hidden =
      editions[0].date >= japanDate(viewedAt) ||
      Number(japanHour.format(viewedAt)) < 10;
    renderDates();
    renderCard();
  }

  function toggleOriginal() {
    if (card.hidden || originalButton.hidden) return;
    showOriginal = !showOriginal;
    renderCard();
  }

  for (const button of languageButtons) {
    button.addEventListener("click", () => {
      const chosen = button.dataset.language;
      if (!isLocale(chosen) || chosen === locale) return;
      locale = chosen;
      showOriginal = false;
      rememberLocale(locale);
      renderCopy();
      if (card.hidden) renderStatus(currentStatus);
      else {
        renderDates();
        renderCard();
      }
    });
  }
  originalButton.addEventListener("click", toggleOriginal);
  previous.addEventListener("click", () => move(-1));
  next.addEventListener("click", () => move(1));
  retry.addEventListener("click", () => void loadCatalog());
  document.body.addEventListener("keydown", (event) => {
    if (
      card.hidden ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.isComposing
    )
      return;
    const target = event.target as Element;
    if (target.closest("input, select, textarea, [contenteditable]")) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      move(event.key === "ArrowRight" ? 1 : -1);
    }
    if (event.key.toLowerCase() === "t") toggleOriginal();
    if (event.key === "Enter" && !target.closest("a, button, summary"))
      github.click();
  });
  renderCopy();
  await loadCatalog();
}
