declare module "virtual:lab-catalog" {
  type Item = { id: string; name: string; what: string };
  const catalog: { effects: Item[]; visuals: Item[]; base: Item[] };
  export default catalog;
}

declare module "*.html?raw" {
  const text: string;
  export default text;
}
