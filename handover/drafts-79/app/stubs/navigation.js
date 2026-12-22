// The drafts have no router: a change of page is a call to `window.draftGo`.
const no = () => {};
export const afterNavigate = no, onNavigate = no, beforeNavigate = no;
export const invalidateAll = async () => {}, refreshAll = invalidateAll, preloadData = invalidateAll;
export async function goto(url) { window.draftGo?.(String(url)); }
