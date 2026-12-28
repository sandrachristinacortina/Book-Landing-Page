//making changes
//morechanges
//making changes
//making changes
//morechanges
//more changes
//more and more changes
//changes 1
//firstchanges
//secondchanges 
//first changes
//second changes
//third changes
// Close the "Buy in Print" menu on outside click or Escape
document.addEventListener("click", (event) => {
  document.querySelectorAll(".buy-menu[open]").forEach((menu) => {
    if (!menu.contains(event.target)) menu.removeAttribute("open");
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  document.querySelectorAll(".buy-menu[open]").forEach((menu) => {
    menu.removeAttribute("open");
    menu.querySelector("summary").focus();
  });
});

// Videobook: play chapters in the on-page player
const player = document.querySelector("#player");

if (player) {
  const chapters = [...document.querySelectorAll(".chapter")];
  const nextButton = document.querySelector("#next-chapter");
  const nowLabel = document.querySelector("#now-label");
  const nowTitle = document.querySelector("#now-title");
  let current = 0;

  const play = (index) => {
    const chapter = chapters[index];
    const title = chapter.querySelector(".chapter-title").textContent;

    const frame = document.createElement("iframe");
    frame.src = `https://www.youtube-nocookie.com/embed/${chapter.dataset.video}?autoplay=1&rel=0&playsinline=1`;
    frame.title = `${chapter.dataset.label}: ${title}`;
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.allowFullscreen = true;
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    player.replaceChildren(frame);

    chapters[current].removeAttribute("aria-current");
    chapter.setAttribute("aria-current", "true");
    current = index;

    nowLabel.textContent = chapter.dataset.label;
    nowTitle.textContent = title;
    nextButton.hidden = index === chapters.length - 1;
  };

  chapters.forEach((chapter, index) => {
    chapter.addEventListener("click", (event) => {
      event.preventDefault();
      play(index);
      // The player sits above the list on narrow screens
      if (getComputedStyle(player.parentElement).position !== "sticky") {
        player.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  });

  player.querySelector(".player-poster").addEventListener("click", (event) => {
    event.preventDefault();
    play(0);
  });

  nextButton.addEventListener("click", () => play(current + 1));
  nextButton.hidden = false;
}

// Menu button for the navigation on phones and tablets
const siteHeader = document.querySelector(".site-header");
const navToggle = document.querySelector(".nav-toggle");

if (siteHeader && navToggle) {
  const siteNav = document.querySelector("#site-nav");

  const setNavOpen = (open) => {
    siteHeader.classList.toggle("nav-open", open);
    navToggle.setAttribute("aria-expanded", String(open));
    navToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  };

  navToggle.addEventListener("click", () => {
    setNavOpen(!siteHeader.classList.contains("nav-open"));
  });

  // Close after choosing a link (some stay on the same page)
  siteNav.addEventListener("click", (event) => {
    if (event.target.closest("a")) setNavOpen(false);
  });

  // Close on a tap anywhere outside the menu and its button
  document.addEventListener("click", (event) => {
    if (!siteHeader.classList.contains("nav-open")) return;
    if (siteNav.contains(event.target) || navToggle.contains(event.target)) return;
    setNavOpen(false);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !siteHeader.classList.contains("nav-open")) return;
    setNavOpen(false);
    navToggle.focus();
  });

  // Only one header menu open at a time
  document.querySelectorAll(".buy-menu").forEach((menu) => {
    menu.addEventListener("toggle", () => {
      if (menu.open) setNavOpen(false);
    });
  });

  // Back to the desktop navigation when the window is widened
  window.matchMedia("(min-width: 1051px)").addEventListener("change", (event) => {
    if (event.matches) setNavOpen(false);
  });
}
