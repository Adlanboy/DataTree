// The service worker serves this document at the URL the person requested.
    if (location.pathname === "/") {
      const retry = document.getElementById("retry-offline");
      retry.setAttribute("href", location.pathname + location.search + location.hash);
      retry.addEventListener("click", (event) => {
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        location.reload();
      });
    }
