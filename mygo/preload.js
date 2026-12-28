(() => {
  const runtime = window.mygo;
  window.converloop = {
    supportsSaveAs: true,
    platform: navigator.userAgent.includes("Windows") ? "win32" : navigator.userAgent.includes("Macintosh") ? "darwin" : "linux",
    async invoke(command, args) {
      const response = await runtime.call("Desktop.Invoke", command, JSON.stringify(args));
      const result = JSON.parse(response);
      if (!result.ok) throw result.error;
      return result.value;
    },
    subscribeChannel(id, handler) {
      return runtime.on("converloop-stream", event => {
        if (event.channel === "converloop:channel:" + id) handler(event.payload);
      });
    },
    onWindowResized(handler) {
      window.addEventListener("resize", handler);
      return () => window.removeEventListener("resize", handler);
    },
  };
})();
