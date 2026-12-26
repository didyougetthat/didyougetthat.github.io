(function () {
  "use strict";

  var STORAGE_KEY = "dyg-theme";
  var THEMES = ["light", "dark", "vivid"];
  var root = document.documentElement;

  function isTheme(value) {
    return THEMES.indexOf(value) !== -1;
  }

  function offered() {
    var listed = (root.getAttribute("data-themes") || "").split(" ").filter(isTheme);
    return listed.length ? listed : THEMES;
  }

  function currentTheme() {
    var value = root.getAttribute("data-theme");
    return isTheme(value) ? value : "light";
  }

  function syncButtons() {
    var now = currentTheme();
    var buttons = document.querySelectorAll("[data-theme-choice]");
    for (var i = 0; i < buttons.length; i += 1) {
      var pressed = buttons[i].getAttribute("data-theme-choice") === now;
      buttons[i].setAttribute("aria-pressed", pressed ? "true" : "false");
    }
  }

  function save(theme) {
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch (error) {
    }
  }

  function forgetPreviewParameter() {
    try {
      var url = new URL(window.location.href);
      if (url.searchParams.has("theme")) {
        url.searchParams.delete("theme");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
    } catch (error) {
    }
  }

  function choose(theme) {
    root.setAttribute("data-theme", theme);
    root.setAttribute("data-theme-source", "saved");
    save(theme);
    forgetPreviewParameter();
    syncButtons();
  }

  document.addEventListener("click", function (event) {
    var target = event.target;
    var button = target && target.closest ? target.closest("[data-theme-choice]") : null;
    if (!button) {
      return;
    }
    var theme = button.getAttribute("data-theme-choice");
    if (isTheme(theme)) {
      choose(theme);
    }
  });

  try {
    var query = window.matchMedia("(prefers-color-scheme: dark)");
    var follow = function () {
      if (root.getAttribute("data-theme-source") === "system") {
        var looks = offered();
        var wanted = query.matches && looks.indexOf("dark") !== -1 ? "dark" : looks.indexOf("light") !== -1 ? "light" : looks[0];
        root.setAttribute("data-theme", wanted);
        syncButtons();
      }
    };
    if (query.addEventListener) {
      query.addEventListener("change", follow);
    } else if (query.addListener) {
      query.addListener(follow);
    }
  } catch (error) {
  }

  syncButtons();
})();
