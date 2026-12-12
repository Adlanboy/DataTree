export function config(host = "datatree.invalid") {
  // A single public HTTPS hostname is shared by web assets, App Links and the API.
  // Reject URLs, ports, userinfo, wildcard hosts, IP literals and Gradle placeholders.
  if (typeof host !== "string" || host.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) {
    throw new Error("DATATREE_HOST deve conter apenas um domínio DNS em minúsculas, sem esquema, caminho ou porta.");
  }
  return {
    appId: "com.datatree.app",
    appName: "DataTree",
    webDir: "../client/dist",
    server: { hostname: host, androidScheme: "https", cleartext: false },
    android: {
      allowMixedContent: false,
      loggingBehavior: "none",
      resolveServiceWorkerRequests: false,
      webContentsDebuggingEnabled: false
    }
  };
}
