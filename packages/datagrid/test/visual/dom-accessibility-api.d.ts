// The package ships types, but its `exports` map doesn't point at them.
declare module 'dom-accessibility-api' {
  export function computeAccessibleName(element: Element): string;
}
