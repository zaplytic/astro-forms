import type { AstroIntegration } from "astro";
import { definitions, type Options } from "./services/validation.js";
export type { Options, FormDefinition } from "./services/validation.js";

export default function forms(options: Options): AstroIntegration {
  const config = JSON.stringify({
    siteId: options.siteId,
    siteKey: options.turnstile.siteKey,
    forms: definitions(options),
  });
  const moduleId = "virtual:zaplytic-forms";
  return {
    name: "@zaplytic/astro-forms",
    hooks: {
      "astro:config:setup"({ injectRoute, updateConfig }) {
        injectRoute({
          pattern: "/api/forms/[form]",
          entrypoint: new URL("./runtime/endpoint.js", import.meta.url),
          prerender: false,
        });
        updateConfig({
          vite: {
            plugins: [
              {
                name: moduleId,
                resolveId(id) {
                  if (id === moduleId) return "\0" + id;
                },
                load(id) {
                  if (id === "\0" + moduleId) {
                    if (this.environment.name === "client")
                      throw new Error("Server-only form configuration");
                    return (
                      "export default JSON.parse(" +
                      JSON.stringify(config) +
                      ")"
                    );
                  }
                },
              },
            ],
          },
        });
      },
    },
  };
}
