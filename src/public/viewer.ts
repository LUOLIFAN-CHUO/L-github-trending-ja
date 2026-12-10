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

  function renderCard() {
    const edition = editions[editionIndex];
    const repo = edition.repos[repoIndex];
    const formatter = new Intl.NumberFormat(locale);
    const copy = messages[locale];
    const translation = repo.translations[locale];
    const canToggle =
      translation !== null &&
      (translation.description !== repo.original.description ||
        translation.paragraphs.some(
          (paragraph, index) => paragraph !== repo.original.paragraphs[index],
        ));
    const texts = !showOriginal && translation ? translation : repo.original;
    for (const [index, date] of Array.from(dates.children).entries()) {
      date.setAttribute("aria-pressed", String(index === editionIndex));
    }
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
    originalButton.setAttribute(
      "aria-pressed",
      String(showOriginal && canToggle),
    );
    element("translation-hint").hidden = !canToggle;
    setText("original-label", showOriginal ? copy.translated : copy.original);
    const sourceStatus = element("source-status");
    sourceStatus.hidden =
      translation !== null ||
      (texts.description === null && texts.paragraphs.length === 0);
    sourceStatus.textContent = copy.missingTranslation;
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

  function move(delta: number) {
    const target = repoIndex + delta;
    if (target < 0 || target >= editions[editionIndex].repos.length) return;
    const focused = document.activeElement;
    card.parentElement?.querySelector(".ghost")?.remove();
    card.classList.remove("slide-next", "slide-prev");
    if (!reducedMotion.matches) {
      const ghost = card.cloneNode(true) as HTMLElement;
      for (const item of [
        ghost,
        ...ghost.querySelectorAll("[id], [data-id], [data-f]"),
      ]) {
        item.removeAttribute("id");
        item.removeAttribute("data-id");
        item.removeAttribute("data-f");
      }
      ghost.setAttribute("aria-hidden", "true");
      ghost.inert = true;
      ghost.classList.add("ghost");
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
