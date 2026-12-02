// Runs before first paint: the saved theme, or the system's, with no flash.
;(function () {
  var dark = false
  try {
    var pref = localStorage.getItem("elenchus:theme")
    dark = pref === "dark" || (pref !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches)
  } catch (e) {}
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light")
})()
