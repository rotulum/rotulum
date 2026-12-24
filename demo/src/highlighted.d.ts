// What `vite.config.ts` makes of an import that ends in `?highlighted`.
declare module "*?highlighted" {
  /** The file as HTML, with its syntax coloured. */
  const html: string;
  export default html;
}
