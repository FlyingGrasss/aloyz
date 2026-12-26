const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");
const path = require("node:path");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Keep Metro on the mobile workspace's React renderer. The web app has its
// own React version at the repository root; resolving both copies in one
// Expo-web bundle causes hooks to see a different React dispatcher. Keep
// normal hierarchical lookup enabled so pnpm's package-local dependencies
// (for example query-string's strict-uri-encode) remain resolvable.
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules || {}),
  react: path.resolve(__dirname, "node_modules/react"),
  "react-dom": path.resolve(__dirname, "node_modules/react-dom"),
};

const mobileReact = path.resolve(__dirname, "node_modules/react");
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // react-dom has a package-local React dependency under pnpm. Redirect all
  // React entry points to the single Expo-compatible copy above so hooks use
  // one dispatcher in both native and Expo web targets.
  if (moduleName === "react" || moduleName.startsWith("react/")) {
    const relative = moduleName === "react" ? "index.js" : moduleName.slice("react/".length);
    const requested = relative.endsWith(".js") ? relative : `${relative}.js`;
    return { type: "sourceFile", filePath: path.join(mobileReact, requested) };
  }
  return defaultResolveRequest
    ? defaultResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = withNativeWind(config, { input: "./global.css" });
