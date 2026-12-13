// Where the navigation sits, for the whole application: 'side', a column at the left, or 'top', a bar across the top
// with no column. Below 800 px both are a row above the header. This is the only place to change it. It is the shape
// the owner chose at discovery (docs/discovery/flows.md, "Design"): "side navigation at the left" is 'side' and
// "top bar only" is 'top'.
export type NavigationShape = 'side' | 'top';

export const NAVIGATION: NavigationShape = 'side';
