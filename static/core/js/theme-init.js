(function () {
  "use strict";

  var STORAGE_KEY = "dyg-theme";
  var THEMES = ["light", "dark", "vivid"];
  var root = document.documentElement;
  var theme = "";
  var source = "system";

  function isTheme(value) {
    return THEMES.indexOf(value) !== -1;
  }

  var offered = [];
  var listed = (root.getAttribute("data-themes") || "").split(" ");
  for (var i = 0; i < listed.length; i += 1) {
    if (isTheme(listed[i]) && offered.indexOf(listed[i]) === -1) {
      offered.push(listed[i]);
    }
  }
  if (!offered.length) {
    offered = THEMES.slice();
  }

  function isOffered(value) {
    return offered.indexOf(value) !== -1;
  }

  try {
    var wanted = new URLSearchParams(window.location.search).get("theme");
    if (isTheme(wanted)) {
      theme = wanted;
      source = "url";
    }
  } catch (error) {
  }

  if (!theme) {
    try {
      var saved = window.localStorage.getItem(STORAGE_KEY);
      if (isTheme(saved) && isOffered(saved)) {
        theme = saved;
        source = "saved";
      }
    } catch (error) {
    }
  }

  if (!theme && offered.length === 1) {
    theme = offered[0];
    source = "fixed";
  }

  if (!theme) {
    var dark = false;
    try {
      dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch (error) {
      dark = false;
    }
    theme = dark && isOffered("dark") ? "dark" : isOffered("light") ? "light" : offered[0];
  }

  root.setAttribute("data-theme", theme);
  root.setAttribute("data-theme-source", source);
  root.classList.remove("no-js");
})();
