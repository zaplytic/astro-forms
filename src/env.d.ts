interface ImportMeta {
  readonly url: string;
}
declare module "virtual:zaplytic-forms" {
  const config: {
    siteId: string;
    siteKey: string;
    forms: Record<string, import("./services/validation.js").FormDefinition>;
  };
  export default config;
}
