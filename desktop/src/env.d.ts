/** The app's version, from desktop/package.json, set by build.mjs. */
declare const __APP_VERSION__: string

declare module "*?raw" {
  const text: string
  export default text
}
