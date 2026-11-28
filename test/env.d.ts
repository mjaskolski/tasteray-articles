// Vite's `?raw` import suffix (fixtures are imported as strings).
declare module '*?raw' {
  const content: string;
  export default content;
}
