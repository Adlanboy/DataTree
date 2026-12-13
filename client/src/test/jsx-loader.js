import { readFile } from "node:fs/promises";
import { transform } from "esbuild";

export async function load(url, context, nextLoad) {
  if (url.endsWith(".jsx") || url.endsWith(".ts")) {
    const source = await readFile(new URL(url), "utf8");
    const result = await transform(source, {
      loader: url.endsWith(".ts") ? "ts" : "jsx",
      format: "esm",
      target: "node18",
      sourcemap: "inline",
      sourcefile: url,
    });
    return { format: "module", source: result.code, shortCircuit: true };
  }
  if (/\.(css|jpeg)$/.test(url))
    return {
      format: "module",
      source: `export default ${JSON.stringify(new URL(url).pathname)};`,
      shortCircuit: true,
    };
  return nextLoad(url, context);
}
